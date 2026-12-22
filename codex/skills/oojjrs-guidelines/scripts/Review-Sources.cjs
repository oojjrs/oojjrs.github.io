'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')

function context(snapshot,files,targets){
    const sources=[]
    let remaining=32768
    for(const file of files){
        if(!snapshot.files.has(file)||!file.endsWith('.cs'))throw Error('Unknown trace source '+file)
        const full=path.resolve(snapshot.root,file)
        const rel=path.relative(snapshot.root,full)
        if(path.isAbsolute(rel)||rel.split(path.sep)[0]==='..'||fs.realpathSync(full)!==full)
            throw Error('Invalid trace source '+file)
        const changed=Object.hasOwn(targets,file)
        if(changed&&targets[file].some(([a,b])=>a===1&&b===2147483647))continue
        const size=fs.statSync(full).size
        if(size>remaining){
            sources.push({file,partial:true})
            continue
        }
        const bytes=fs.readFileSync(full)
        if(createHash('sha256').update(bytes).digest('hex')!==snapshot.files.get(file))
            throw Error('Trace source changed '+file)
        let source
        try{source=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
        catch{source=new TextDecoder('euc-kr',{fatal:true}).decode(bytes)}
        const length=Buffer.byteLength(source)
        if(length<=remaining){
            sources.push({file,source})
            remaining-=length
        }else sources.push({file,partial:true})
    }
    return sources
}

function options(platform){
    if(platform==='win32')return {
        flags:['--disable','shell_tool','--disable','unified_exec'],
        instructions:'Use only the supplied diff, analysis, trace, and sources. No commands or other tools. Newly added files are provided by the diff. Sources are verified supporting files for this trace. A partial entry provides only the available trace and diff evidence. Cite file and line numbers. If necessary evidence is missing, block and identify it.'
    }
    return {flags:[],instructions:'Inspect relevant call paths read-only as needed. Each failed shell command invalidates the review. If any necessary source cannot be read, block.'}
}

module.exports={context,options}
