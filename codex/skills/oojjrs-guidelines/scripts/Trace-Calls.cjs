'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const {execFileSync,spawnSync}=require('node:child_process')
const {DatabaseSync}=require('node:sqlite')
const digest=x=>createHash('sha256').update(x).digest('hex')
const options={windowsHide:true,encoding:'utf8',maxBuffer:64*1024*1024,timeout:120000}
const tool=path.join(__dirname,'CallTrace')
const source=path.join(tool,'Program.cs')
const project=path.join(tool,'CallTrace.csproj')
const {resolveUnity}=require('./Unity-Trace.cjs')
const sources=require('./Review-Sources.cjs')
const version=digest([__filename,require.resolve('./Review-Code.cjs'),require.resolve('./Review-Origins.cjs'),require.resolve('./Review-Design.cjs'),require.resolve('./Review-Sources.cjs'),require.resolve('./Review-Lookup.cjs'),require.resolve('./Unity-Trace.cjs'),source,path.join(tool,'Dispatch.cs'),path.join(tool,'ReviewFacts.cs'),path.join(tool,'Consumers.cs'),path.join(tool,'Responsibilities.cs'),project].map(p=>fs.readFileSync(p,'utf8')).join('\n'))

function inventory(root,changed,cache,projectRoot){
    const temporary=path.resolve(root,'$Trash')
    const repo=spawnSync('git',['--no-optional-locks','-C',root,'rev-parse','--show-toplevel'],options)
    if(projectRoot)root=fs.realpathSync(projectRoot)
    else if(repo.status===0){
        const top=fs.realpathSync(repo.stdout.trim())
        if(!path.relative(top,root).split(path.sep).includes('$Trash'))root=top
    }
    else if(repo.error||!repo.stderr.includes('not a git repository'))throw Error('Cannot inspect project root')
    const units=new Map()
    const files=new Map()
    function read(file,raw){
        const full=path.join(root,file)
        if(fs.realpathSync(full)!==full)throw Error('Linked input '+file)
        const bytes=fs.readFileSync(full)
        files.set(file,digest(bytes))
        if(raw)return bytes
        return bytes.toString('utf8').replace(/^\uFEFF/,'')
    }
    function unityAssets(file){
        const match=file.match(/^(?:.*?\/)?Assets\//)
        const pkg=file.match(/^(.*?)(?:Library\/PackageCache|Packages)\/com\.oojjrs\./)
        if(pkg)return pkg[1]+'Assets'
        if(!match)throw Error('No Unity project for '+file)
        return match[0].slice(0,-1)
    }
    function resolveReference(file){
        const reference=JSON.parse(read(file)).reference
        if(!reference)throw Error('Missing assembly reference '+file)
        const dir=unityAssets(file)
        const matches=[]
        for(const name of fs.readdirSync(path.join(root,dir),{recursive:true})){
            if(!/\.asmdef$/i.test(name))continue
            const def=path.posix.join(dir,name.replaceAll('\\','/'))
            if(reference.startsWith('GUID:')){
                if(fs.existsSync(path.join(root,def+'.meta'))&&read(def+'.meta').match(/^guid:\s*([a-f\d]+)/mi)?.[1]===reference.slice(5))matches.push(def)
            }else if(JSON.parse(read(def)).name===reference)matches.push(def)
        }
        if(matches.length!==1)throw Error('Unresolved assembly reference '+file)
        return matches[0]
    }
    function unit(file){
        const assets=file.match(/^(?:.*?\/)?Assets\//)
        const isUnity=assets&&fs.existsSync(path.join(root,assets[0],'../ProjectSettings/ProjectVersion.txt'))
        let dir=path.posix.dirname(file)
        for(;;){
            if(units.has(dir))return units.get(dir)
            if(!fs.existsSync(path.join(root,dir))){
                if(dir==='.')throw Error('Missing project root')
                dir=path.posix.dirname(dir)
                continue
            }
            const defs=fs.readdirSync(path.join(root,dir)).filter(n=>/\.(asmdef|asmref)$/i.test(n)||(!isUnity&&/\.csproj$/i.test(n)))
            if(defs.length){
                if(defs.length!==1)throw Error('Ambiguous assembly: '+dir)
                const fileName=path.posix.join(dir,defs[0])
                const definition=/\.asmref$/i.test(fileName)?resolveReference(fileName):fileName
                units.set(dir,definition)
                return definition
            }
            if(isUnity&&dir+'/'===assets[0])throw Error('Missing Unity assembly definition for '+file)
            if(dir==='.')return ''
            dir=path.posix.dirname(dir)
        }
    }
    const names=changed.map(f=>path.relative(root,path.resolve(f)).replaceAll('\\','/'))
    const selected=new Set(names.map(unit))
    if(selected.size!==1)throw Error('Multiple compilation units need separate caller evidence')
    const definition=[...selected][0]
    const folder=definition?path.posix.dirname(definition):'.'
    let unity=null,projectConfiguration
    let implicitUsings=false
    let includes
    let assets,base,settings
    if(definition.endsWith('.csproj')){
        const xml=read(definition)
        const declared=xml.replace(/<!--[\s\S]*?-->/g,'')
        projectConfiguration={file:definition,declared:[...declared.matchAll(/<(TargetFrameworks?|OutputType|StartupObject)>\s*([\w.;+-]+)\s*<\/\1>/gi)].map(m=>m[0]).slice(0,8)}
        if(/<Using\b/i.test(xml))throw Error('Custom global imports in '+definition)
        implicitUsings=/<ImplicitUsings>\s*(enable|true)\s*<\/ImplicitUsings>/i.test(xml)
        if(implicitUsings&&!/<Project\s+Sdk="Microsoft\.NET\.Sdk"/i.test(xml))throw Error('Unresolved SDK imports')
        if(/<ProjectReference\b|<Compile\b[^>]*(?:Condition|Remove|Exclude)\s*=|<Import\b/i.test(xml))throw Error('Unsupported source selection in '+definition)
        if(/<EnableDefaultCompileItems>\s*false\s*<\/EnableDefaultCompileItems>/i.test(xml)){
            includes=[...xml.matchAll(/<Compile\s+Include="([^"]+)"/gi)].map(m=>path.posix.join(folder,m[1].replaceAll('\\','/')))
            if(includes.some(f=>/[*?;$]/.test(f)||f.startsWith('../')))throw Error('Unresolved compile inputs')
        }else if(/<Compile\b/i.test(xml))throw Error('Unresolved compile items')
    }else if(definition){
        settings=JSON.parse(read(definition))
        if(settings.includePlatforms?.length||settings.excludePlatforms?.length||settings.defineConstraints?.length)throw Error('Unsupported assembly conditions')
        assets=unityAssets(definition)
        const metadata=read(path.posix.join(path.posix.dirname(assets),'ProjectSettings/ProjectVersion.txt'))
        const editor=metadata.match(/^m_EditorVersion:\s*([\w.]+)\s*$/m)?.[1]
        if(!editor)throw Error('Cannot identify Unity editor')
        base=process.env.UNITY_EDITOR_PATH?path.dirname(process.env.UNITY_EDITOR_PATH):path.join(path.parse(root).root,'Unity Hub','Editor',editor,'Editor')
        if(path.basename(path.dirname(base))!==editor&&fs.existsSync(path.resolve(root,assets,'../Library/Bee/artifacts')))throw Error('Unity version mismatch: '+editor)
    }
    function collect(dir,linked){
        const entries=fs.readdirSync(path.join(root,dir),{withFileTypes:true})
        if(!linked&&dir!==folder&&entries.some(e=>/\.(asmdef|asmref)$/i.test(e.name)||(!assets&&/\.csproj$/i.test(e.name))))return
        for(const e of entries){
            if(e.name==='.git'||(e.name==='$Trash'&&(dir==='.'||path.resolve(root,dir,e.name)===temporary)))continue
            const file=path.posix.join(dir,e.name)
            if(e.isSymbolicLink())throw Error('Unresolved trace link: '+file)
            if(e.isDirectory()){
                if(dir===folder&&definition.endsWith('.csproj')&&/^(bin|obj)$/i.test(e.name))continue
                collect(file)
            }else if(/\.(cs|rsp|props|targets|asmdef|asmref|csproj)$/i.test(e.name))read(file)
        }
    }
    const packageTarget=assets&&!definition.startsWith(assets+'/')
    if(includes)includes.forEach(f=>read(f))
    else if(!packageTarget)collect(folder)
    if(assets&&!packageTarget){
        const guidFile=definition+'.meta'
        const guid=fs.existsSync(path.join(root,guidFile))?read(guidFile).match(/^guid:\s*([a-f\d]+)/mi)?.[1]:null
        for(const asset of fs.readdirSync(path.join(root,assets),{recursive:true})){
            if(!/\.asmref$/i.test(asset))continue
            const file=path.posix.join(assets,asset.replaceAll('\\','/'))
            const reference=JSON.parse(read(file)).reference
            if(!reference||(!guid&&reference.startsWith('GUID:')))throw Error('Unresolved assembly reference '+file)
            if(reference===settings.name||reference==='GUID:'+guid)collect(path.posix.dirname(file),true)
        }
    }
    if(assets){
        const track=file=>{
            if(!files.has(file))files.set(file,digest(fs.readFileSync(file)))
        }
        const projectSources=packageTarget?null:[...files.keys()].filter(f=>/\.cs$/i.test(f))
        unity=resolveUnity(root,assets,base,settings,read,track,projectSources,new Set(names),path.relative(root,cache).replaceAll('\\','/'))
    }
    return {root,files,unity,implicitUsings,projectConfiguration,signature:digest(JSON.stringify([root,unity?.context,...files]))}
}
function proofGraph(variants,inspectUncalled){
    const methods={},paths=new Map(),sites=[],ids=new Map(),collections=new Map()
    function describe(edge,key){
        const {Receivers,Current,ConditionalSymbols,...rest}=edge
        const info={...rest,Caller:key(edge.Caller)}
        if(ConditionalSymbols)info.conditionalSymbols=ConditionalSymbols
        return info
    }
    function site(edge,key){
        const info={...describe(edge,key),Target:key(edge.Target)}
        const id=JSON.stringify(info)
        if(!ids.has(id)){
            ids.set(id,sites.length)
            sites.push(info)
        }
        return ids.get(id)
    }
    for(const [build,graph] of Object.entries(variants)){
        if(!graph)continue
        if(graph.gaps.length)throw Error('Caller trace blocked: '+graph.gaps.slice(0,5).join(', '))
        for(const change of graph.collections){
            const key=JSON.stringify(change)
            if(!collections.has(key))collections.set(key,{...change,builds:[]})
            collections.get(key).builds.push(build)
        }
        const key=id=>build+'/'+id
        for(const [id,m] of Object.entries(graph.methods))methods[key(id)]=m
        for(const changed of graph.targets){
            const start=paths.size
            function expand(target,route,seen,noSourceCaller){
                if(seen.has(target))throw Error('Recursive callee requires confirmation: '+target)
                if(paths.size>=128)throw Error('Caller path limit reached')
                const next=graph.calls.filter(e=>e.Caller===target)
                const boundaries=graph.boundaries.filter(e=>e.Caller===target)
                if(target===changed||!next.length||boundaries.length||graph.methods[target].Assembly!==graph.methods[changed].Assembly){
                    const sequence=route.map(e=>site(e,key))
                    const id=JSON.stringify([build,changed,target,sequence])
                    paths.set(id,{changed:key(changed),target:key(target),route:sequence,builds:[build],boundaries:boundaries.map(e=>describe(e,key)),noSourceCaller})
                }
                for(const edge of next)expand(edge.Target,[...route,edge],new Set([...seen,target]),noSourceCaller)
            }
            function visit(current,route,seen,receivers){
                if(seen.has(current))throw Error('Recursive path requires confirmation: '+current)
                if(paths.size>128)throw Error('Caller path limit reached')
                const incoming=graph.edges.filter(edge=>edge.Target===current)
                if(graph.entries.includes(current)){
                    expand(changed,route,new Set())
                }else if(!incoming.length){
                    if(current===changed&&graph.methods[current].AutoAccessor)
                        paths.set(key(changed),{changed:key(changed),target:key(changed),unreferencedAutoAccessor:true,route:[],builds:[build],boundaries:[]})
                    else if(inspectUncalled&&graph.methods[current])
                        expand(changed,route,new Set(),key(current))
                    else throw Error('Unresolved entry: '+current+' in '+build)
                }
                for(const edge of incoming){
                    const candidates=receivers && edge.Receivers ? receivers.filter(r=>edge.Receivers.includes(r)) : edge.Receivers
                    if(candidates?.length===0)continue
                    visit(edge.Caller,[edge,...route],new Set([...seen,current]),edge.Current?candidates:null)
                }
            }
            visit(changed,[],new Set())
            if(paths.size===start){
                if(!graph.methods[changed].EmptyOverride)throw Error('No compatible caller: '+changed)
                paths.set(key(changed),{changed:key(changed),target:key(changed),emptyUncalledOverride:true,route:[],builds:[build],boundaries:[]})
            }
        }
    }
    return {methods,sites,paths:[...paths.values()],collections:[...collections.values()]}
}
function ranges(tmp,file){
    const before=path.join(tmp,'before',file)
    if(!fs.existsSync(before))return [[1,2147483647]]
    const diff=spawnSync('git',['-c','core.autocrlf=false','diff','--no-index','--no-ext-diff','--no-textconv','-U0','--',before,path.join(tmp,'after',file)],options)
    if(diff.status===0)return []
    if(diff.status!==1)throw Error('Cannot find changed methods in '+file)
    const lines=[...diff.stdout.matchAll(/^@@ -[\d,]+ \+(\d+)(?:,(\d+))? @@/gm)].map(m=>{
        const start=Number(m[1])
        if(m[2]==='0')return [start+1,start]
        return [start,start+Number(m[2]??1)-1]
    })
    if(!lines.length)throw Error('No readable C# diff for '+file)
    return lines
}
function database(home){
    const db=new DatabaseSync(path.join(home,'trace-cache.sqlite'))
    db.exec('pragma busy_timeout=5000;create table if not exists approved(key text primary key, record text not null)')
    return db
}
function analyze(home,snapshot,targets,Preview,inspectUncalled){
    const builds=path.join(home,'$Trash','tracer')
    fs.mkdirSync(builds,{recursive:true})
    const output=fs.mkdtempSync(path.join(builds,'build-'))
    const env={...process.env,DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE:'true',DOTNET_CLI_HOME:builds,DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_NOLOGO:'1',DOTNET_GENERATE_ASPNET_CERTIFICATE:'false'}
    try{
        execFileSync('dotnet',['build',project,'-c','Release','--disable-build-servers','--artifacts-path',output,'--nologo','-p:NuGetAudit=false','-p:ImportDirectoryBuildProps=false','-p:ImportDirectoryBuildTargets=false'],{...options,env,cwd:tool})
        const SourceOnly=!!snapshot.unity?.context.sourceOnly
        const Files=SourceOnly?snapshot.unity.units.flatMap(unit=>unit.Files):[...snapshot.files.keys()].filter(f=>/\.cs$/i.test(f))
        const input=JSON.stringify({Files,Targets:targets,Units:SourceOnly?null:snapshot.unity?.units,HasImplicitUsings:snapshot.implicitUsings,SourceOnly,Preview})
        const variants=JSON.parse(execFileSync('dotnet',[path.join(output,'bin','CallTrace','release','CallTrace.dll')],{...options,env,cwd:snapshot.root,input}))
        const responsibilities=variants.normal.responsibilities
        if(variants.unity&&JSON.stringify(variants.unity.responsibilities)!==JSON.stringify(responsibilities))
            for(const fact of variants.unity.responsibilities)
                if(!responsibilities.some(r=>JSON.stringify(r)===JSON.stringify(fact)))responsibilities.push({...fact,editor:true})
        if(Preview)return responsibilities
        const builds=Object.values(variants).filter(Boolean)
        const gaps=builds.flatMap(build=>build.gaps||[])
        const incomplete=gaps.length&&builds.some(build=>build.collections.length)?gaps.slice(0,5).join(', '):null
        const graph=SourceOnly||incomplete?{methods:{},sites:[],paths:[]} : proofGraph(variants,inspectUncalled)
        if(SourceOnly)graph.sourceTargets=targets
        else if(incomplete)graph.incomplete=incomplete
        if(SourceOnly||incomplete){
            const changes=new Map()
            for(const build of builds)for(const change of build.collections)changes.set(JSON.stringify(change),change)
            graph.collections=[...changes.values()]
        }
        if(snapshot.projectConfiguration)graph.projectConfiguration=snapshot.projectConfiguration
        graph.responsibilities=responsibilities
        graph.consumers=variants.normal.consumers
        if(variants.unity&&JSON.stringify(variants.unity.consumers)!==JSON.stringify(graph.consumers))
            graph.editorConsumers=variants.unity.consumers
        if(snapshot.unity)graph.unity=snapshot.unity.context
        return graph
    }finally{fs.rmSync(output,{recursive:true,force:true})}
}
function preview(home,root,dir,files,projectRoot){
    const changed=files.filter(f=>/\.cs$/i.test(f)).map(f=>path.resolve(root,f))
    if(!changed.length)return []
    const snapshot=inventory(root,changed,path.join(dir,'locked'),projectRoot)
    const targets=Object.fromEntries(changed.map(f=>[path.relative(snapshot.root,f).replaceAll('\\','/'),[[1,2147483647]]]))
    return analyze(home,snapshot,targets,true)
}
function prepare(home,root,tmp,data,previous,settings){
    const edits=new Map()
    for(const [file,analysis] of Object.entries(data.analysis)){
        if(!/\.cs$/i.test(file)||(analysis.excluded&&!/(^|\/)(Library\/PackageCache|Packages)\/com\.oojjrs\./.test(file)))continue
        const lines=ranges(tmp,file)
        if(lines.length)edits.set(file,lines)
    }
    const changed=[...edits.keys()]
    if(!changed.length)return
    const collect=()=>inventory(root,changed.map(f=>path.resolve(root,f)),path.join(path.dirname(tmp),'locked'),data.project?.root)
    const snapshot=collect()
    const targets={}
    for(const file of changed){
        const name=path.relative(snapshot.root,path.resolve(root,file)).replaceAll('\\','/')
        if(snapshot.files.get(name)!==data.files[file])throw Error('Missing or changed C# source '+file)
        targets[name]=edits.get(file)
    }
    const inspectUncalled=settings?.inspectUncalled===true
    const key=digest(JSON.stringify([version,inspectUncalled,snapshot.root,targets,Object.keys(targets).map(f=>snapshot.files.get(f)),data.guide.scope]))
    function attach(trace){
        if(process.platform==='win32'){
            const files=trace.sourceFiles||[...new Set(Object.values(trace.evidence.methods).map(m=>m.File))]
            data.sources=sources.context(snapshot,files,targets)
            data.lookup=sources.manifest(snapshot)
            if(trace.evidence&&!previous)sources.outline(trace.evidence,data.sources)
        }
        if(trace.evidence&&JSON.stringify(trace.evidence).length>140000)throw Error('Caller trace too large. Narrow the change.')
        return trace
    }
    if(previous){
        if(key!==previous.key||snapshot.signature!==previous.fingerprint)throw Error('Caller evidence changed. Review again.')
        return attach(previous)
    }
    const db=database(home)
    try{
        const row=db.prepare('select record from approved where key=?').get(key)
        if(row){
            const cached=JSON.parse(row.record)
            if(cached.key===key&&cached.fingerprint===snapshot.signature)return attach(cached)
        }
    }finally{db.close()}
    const graph=analyze(home,snapshot,targets,false,inspectUncalled)
    if(snapshot.signature!==collect().signature)throw Error('Sources changed during trace')
    return attach({key,fingerprint:snapshot.signature,evidence:graph})
}
function required(trace){
    const graph=trace?.evidence
    if(!graph)return {}
    const proofs={}
    if(graph.unity?.sourceOnly){
        const targets=Object.entries(graph.sourceTargets||{})
        if(!targets.length)throw Error('Missing source review targets')
        targets.forEach(([file,ranges],i)=>proofs['source#'+i]={file,ranges})
        return proofs
    }
    const groups=new Map()
    graph.paths.forEach(({changed,target,builds,emptyUncalledOverride,unreferencedAutoAccessor,noSourceCaller,route,boundaries},i)=>{
        const method=graph.methods[target]
        const key=JSON.stringify([changed,target,builds])
        if(!groups.has(key)){
            const record={changed,target,method:method.Name,assembly:method.Assembly,builds,paths:[],emptyUncalledOverride,unreferencedAutoAccessor,boundaries:boundaries.map(e=>[e.Line,e.Target])}
            proofs['trace#'+groups.size]=record
            groups.set(key,record)
        }
        const group=groups.get(key)
        group.paths.push(i)
        if(noSourceCaller&&!(group.noSourceCallers||[]).includes(noSourceCaller))
            (group.noSourceCallers??=[]).push(noSourceCaller)
        const conditions=[...route.map(id=>graph.sites[id]),...boundaries].filter(e=>e.conditionalSymbols)
        if(conditions.length)
            (group.conditionalSymbols??={})[i]=conditions.map(e=>e.conditionalSymbols)
    })
    return proofs
}
function remember(home,trace,verdict){
    if(!trace?.evidence||trace.evidence.unity?.sourceOnly||trace.evidence.incomplete)return
    const {evidence,...identity}=trace
    if(evidence.sites.some(s=>s.conditionalSymbols)||evidence.paths.some(p=>p.noSourceCaller||p.boundaries.some(b=>b.conditionalSymbols)))return
    const guarantees=Object.entries(required(trace)).map(([id,target])=>({...target,reason:verdict.resolutions[id].reason}))
    const sourceFiles=[...new Set(Object.values(evidence.methods).map(m=>m.File))]
    const record={...identity,guarantees,sourceFiles,projectConfiguration:evidence.projectConfiguration,collections:evidence.collections,responsibilities:evidence.responsibilities,consumers:evidence.consumers,editorConsumers:evidence.editorConsumers,sites:evidence.sites,paths:evidence.paths,source:verdict.source,unity:evidence.unity}
    const db=database(home)
    try{db.prepare('insert or replace into approved values(?,?)').run(trace.key,JSON.stringify(record))}
    finally{db.close()}
}
module.exports={preview,prepare,required,remember,ranges}
