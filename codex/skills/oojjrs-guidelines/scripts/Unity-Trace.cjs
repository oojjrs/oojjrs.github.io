'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {execFileSync}=require('node:child_process')
const {createHash}=require('node:crypto')
const local=path.posix.join
const owned=/^com\.oojjrs\.[\w.-]+$/
const slash=s=>s.replaceAll('\\','/')

function gitSources(root,entry,withMetadata){
    const pkg=entry.version.match(/^https:\/\/github\.com\/oojjrs\/unity_([a-z][a-z0-9]*)\.git\?path=\/(Packages\/src|Assets)(?:#.*)?$/i)
    if(!pkg||!/^[a-f0-9]{40}$/.test(entry.hash))throw Error('Unsupported Git package source: '+entry.version)
    const parent=process.env.STYLE_REVIEW_SOURCES||path.parse(root).root
    const repo=path.resolve(parent,'Unity'+pkg[1][0].toUpperCase()+pkg[1].slice(1))
    const result=execFileSync('git',['--no-replace-objects','--no-lazy-fetch','-C',repo,'ls-tree','-rz',entry.hash+':'+pkg[2]],{encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:16777216})
    const expected=new Map()
    for(const line of result.split('\0')){
        const match=line.match(/^100(?:644|755) blob ([a-f0-9]{40})\t(.+\.(?:cs|asmdef|asmref|asmdef\.meta))$/i)
        if(match)expected.set(match[2],match[1])
        else if(withMetadata){
            const meta=line.match(/^100(?:644|755) blob ([a-f0-9]{40})\t(.+\.cs\.meta)$/i)
            if(meta)expected.set(meta[2],meta[1])
        }
    }
    if(!expected.size)throw Error('Missing Git package contents: '+entry.hash)
    return {repo,index:expected}
}
function blob(bytes){
    return createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')
}

function readBlobs(repo,index){
    const files=[...index.keys()]
    const data=execFileSync('git',['--no-replace-objects','--no-lazy-fetch','-C',repo,'cat-file','--batch'],{
        input:files.map(f=>index.get(f)+'\n').join(''),windowsHide:true,timeout:20000,maxBuffer:64*1024*1024
    })
    let offset=0
    const result=new Map()
    for(const file of files){
        const end=data.indexOf(10,offset)
        const header=data.toString('ascii',offset,end).split(' ')
        const bytes=data.subarray(end+1,end+1+Number(header[2]))
        if(header[1]!=='blob'||header[0]!==index.get(file)||blob(bytes)!==header[0])throw Error('Invalid locked source '+file)
        result.set(file,bytes)
        offset=end+bytes.length+2
    }
    return result
}

function pinnedSources(root,folder,settings,projectSources,read,locked,direct){
    if(!folder||path.isAbsolute(folder)||folder.split('/').includes('..'))throw Error('Invalid source cache')
    const versions={}
    const files=[...projectSources],scriptGuids=new Map()
    const names=Object.keys(locked).filter(n=>owned.test(n)).sort()
    if(Object.keys(direct).some(n=>owned.test(n)&&!names.includes(n)))throw Error('Incomplete lock for owned packages')
    for(const name of names){
        const entry=locked[name]
        if(entry.source!=='git'||(entry.depth===0&&direct[name]!==entry.version))throw Error('Cannot verify locked source '+name)
        const {repo,index}=gitSources(root,entry,true)
        if(path.basename(repo).toLowerCase()!=='unity'+name.slice('com.oojjrs.'.length).toLowerCase())throw Error('Package repository mismatch: '+name)
        const sources=readBlobs(repo,index)
        const prefix=local(folder,name+'@'+entry.hash.slice(0,12))
        versions[name]={revision:entry.hash,folder:prefix}
        for(const [file,bytes] of sources){
            if(/\.cs\.meta$/i.test(file)){
                const guid=bytes.toString('utf8').match(/^guid:\s*([a-f\d]{32})\s*$/mi)?.[1]
                if(guid)scriptGuids.set(local(prefix,file.slice(0,-5)),guid.toLowerCase())
                continue
            }
            if(!/\.cs$/i.test(file))continue
            if(file.split('/').some(s=>!s||s==='.'||s==='..'||/[\\:]/.test(s)))throw Error('Invalid locked source path')
            const relative=local(prefix,file)
            const full=path.resolve(root,relative)
            if(!full.startsWith(path.resolve(root,folder)+path.sep))throw Error('Invalid source cache')
            if(!fs.existsSync(full)){
                let parent=root
                for(const part of relative.split('/').slice(0,-1)){
                    parent=path.join(parent,part)
                    if(!fs.existsSync(parent))fs.mkdirSync(parent)
                    if(fs.realpathSync(parent)!==parent)throw Error('Linked source cache')
                }
                fs.writeFileSync(full,bytes,{flag:'wx'})
            }
            if(!read(relative,true).equals(bytes))throw Error('Changed locked source '+relative)
            files.push(relative)
        }
    }
    return {units:[{Name:settings.name,Files:files}],scriptGuids,context:{sourceOnly:true,versions}}
}

function resolveUnity(root,assets,base,settings,read,track,projectSources,edits,cache){
    const project=path.posix.dirname(assets)
    const projectRoot=path.resolve(root,project)
    const editorRoot=path.resolve(base,'Data')
    const artifacts=local(project,'Library/Bee/artifacts')
    const inProject=file=>local(project,file)
    const inputs=new Map()
    const readOnce=file=>{
        if(!inputs.has(file))inputs.set(file,read(file))
        return inputs.get(file)
    }
    const exists=file=>fs.existsSync(path.join(root,file))
    const lockFile=inProject('Packages/packages-lock.json')
    const locked=exists(lockFile)?JSON.parse(readOnce(lockFile)).dependencies:{}
    const manifestFile=inProject('Packages/manifest.json')
    const direct=exists(manifestFile)?JSON.parse(readOnce(manifestFile)).dependencies:{}
    const candidates=exists(artifacts)?fs.readdirSync(path.join(root,artifacts),{recursive:true}).filter(p=>path.basename(p)===settings.name+'.rsp').map(p=>local(artifacts,slash(p))).sort():[]
    if(projectSources&&!candidates.length&&!exists(inProject('Library/PackageManager/projectResolution.json')))
        return pinnedSources(root,cache,settings,projectSources,read,locked,direct)
    const packages=new Map(),owners=new Map(),folders=new Map(),members=new Map()
    const definitions=new Map(),guids=new Map()
    function ownDefinition(def,file){
        if(!def.name||definitions.has(def.name))throw Error('Missing or duplicate assembly: '+file)
        definitions.set(def.name,def)
        if(!exists(file+'.meta'))throw Error('Missing assembly identity: '+file)
        const guid=readOnce(file+'.meta').match(/^guid:\s*([a-f\d]{32})$/mi)?.[1]?.toLowerCase()
        if(!guid||guids.has(guid))throw Error('Unresolved assembly GUID: '+file)
        guids.set(guid,def.name)
    }
    function declaredDependencies(def){
        return new Set((def.references||[]).map(id=>id.startsWith('GUID:')?guids.get(id.slice(5).toLowerCase()):id).filter(id=>definitions.has(id)))
    }
    const versions={}
    function register(name){
        if(packages.has(name))return packages.get(name)
        const entry=locked[name]
        if(!entry||!owned.test(name))throw Error('Missing owned Unity dependency: '+name)
        if(entry.depth===0&&(!direct[name]||(entry.source==='git'&&direct[name]!==entry.version)))throw Error('Manifest and package lock differ: '+name)
        const folder=inProject('Library/PackageManager')
        const resolution=JSON.parse(readOnce(local(folder,'projectResolution.json')))
        const matches=Object.values(resolution.outputs).filter(p=>p.name===name)
        if(matches.length!==1)throw Error('Ambiguous package resolution: '+name)
        const pkg=matches[0]
        const relative=slash(path.relative(projectRoot,pkg.resolvedPath))
        if(relative!=='Packages/'+name&&(!relative.startsWith('Library/PackageCache/'+name+'@')||relative.split('/').length!==3))throw Error('Outside Unity project: '+name)
        const manifest=JSON.parse(readOnce(inProject(relative+'/package.json')))
        if(manifest.name!==name||manifest.version!==pkg.version||pkg.source!==entry.source)throw Error('Package identity mismatch: '+name)
        if(entry.source==='git'){
            const records=readOnce(local(folder,'ProjectCache')).split(/^- packageId: /m).filter(s=>s.startsWith(name+'@'+entry.version+'\n')||s.startsWith(name+'@'+entry.version+'\r\n'))
            const record=records[0]||''
            if(records.length!==1||!/^  isInstalled: 1$/m.test(record)||slash(record.match(/^  resolvedPath: (.+)$/m)?.[1]||'')!==slash(pkg.resolvedPath)||!/^[a-f0-9]{40}$/i.test(entry.hash)||record.match(/^  git:\r?\n    hash: (\w+)$/m)?.[1]!==entry.hash||!pkg.fingerprint||pkg.fingerprint!==manifest._fingerprint)throw Error('Git package revision mismatch: '+name)
        }else if(entry.source==='registry'){
            if(entry.version!==manifest.version)throw Error('Registry package mismatch: '+name)
        }else if(!['embedded','local'].includes(entry.source))throw Error('Unsupported package source: '+name)
        const expected=entry.source==='git'?gitSources(root,entry).index:null
        const sources=[]
        for(const file of fs.readdirSync(path.join(projectRoot,relative),{recursive:true})){
            if(!/\.(cs|asmdef|asmref|asmdef\.meta)$/i.test(file))continue
            const member=slash(file)
            const full=inProject(relative+'/'+member)
            const bytes=read(full,true)
            if(expected){
                const oid=expected.get(member)
                if(!edits.has(full)&&blob(bytes)!==oid&&blob(Buffer.from(bytes.toString('latin1').replaceAll('\r\n','\n'),'latin1'))!==oid)throw Error('Package source differs from pinned commit: '+full)
                expected.delete(member)
            }
            if(/\.asmdef$/i.test(file)){
                const def=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''))
                ownDefinition(def,full)
                const assembly=def.name
                owners.set(assembly,name)
                members.set(assembly,new Set())
                folders.set(path.posix.dirname(full),assembly)
            }else if(/\.cs$/i.test(file))sources.push(full)
        }
        if(expected?.size)throw Error('Missing pinned source: '+expected.keys().next().value)
        for(const file of sources){
            let dir=path.posix.dirname(file)
            while(!folders.has(dir)&&dir!=='.')dir=path.posix.dirname(dir)
            if(folders.has(dir))members.get(folders.get(dir)).add(file)
        }
        versions[name]={version:manifest.version,revision:entry.hash,folder:relative}
        packages.set(name,relative)
        return relative
    }

    for(const name of Object.keys(locked).filter(n=>owned.test(n)).sort())register(name)
    const editors=candidates.filter(p=>/^-define:UNITY_EDITOR$/m.test(readOnce(p)))
    if(editors.length>1)throw Error('Ambiguous Unity editor response for '+settings.name)
    const selected=editors[0]
    const dir=selected&&path.posix.dirname(selected)
    const parsed=new Map()
    const ownedSource=file=>/^(?:Library\/PackageCache|Packages)\/com\.oojjrs\./.test(file)
    function hasSource(file){
        const first=readOnce(file).match(/^"([^"]+\.cs)"$/mi)?.[1]
        return first&&(ownedSource(slash(first))||/^Assets\/(Sources|Editor)\//.test(slash(first)))
    }
    function response(file){
        if(parsed.has(file))return parsed.get(file)
        const lines=readOnce(file).split(/\r?\n/)
        const sources=lines.filter(s=>/^".+\.cs"$/i.test(s)).map(s=>slash(s.slice(1,-1)))
        const references=lines.filter(s=>/^[-/](?:r|reference):/i.test(s)).map(line=>{
            const name=line.match(/^[-/](?:r|reference):"([^"]+\.dll)"$/i)?.[1]
            if(!name)throw Error('Unsupported Unity reference '+line)
            const ref=path.resolve(projectRoot,name)
            if(![projectRoot,editorRoot].some(d=>ref.startsWith(d+path.sep))||fs.realpathSync(ref)!==ref)throw Error('Unresolved Unity reference '+name)
            track(ref)
            return ref
        })
        const defines=lines.filter(l=>l.startsWith('-define:')).map(l=>l.slice(8))
        if(!defines.includes('UNITY_EDITOR'))throw Error('Missing editor configuration in '+file)
        const result={sources,references,defines}
        parsed.set(file,result)
        return result
    }
    {
        const aliases=[],sources=[]
        for(const folder of ['Sources','Editor']){
            const projectFolder=local(assets,folder)
            if(!exists(projectFolder))continue
            for(const name of fs.readdirSync(path.join(root,projectFolder),{recursive:true})){
                const file=local(projectFolder,slash(name))
                if(/\.asmdef$/i.test(file)){
                    const def=JSON.parse(readOnce(file))
                    ownDefinition(def,file)
                    const dir=path.posix.dirname(file)
                    if(folders.has(dir))throw Error('Ambiguous Unity assembly: '+dir)
                    folders.set(dir,def.name)
                    members.set(def.name,new Set())
                }else if(/\.asmref$/i.test(file))aliases.push(file)
                else if(/\.cs$/i.test(file))sources.push(file)
            }
        }
        for(const file of aliases){
            const id=JSON.parse(readOnce(file)).reference
            const assembly=id.startsWith('GUID:')?guids.get(id.slice(5).toLowerCase()):id
            const dir=path.posix.dirname(file)
            if(folders.has(dir)||!members.has(assembly))throw Error('Unknown consumer alias: '+file)
            folders.set(dir,assembly)
        }
        for(const source of sources){
            let dir=path.posix.dirname(source)
            while(!folders.has(dir)&&dir!=='.')dir=path.posix.dirname(dir)
            if(!folders.has(dir))throw Error('No assembly for consumer: '+source)
            members.get(folders.get(dir)).add(source)
            readOnce(source)
        }
        if(projectSources){
            const own=members.get(settings.name)
            if(!own||own.size!==projectSources.length||projectSources.some(f=>!own.has(f)))throw Error('Project source membership mismatch: '+settings.name)
        }
        if(!selected){
            if(!members.has(settings.name))throw Error('Unmapped assembly: '+settings.name)
            const units=Array.from(members,([Name,files])=>({Name,Files:[...files]}))
            return {units,context:{sourceOnly:true,versions}}
        }
        for(const [name,files] of members){
            if(owners.has(name)||!files.size)continue
            const rsp=local(dir,name+'.rsp')
            if(!exists(rsp))throw Error('Missing project response: '+name)
            const listed=response(rsp).sources.map(inProject)
            if(files.size!==listed.length||listed.some(f=>!files.has(f))||new Set(listed).size!==listed.length)throw Error('Unity consumer responses miss or misassign sources: '+name)
        }
    }
    const units=new Map()
    const pending=new Set()
    function add(file){
        const name=path.posix.basename(file,'.rsp')
        if(units.has(name))return
        if(pending.has(name))throw Error('Cyclic Unity assembly '+name)
        pending.add(name)
        const {sources,references,defines}=response(file)
        const isProject=sources.every(s=>s.startsWith('Assets/'))
        const files=[]
        if(isProject&&name===settings.name&&projectSources){
            files.push(...projectSources)
        }else{
            if(!sources.length)throw Error('No sources: '+name)
            for(const source of sources){
                const pkg=source.match(/^(?:Library\/PackageCache|Packages)\/(com\.oojjrs\.[\w.-]+)(?:@[^/]+)?\//)?.[1]
                if(source.split('/').includes('..')||(!isProject&&(!pkg||!source.startsWith(register(pkg)+'/'))))throw Error('Unresolved Unity source: '+source)
                const relative=inProject(source)
                readOnce(relative)
                files.push(relative)
            }
        }
        if(isProject&&!members.has(name))throw Error('Unmapped consumer assembly: '+name)
        if(!isProject){
            const expected=members.get(name)
            if(!expected||expected.size!==files.length||files.some(f=>!expected.has(f))||new Set(files).size!==files.length)throw Error('Incomplete Unity package response: '+name)
        }else if(owners.has(name))throw Error('Package and project assemblies conflict: '+name)
        const dependencies=[],external=[]
        for(const ref of references){
            const linked=path.basename(ref).match(/^(.+)\.ref\.dll$/)?.[1]
            const sibling=linked&&local(dir,linked+'.rsp')
            if(linked&&exists(sibling)&&path.dirname(ref)===path.resolve(root,dir)){
                if(hasSource(sibling)){
                    add(sibling)
                    dependencies.push(linked)
                    continue
                }
            }
            if(definitions.has(linked)||definitions.has(path.basename(ref,'.dll'))||/^oojjrs\./i.test(path.basename(ref)))throw Error('Missing package sources for '+ref)
            external.push(ref)
        }
        const declared=declaredDependencies(definitions.get(name)||{})
        for(const dependency of dependencies){
            if(!declared.has(dependency))throw Error('Unity response has undeclared dependency: '+name+' -> '+dependency)
        }
        for(const dependency of declared){
            if(!dependencies.includes(dependency))throw Error('Unity assembly dependency missing: '+name+' -> '+dependency)
        }
        if(!external.includes(path.join(editorRoot,'Managed','UnityEngine','UnityEngine.CoreModule.dll'))&&isProject)throw Error('Missing Unity engine metadata')
        units.set(name,{Name:name,Files:files,References:external,Dependencies:dependencies,Defines:defines})
        pending.delete(name)
    }
    add(selected)
    {
        const consumers=fs.readdirSync(path.join(root,dir)).filter(f=>f.endsWith('.rsp')&&!f.endsWith('.mvfrm.rsp')).sort()
        const affected=new Set([settings.name])
        for(const dependency of affected){
            for(const [name,def] of definitions){
                if(affected.has(name)||!declaredDependencies(def).has(dependency))continue
                const source=local(dir,name+'.rsp')
                if(!exists(source)&&def.optionalUnityReferences?.includes('TestAssemblies'))continue
                if(!exists(source)||!hasSource(source))throw Error('Unity consumer response missing: '+name)
                add(source)
                if(!units.get(name).Dependencies.includes(dependency))throw Error('Unity consumer reference missing: '+name)
                affected.add(name)
            }
            for(const file of consumers){
                const name=path.posix.basename(file,'.rsp')
                const source=local(dir,file)
                if(affected.has(name)||!hasSource(source))continue
                if(!response(source).references.some(ref=>path.basename(ref)===dependency+'.ref.dll'))continue
                add(source)
                if(units.get(name).Dependencies.includes(dependency))affected.add(name)
            }
        }
    }
    return {units:[...units.values()],context:{selected,editor:editors.length===1,otherResponses:candidates.filter(p=>p!==selected),versions}}
}
module.exports={resolveUnity}
