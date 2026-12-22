'use strict'
const fs=require('node:fs')
const {createHash}=require('node:crypto')
const {createInterface}=require('node:readline')
const {read}=require('./Review-Sources.cjs')
const server='review_support'
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const text={type:'string',minLength:1}
const line={type:'integer',minimum:1}
const tools=[
    {
        name:'read_source',
        description:'Read numbered C# lines from the review snapshot. Use the exact file from the trace or find_source, inclusive lines, up to 160 at once. Continue from the last line returned if shorter.',
        inputSchema:{type:'object',properties:{file:text,startLine:line,endLine:line},required:['file','startLine','endLine'],additionalProperties:false}
    },
    {
        name:'find_source',
        description:'Find literal case-sensitive text in C# sources of the analyzed compilation. Returns file and line locations. Pass nextOffset as offset to continue.',
        inputSchema:{type:'object',properties:{query:text,offset:{type:'integer',minimum:0}},required:['query'],additionalProperties:false}
    }
]
for(const tool of tools)tool.annotations={readOnlyHint:true,destructiveHint:false,openWorldHint:false}

function flags(request,lookup){
    if(!lookup)return []
    const config={command:process.execPath,args:[__filename,request,digest(lookup)],enabled:true,required:true}
    return Object.entries(config).flatMap(([key,value])=>['-c','mcp_servers.'+server+'.'+key+'='+JSON.stringify(value)])
}

function lines(snapshot,file){
    return read(snapshot,file).split(/\r\n?|\n|\u0085|\u2028|\u2029/)
}

function lookupSource(snapshot,name,args){
    if(name==='read_source'){
        const {file,startLine,endLine}=args
        if(typeof file!=='string'||!Number.isSafeInteger(startLine)||!Number.isSafeInteger(endLine)||startLine<1||endLine<startLine)
            throw Error('Invalid line range')
        const source=lines(snapshot,file)
        let result=''
        for(let i=startLine;i<=Math.min(source.length,endLine,startLine+159);i++){
            const next=i+' '+source[i-1]+'\n'
            if(Buffer.byteLength(result)+Buffer.byteLength(next)>16384)break
            result+=next
        }
        if(!result)throw Error('Line outside source or too large')
        return result
    }
    if(name!=='find_source')throw Error('Unknown source tool')
    const {query}=args
    const offset=args.offset??0
    if(typeof query!=='string'||!query.trim()||query.length>256||!Number.isSafeInteger(offset)||offset<0)
        throw Error('Invalid source query')
    const matches=[]
    let count=0
    for(const file of snapshot.files.keys()){
        const source=lines(snapshot,file)
        for(let i=0;i<source.length;i++){
            if(!source[i].includes(query)||count++<offset)continue
            if(matches.length===40)return JSON.stringify({matches,nextOffset:offset+matches.length})
            matches.push({file,line:i+1})
        }
    }
    return JSON.stringify({matches})
}

function audit(events){
    const calls=events.filter(e=>e.item?.type==='mcp_tool_call')
    const results=calls.filter(e=>e.type==='item.completed').map(e=>e.item)
    if(calls.some(e=>e.item.server!==server||!tools.some(t=>t.name===e.item.tool)))throw Error('Unexpected review tool')
    if(calls.some(e=>!results.some(item=>item.id===e.item.id)))throw Error('Incomplete source lookup')
    return results.map(item=>{
        const {file,startLine,query,offset}=item.arguments
        const value=item.result?.content?.[0]?.text
        const failed=item.status!=='completed'||item.error||item.result?.isError||item.result?.is_error||!value
        if(failed)return {tool:item.tool,failed:true}
        if(item.tool==='find_source')return {tool:item.tool,query,offset}
        const endLine=Number(value.trimEnd().split('\n').at(-1).split(' ')[0])
        if(!Number.isSafeInteger(endLine)||endLine<startLine)return {tool:item.tool,failed:true}
        return {tool:item.tool,file,startLine,endLine}
    })
}

function missing(graph,lookups){
    if(!graph)return []
    const absent=new Set()
    for(const site of graph.sites){
        const caller=graph.methods[site.Caller]
        if(caller.EndLine===undefined)continue
        if(!lookups.some(item=>item.file===caller.File&&item.startLine<=site.Line&&item.endLine>=site.Line))
            absent.add(caller.File+'#'+site.Line)
    }
    return [...absent]
}

function serve(request,hash){
    const {lookup}=JSON.parse(fs.readFileSync(request,'utf8'))
    if(!lookup||digest(lookup)!==hash)throw Error('Invalid source manifest')
    const snapshot={root:lookup.root,files:new Map(lookup.files)}
    createInterface({input:process.stdin}).on('line',line=>{
        const {id,method,params}=JSON.parse(line)
        if(id===undefined)return
        const response={jsonrpc:'2.0',id}
        if(method==='initialize')response.result={protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:server,version:'1.0'}}
        else if(method==='ping')response.result={}
        else if(method==='tools/list')response.result={tools}
        else if(method==='tools/call'){
            try{
                const value=lookupSource(snapshot,params.name,params.arguments)
                response.result={content:[{type:'text',text:value}]}
            }catch{
                response.result={isError:true,content:[{type:'text',text:'Source unavailable. Check the exact file and line range. Block if the evidence is missing.'}]}
            }
        }else response.error={code:-32601,message:'Method not found'}
        console.log(JSON.stringify(response))
    })
}

if(require.main===module)serve(process.argv[2],process.argv[3])
module.exports={flags,lookupSource,audit,missing}
