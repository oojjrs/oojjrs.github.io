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
const prefabs=require('./Trace-Prefabs.cjs')
const version=digest([__filename,require.resolve('./Trace-Prefabs.cjs'),require.resolve('./Prefab-Yaml.cjs'),path.join(tool,'PrefabFacts.cs'),require.resolve('./Review-Code.cjs'),require.resolve('./Review-Origins.cjs'),require.resolve('./Review-Design.cjs'),require.resolve('./Review-Evidence.cjs'),require.resolve('./Review-Sources.cjs'),require.resolve('./Review-Lookup.cjs'),require.resolve('./Unity-Trace.cjs'),source,path.join(tool,'UiInputs.cs'),require.resolve('./Review-Inputs.cjs'),path.join(tool,'Dispatch.cs'),path.join(tool,'ReviewFacts.cs'),path.join(tool,'Conversions.cs'),path.join(tool,'Presentation.cs'),path.join(tool,'Subscriptions.cs'),path.join(tool,'Consumers.cs'),path.join(tool,'Responsibilities.cs'),project].map(p=>fs.readFileSync(p,'utf8')).join('\n'))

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
    const scriptFiles=unity?unity.units.flatMap(u=>u.Files):[...files.keys()].filter(f=>/\.cs$/i.test(f))
    const prefabIndex=prefabs.scan(root,assets||folder,scriptFiles,new Set(names),read,unity?.scriptGuids)
    return {root,files,unity,implicitUsings,projectConfiguration,prefabIndex,signature:digest(JSON.stringify([root,unity?.context,...files]))}
}
function proofGraph(variants,inspectUncalled){
    const methods={},paths=new Map(),sites=[],ids=new Map(),collections=new Map()
    const subscriptions=[]
    const siteIds=new WeakMap()
    let work=65536,storage=4*1024*1024
    function spend(amount){
        work-=amount
        if(work<0)throw Error('Caller traversal budget exceeded. Narrow the change.')
    }
    function record(id,value){
        storage-=JSON.stringify(value).length
        if(storage<0)throw Error('Caller paths too large. Narrow the change.')
        paths.set(id,value)
    }
    function describe(edge,key){
        const {Receivers,Current,ConditionalSymbols,...rest}=edge
        const info={...rest,Caller:key(edge.Caller)}
        if(ConditionalSymbols)info.conditionalSymbols=ConditionalSymbols
        return info
    }
    function site(edge,key){
        if(siteIds.has(edge))return siteIds.get(edge)
        const info={...describe(edge,key),Target:key(edge.Target)}
        const id=JSON.stringify(info)
        if(!ids.has(id)){
            ids.set(id,sites.length)
            sites.push(info)
        }
        siteIds.set(edge,ids.get(id))
        return ids.get(id)
    }
    const shared=(variants.normal.boundCallbacks||variants.normal.subscriptions?.length)&&variants.unity&&JSON.stringify(variants.normal)===JSON.stringify(variants.unity)
    for(const [build,graph] of Object.entries(variants)){
        if(!graph||shared&&build==='unity')continue
        const builds=shared?['normal','unity']:[build]
        for(const change of graph.collections){
            const key=JSON.stringify(change)
            if(!collections.has(key))collections.set(key,{...change,builds:[]})
            collections.get(key).builds.push(...builds)
        }
        const key=id=>build+'/'+id
        const entries=new Set(graph.entries)
        const callers=Map.groupBy(graph.edges,edge=>edge.Target)
        const callees=Map.groupBy(graph.calls,edge=>edge.Caller)
        const external=Map.groupBy(graph.boundaries,edge=>edge.Caller)
        for(const [id,m] of Object.entries(graph.methods))methods[key(id)]=m
        for(const link of graph.subscriptions||[]){
            const handoff=site(link.Handoff,key)
            const registration=site(link.Registration,key)
            const invocation=site(link.Invocation,key)
            subscriptions.push({handoff,parameter:link.Parameter,registration,event:link.Event,invocation,builds})
        }
        for(const changed of graph.targets){
            const start=paths.size
            function expand(target,route,seen,noSourceCaller){
                if(seen.has(target))throw Error('Recursive callee requires confirmation: '+target)
                const next=callees.get(target)||[]
                const boundaries=external.get(target)||[]
                spend(1+route.length+boundaries.length)
                if(target===changed||!next.length||boundaries.length||graph.methods[target].Assembly!==graph.methods[changed].Assembly){
                    const sequence=route.map(e=>site(e,key))
                    const id=JSON.stringify([build,changed,target,sequence])
                    record(id,{changed:key(changed),target:key(target),route:sequence,builds,boundaries:boundaries.map(e=>describe(e,key)),noSourceCaller})
                }
                seen.add(target)
                for(const edge of next){
                    route.push(edge)
                    expand(edge.Target,route,seen,noSourceCaller)
                    route.pop()
                }
                seen.delete(target)
            }
            function visit(current,route,seen,receivers){
                if(seen.has(current))throw Error('Recursive path requires confirmation: '+current)
                const incoming=callers.get(current)||[]
                spend(1+incoming.length)
                if(entries.has(current)){
                    expand(changed,route.toReversed(),new Set())
                }else if(!incoming.length){
                    if(current===changed&&graph.methods[current].AutoAccessor)
                        record(key(changed),{changed:key(changed),target:key(changed),unreferencedAutoAccessor:true,route:[],builds,boundaries:[]})
                    else if(inspectUncalled&&graph.methods[current])
                        expand(changed,route.toReversed(),new Set(),key(current))
                    else throw Error('Unresolved entry: '+current+' in '+build)
                }
                seen.add(current)
                for(const edge of incoming){
                    const candidates=receivers && edge.Receivers ? receivers.filter(r=>edge.Receivers.includes(r)) : edge.Receivers
                    if(candidates?.length===0)continue
                    route.push(edge)
                    visit(edge.Caller,route,seen,edge.Current?candidates:null)
                    route.pop()
                }
                seen.delete(current)
            }
            visit(changed,[],new Set())
            if(paths.size===start){
                if(!graph.methods[changed].EmptyOverride)throw Error('No compatible caller: '+changed)
                record(key(changed),{changed:key(changed),target:key(changed),emptyUncalledOverride:true,route:[],builds,boundaries:[]})
            }
        }
    }
    return {methods,sites,subscriptions,paths:[...paths.values()],collections:[...collections.values()]}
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
function analyze(home,snapshot,targets,Preview,inspectUncalled,UiInputs){
    const builds=path.join(home,'$Trash','tracer')
    fs.mkdirSync(builds,{recursive:true})
    const output=fs.mkdtempSync(path.join(builds,'build-'))
    const env={...process.env,DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE:'true',DOTNET_CLI_HOME:builds,DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_NOLOGO:'1',DOTNET_GENERATE_ASPNET_CERTIFICATE:'false'}
    try{
        execFileSync('dotnet',['build',project,'-c','Release','--disable-build-servers','--artifacts-path',output,'--nologo','-p:NuGetAudit=false','-p:ImportDirectoryBuildProps=false','-p:ImportDirectoryBuildTargets=false'],{...options,env,cwd:tool})
        const SourceOnly=!!snapshot.unity?.context.sourceOnly
        const Files=SourceOnly?snapshot.unity.units.flatMap(unit=>unit.Files):[...snapshot.files.keys()].filter(f=>/\.cs$/i.test(f))
        const input=JSON.stringify({Files,Targets:targets,PrefabFiles:snapshot.prefabIndex?.files,Units:SourceOnly?null:snapshot.unity?.units,HasImplicitUsings:snapshot.implicitUsings,SourceOnly,Preview,UiInputs})
        const variants=JSON.parse(execFileSync('dotnet',[path.join(output,'bin','CallTrace','release','CallTrace.dll')],{...options,env,cwd:snapshot.root,input}))
        if(UiInputs)return variants.normal.map((proof,i)=>{
            if(!variants.unity||proof.Status!=='verified'||variants.unity[i]?.Status==='verified')return proof
            return {...proof,Status:'ambiguous',editor:variants.unity[i]}
        })
        const responsibilities=variants.normal.responsibilities
        if(variants.unity&&JSON.stringify(variants.unity.responsibilities)!==JSON.stringify(responsibilities))
            for(const fact of variants.unity.responsibilities)
                if(!responsibilities.some(r=>JSON.stringify(r)===JSON.stringify(fact)))responsibilities.push({...fact,editor:true})
        const builds=Object.values(variants).filter(Boolean)
        const prefabsFound=builds.map(v=>prefabs.inspect(snapshot.prefabIndex,v.prefabFacts)).filter(Boolean)
        const wiring=prefabsFound[0]
        for(const other of prefabsFound.slice(1))
            for(const key of ['checks','bindings','routes'])
                for(const item of other[key])
                    if(!wiring[key].some(x=>JSON.stringify(x)===JSON.stringify(item)))wiring[key].push(item)
        if(Preview){
            const collect=name=>[...new Map(builds.flatMap(build=>build[name]).map(f=>[JSON.stringify(f),f])).values()]
            return {responsibilities,prefabs:wiring,secretModels:collect('secretModels'),writes:collect('writes'),primitiveSlots:collect('primitiveSlots'),keeperOperations:collect('keeperOperations')}
        }
        const gaps=[...new Set(builds.flatMap(build=>build.gaps||[]))]
        const incomplete=gaps.length?gaps.slice(0,5).join(', '):null
        const boundCallbacks=builds.some(build=>build.boundCallbacks)
        if(incomplete&&!boundCallbacks&&!builds.some(build=>build.collections.length))
            throw Error('Caller trace blocked: '+incomplete)
        const graph=SourceOnly||incomplete&&!boundCallbacks?{methods:{},sites:[],paths:[]} : proofGraph(variants,inspectUncalled)
        if(SourceOnly)graph.sourceTargets=targets
        else if(incomplete)graph.incomplete=incomplete
        if(SourceOnly||incomplete){
            const changes=new Map()
            for(const build of builds)for(const change of build.collections)changes.set(JSON.stringify(change),change)
            graph.collections=[...changes.values()]
        }
        if(snapshot.projectConfiguration)graph.projectConfiguration=snapshot.projectConfiguration
        for(const name of ['conversions','guards','declarations','presentation','secretModels','writes','primitiveSlots','keeperOperations']){
            const facts=new Map()
            for(const [build,variant] of Object.entries(variants)){
                for(const fact of variant?.[name]||[]){
                    const key=JSON.stringify(fact)
                    if(!facts.has(key))facts.set(key,{...fact,builds:[]})
                    facts.get(key).builds.push(build)
                }
            }
            if(facts.size)graph[name]=[...facts.values()]
        }
        if(wiring)graph.prefabs=wiring
        graph.responsibilities=responsibilities
        graph.consumers=variants.normal.consumers
        if(variants.unity&&JSON.stringify(variants.unity.consumers)!==JSON.stringify(graph.consumers))
            graph.editorConsumers=variants.unity.consumers
        if(snapshot.unity)graph.unity=snapshot.unity.context
        return graph
    }finally{fs.rmSync(output,{recursive:true,force:true})}
}
function plan(home,root,dir,files,projectRoot,inputs){
    const changed=files.filter(f=>/\.cs$/i.test(f)).map(f=>path.resolve(root,f))
    if(!changed.length)return {responsibilities:[]}
    const snapshot=inventory(root,changed,path.join(dir,'locked'),projectRoot)
    const targets=Object.fromEntries(changed.map(f=>[path.relative(snapshot.root,f).replaceAll('\\','/'),[[1,2147483647]]]))
    return analyze(home,snapshot,targets,true,undefined,inputs)
}
function preview(...args){
    return plan(...args).responsibilities
}
function forReview(trace,context,diff){
    if(!trace)return
    const {guarantees,sites,subscriptions,paths,unity,responsibilities,consumers,editorConsumers}=trace
    const graph=trace.evidence||{guarantees,sites,subscriptions,paths,unity,responsibilities,consumers,editorConsumers,prefabs:trace.prefabs}
    const result={...graph}
    delete result.declarations
    delete result.secretModels
    delete result.writes
    delete result.primitiveSlots
    delete result.keeperOperations
    if(graph.methods&&Object.keys(graph.methods).length){
        const supplied=new Map((context||[]).filter(s=>!s.partial).map(s=>[s.file,s.source]))
        for(const [,file,lines] of (diff||'').matchAll(/^--- \/dev\/null\n\+\+\+ b\/(.+\.cs)\t?\n@@ -0,0 \+1(?:,\d+)? @@\n((?:\+[^\n]*\n)+)/gmi))
            supplied.set(file,lines.replace(/^\+/gm,'').replace(/^\uFEFF/,''))
        result.methods={}
        for(const [id,method] of Object.entries(graph.methods)){
            const {Body,...location}=method
            const offset=Number(id.slice(id.lastIndexOf(':')+1))
            result.methods[id]=Body&&supplied.get(method.File)?.startsWith(Body,offset)
                ?{...location,EndLine:method.Line+Body.split(/\r\n?|\n|\u0085|\u2028|\u2029/).length-1}
                :method
        }
        result.sites=graph.sites.map(site=>{
            const {Call,...location}=site
            const source=supplied.get(graph.methods[site.Caller].File)
            return Call&&source?.slice(site.Offset,site.End)===Call?location:site
        })
    }
    const boundariesAt=new Map()
    result.paths=graph.paths.map(({route,noSourceCaller,boundaries},index)=>{
        const path={route,noSourceCaller}
        if(boundaries.length){
            const id=JSON.stringify(boundaries)
            if(boundariesAt.has(id))path.boundariesFrom=boundariesAt.get(id)
            else{
                boundariesAt.set(id,index)
                path.boundaries=boundaries
            }
        }
        return path
    })
    const owners=new Map()
    result.responsibilities=graph.responsibilities?.map((check,i)=>({
        ...check,owners:check.owners.map((owner,j)=>{
            const {Relation,...details}=owner
            const id=JSON.stringify(details)
            if(owners.has(id))return {Type:owner.Type,Relation,detailsFrom:owners.get(id)}
            owners.set(id,[i,j])
            return owner
        })
    }))
    return result
}
function withinBudget(trace,context,diff){
    return JSON.stringify([forReview(trace,context,diff),required(trace)]).length<=140000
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
        if(!withinBudget(trace,data.sources,data.diff))
            throw Error('Caller trace too large. Narrow the change.')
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
    for(const [i,subscription] of (graph.subscriptions||[]).entries())
        proofs['trace#event#'+i]={subscription:i,builds:subscription.builds}
    return proofs
}
function remember(home,trace,verdict){
    if(!trace?.evidence||trace.evidence.unity?.sourceOnly||trace.evidence.incomplete)return
    const {evidence,...identity}=trace
    if(evidence.sites.some(s=>s.conditionalSymbols)||evidence.paths.some(p=>p.noSourceCaller||p.boundaries.some(b=>b.conditionalSymbols)))return
    const guarantees=Object.entries(required(trace)).map(([id,target])=>({...target,reason:verdict.resolutions[id].reason}))
    const sourceFiles=[...new Set(Object.values(evidence.methods).map(m=>m.File))]
    const record={...identity,guarantees,sourceFiles,prefabs:evidence.prefabs,projectConfiguration:evidence.projectConfiguration,conversions:evidence.conversions,guards:evidence.guards,declarations:evidence.declarations,secretModels:evidence.secretModels,writes:evidence.writes,primitiveSlots:evidence.primitiveSlots,keeperOperations:evidence.keeperOperations,presentation:evidence.presentation,collections:evidence.collections,responsibilities:evidence.responsibilities,consumers:evidence.consumers,editorConsumers:evidence.editorConsumers,sites:evidence.sites,subscriptions:evidence.subscriptions,paths:evidence.paths,source:verdict.source,unity:evidence.unity}
    if(!withinBudget(record))return
    const db=database(home)
    try{db.prepare('insert or replace into approved values(?,?)').run(trace.key,JSON.stringify(record))}
    finally{db.close()}
}
module.exports={plan,preview,prepare,required,remember,ranges,forReview}
