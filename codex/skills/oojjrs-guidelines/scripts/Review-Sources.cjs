'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')

function locate(snapshot,file){
    if(!snapshot.files.has(file)||!/.+\.cs$/i.test(file))throw Error('Unknown trace source '+file)
    const full=path.resolve(snapshot.root,file)
    const rel=path.relative(snapshot.root,full)
    if(path.isAbsolute(rel)||rel.split(path.sep)[0]==='..'||fs.realpathSync(full)!==full)
        throw Error('Invalid trace source '+file)
    return full
}

function read(snapshot,file){
    const bytes=fs.readFileSync(locate(snapshot,file))
    if(createHash('sha256').update(bytes).digest('hex')!==snapshot.files.get(file))
        throw Error('Trace source changed '+file)
    try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
    catch{return new TextDecoder('euc-kr',{fatal:true}).decode(bytes)}
}

function context(snapshot,files,targets){
    const sources=[]
    let remaining=32768
    for(const file of files){
        const full=locate(snapshot,file)
        if(Object.hasOwn(targets,file)&&targets[file].some(([a,b])=>a===1&&b===2147483647))continue
        if(fs.statSync(full).size>remaining){
            sources.push({file,partial:true})
            continue
        }
        const source=read(snapshot,file)
        const length=Buffer.byteLength(source)
        if(length<=remaining){
            sources.push({file,source})
            remaining-=length
        }else sources.push({file,partial:true})
    }
    return sources
}

function manifest(snapshot){
    const files=snapshot.unity?snapshot.unity.units.flatMap(unit=>unit.Files):[...snapshot.files.keys()]
    return {root:snapshot.root,files:[...new Set(files)].filter(f=>/\.cs$/i.test(f)).map(f=>[f,snapshot.files.get(f)])}
}

function outline(graph,sources){
    const partial=new Set(sources.filter(s=>s.partial).map(s=>s.file))
    for(const [key,method] of Object.entries(graph.methods)){
        if(!partial.has(method.File))continue
        const {Body,...location}=method
        graph.methods[key]={...location,EndLine:method.Line+Body.split(/\r\n?|\n|\u0085|\u2028|\u2029/).length-1}
    }
}

function options(platform){
    if(platform==='win32')return {
        flags:['--disable','shell_tool','--disable','unified_exec'],
        instructions:'No shell or external tools. Use the supplied evidence and, for C# traces, only the review_support read_source and find_source tools. New files are in the diff. For partial files the trace lists method ranges instead of bodies. Before verifying a fresh trace, read the relevant ranges including every omitted call site, surrounding guards, catches and effects. Inspect additional definitions as needed. Cite files and lines. Block if evidence is missing.'
    }
    return {flags:[],instructions:'Inspect relevant call paths read-only as needed. Each failed shell command invalidates the review. If any necessary source cannot be read, block.'}
}

module.exports={context,options,read,manifest,outline}
