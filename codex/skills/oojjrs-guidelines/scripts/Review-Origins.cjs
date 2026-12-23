'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {ranges}=require('./Trace-Calls.cjs')

function read(file){
    const bytes=fs.readFileSync(file)
    try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
    catch{return new TextDecoder('euc-kr',{fatal:true}).decode(bytes)}
}

function classify(change,site){
    const {Line,Offset,End,Call}=site
    if(!change)return 'existing'
    if(change.kind==='deleted'||Line>change.count)return 'unknown'
    if(change.kind==='new')return 'task'
    const touched=end=>change.ranges.some(([a,b])=>Line<=b&&end>=a)
    if(touched(Line))return 'task'
    let call=Call
    if(Number.isSafeInteger(Offset)&&Number.isSafeInteger(End)){
        const text=change.source
        if(Offset<0||End<=Offset||End>text.length||text.slice(0,Offset).split('\n').length!==Line)return 'unknown'
        call=text.slice(Offset,End)
        if(Call&&Call!==call&&!Call.startsWith(call+' [possible subscription '))return 'unknown'
    }
    if(!call)return 'unknown'
    return touched(Line+call.split('\n').length-1)?'task':'existing'
}

function origins(tmp,files,trace){
    const changes=new Map(),result=[]
    for(const file of Object.keys(files)){
        if(!/\.cs$/i.test(file))continue
        const before=path.join(tmp,'before',file),after=path.join(tmp,'after',file)
        const old=fs.existsSync(before),current=fs.existsSync(after)
        if(!old&&!current)continue
        const kind=!old?'new':current?'modified':'deleted'
        const source=read(current?after:before)
        const count=source?source.replace(/\n$/,'').split('\n').length:0
        const lines=kind==='modified'?ranges(tmp,file):count?[[1,count]]:[]
        if(kind==='modified'&&!lines.length)continue
        const info={file,kind,ranges:lines}
        result.push(info)
        changes.set(file.replaceAll('\\','/'),{...info,source,count})
    }
    const graph=trace?.evidence||trace
    const sites=(graph?.sites||trace?.sites||[]).map((site,index)=>{
        const name=graph.methods?.[site.Caller]?.File||site.Caller?.match(/^(?:normal|unity)\/(.+\.cs):\d+:\d+$/i)?.[1]
        const file=name?.replaceAll('\\','/')||null
        const line=Number.isSafeInteger(site.Line)&&site.Line>0?site.Line:null
        const change=changes.get(file)
        const ambiguous=file&&!change&&[...changes.keys()].some(key=>path.posix.basename(key).toLowerCase()===path.posix.basename(file).toLowerCase())
        const origin=file&&line&&!ambiguous?classify(change,site):'unknown'
        return {index,file,line,origin}
    })
    return {files:result,sites}
}

module.exports={origins}
