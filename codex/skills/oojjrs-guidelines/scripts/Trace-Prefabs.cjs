'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {parse}=require('./Prefab-Yaml.cjs')

function scan(root,folder,sources,targets,read,locked){
    const scripts=new Map(), assets=new Map(), paths=new Map(), matches=new Set()
    function guid(file){
        const meta=file+'.meta'
        if(!locked?.has(file)&&!fs.existsSync(path.join(root,meta)))return
        const id=locked?.get(file)||read(meta).match(/^guid:\s*([\da-f]{32})\s*$/mi)?.[1]?.toLowerCase()
        if(!id)return
        if(paths.has(id)&&paths.get(id)!==file)throw Error('Ambiguous Unity GUID: '+id)
        paths.set(id,file)
        return id
    }
    if(![...targets].some(f=>/\.prefab$/i.test(f)||locked?.has(f)||fs.existsSync(path.join(root,f+'.meta'))))return
    for(const file of new Set([...sources,...targets])){
        if(!/\.cs$/i.test(file)||path.isAbsolute(file)||file.startsWith('../'))continue
        const id=guid(file)
        if(!id)continue
        scripts.set(id,file)
        if(targets.has(file))matches.add(id)
    }
    const marked=new Set([...targets].filter(f=>/\.prefab$/i.test(f)))
    if(!matches.size&&!marked.size)return
    function visit(dir){
        for(const entry of fs.readdirSync(path.join(root,dir),{withFileTypes:true})){
            if(entry.isSymbolicLink()||/^(?:\.git|\$Trash|Library|Temp|obj|bin|node_modules)$/i.test(entry.name))continue
            const file=path.posix.join(dir,entry.name)
            if(entry.isDirectory())visit(file)
            else if(/\.prefab$/i.test(file)){
                const id=guid(file)
                if(id)assets.set(id,file)
                const text=read(file)
                if(!marked.has(file)&&![...text.matchAll(/m_Script:\s*\{[^}]*?\bguid:\s*([a-f\d]{32})/gi)].some(m=>matches.has(m[1].toLowerCase())))continue
                marked.add(file)
            }
        }
    }
    visit(folder)
    const docs=new Map()
    function load(file){
        if(!file||docs.has(file))return
        const doc=parse(read(file))
        docs.set(file,doc)
        for(const item of doc.instances)load(assets.get(item.guid))
    }
    for(const file of marked){
        if(!fs.existsSync(path.join(root,file)))continue
        load(file)
        for(const component of docs.get(file).scripts){
            if(!matches.has(component.guid)&&!targets.has(file))continue
            for(const field of component.fields)load(assets.get(field.guid))
        }
    }
    if(!docs.size)return
    const files=new Set()
    for(const doc of docs.values())
        for(const component of doc.scripts)
            if(scripts.has(component.guid))files.add(scripts.get(component.guid))
    return {docs,assets,scripts,marked,targets,files:[...files]}
}

function components(index,file,stack){
    if(!index.docs.has(file)||stack.includes(file))return []
    const doc=index.docs.get(file)
    const local=doc.scripts.filter(s=>s.go&&s.go!=='0').map(s=>({...s,file,source:index.scripts.get(s.guid),parent:doc.parents[s.go]}))
    for(const instance of doc.instances){
        const nested=components(index,index.assets.get(instance.guid),[...stack,file])
        const remap=id=>{
            const added=instance.added.find(a=>a.target===id)
            const sibling=added&&local.find(s=>s.id===added.id)
            return sibling?.go||String((BigInt(instance.id)^BigInt(id))&0x7fffffffffffffffn)
        }
        for(const added of instance.added){
            const sibling=local.find(s=>s.id===added.id)
            if(sibling&&!sibling.parent)sibling.parent=doc.transforms[instance.parent]
        }
        for(const script of nested){
            if(instance.removed.includes(script.id))continue
            const go=remap(script.go)
            const parent=script.parent?remap(script.parent):doc.transforms[instance.parent]
            const changes=instance.overrides.filter(o=>o.target===script.id)
            const fields=script.fields.map(f=>changes.find(o=>o.name===f.name)||f)
            local.push({...script,id:String((BigInt(instance.id)^BigInt(script.id))&0x7fffffffffffffffn),go,parent,fields,instance:instance.line})
        }
    }
    return local
}
function inspect(index,facts){
    if(!index)return
    const byFile=new Map(facts.map(f=>[f.File,f]))
    const groups=new Map()
    function group(file){
        if(!groups.has(file)){
            const scripts=components(index,file,[])
            for(const s of scripts)s.fact=byFile.get(s.source)
            groups.set(file,scripts)
        }
        return groups.get(file)
    }
    function attach(s){
        return {file:s.source,prefab:s.file,line:s.line,object:s.go,script:s.guid}
    }
    const bindings=[],routes=[],checks=[]
    const push=(list,value)=>{
        const id=JSON.stringify(value)
        if(!list.some(item=>JSON.stringify(item)===id))list.push(value)
    }
    function fields(script,all){
        const doc=index.docs.get(script.file)
        const stored=script.fields.filter(f=>f.ref&&f.ref!=='0')
        const declared=script.fact?.Fields||[]
        const known=(d,f)=>d.Name===f.name||d.Former.includes(f.name)
        const references=[]
        for(const field of stored){
            const target=field.guid?index.assets.get(field.guid):undefined
            const local=!field.guid&&doc.transforms[field.ref]
            const component=(target?group(target):field.guid?[]:all).find(s=>s.id===field.ref)
            const type=local?(doc.rects.includes(field.ref)?'UnityEngine.RectTransform':'UnityEngine.Transform'):component?.fact?.Type
            references.push({name:field.name,line:field.line,id:field.ref,target,type})
            if(!type||declared.some(d=>known(d,field)))continue
            const replacements=declared.filter(d=>d.Changed&&d.Type===type&&!script.fields.some(f=>known(d,f)))
            if(replacements.length!==1)continue
            const dest=replacements[0]
            push(checks,{kind:'field',File:script.source,Line:dest.Line,prefab:script.file,prefabLine:field.line,script:script.guid,
                saved:field.name,id:field.ref,declared:dest.Name,type})
        }
        const events=[...doc.scripts,...doc.nativeEvents||[]].flatMap(s=>s.events.filter(e=>e.target===script.id))
        push(bindings,{...attach(script),references,events})
    }
    function walk(all,script,method,steps,seen){
        if(seen.has(method)||seen.size>=6)return []
        const result=[]
        for(const call of method.Calls){
            if(!['self','parent'].includes(call.Scope))continue
            let go=script.go
            const visited=new Set()
            while(go&&!visited.has(go)){
                visited.add(go)
                const receivers=all.filter(c=>c.go===go&&c.fact?.Type===call.Type)
                if(receivers.length===1){
                    const owner=receivers[0]
                    const chain=[...steps,{file:script.source,line:call.Line,call:call.Code,inferred:call.Inferred}]
                    result.push({owner,call,chain})
                    const next=owner.fact.Methods.filter(m=>m.Name===call.Name)
                    if(next.length===1)result.push(...walk(all,owner,next[0],chain,new Set([...seen,method])))
                    break
                }
                if(call.Scope==='self'||receivers.length)break
                go=all.find(c=>c.go===go&&c.parent)?.parent
            }
        }
        return result
    }
    function callbacks(file,all,owner,ref){
        const row=group(file)
        if(ref&&!row.some(s=>s.id===ref.ref))return
        const scope=ref?[...row.map(s=>({...s,parent:s.parent||owner.go})),...all]:row
        for(const sender of row){
            const methods=sender.fact?.Methods
            if(!methods)continue
            for(const invoke of methods.flatMap(m=>m.Calls)){
                const collector=methods.find(m=>m.Collects.includes(invoke.Type))
                if(!collector)continue
                const handlers=[]
                for(const script of row.filter(s=>s.go===sender.go)){
                    for(const method of script.fact?.Methods||[]){
                        if(method.Contract!==invoke.Type||method.Name!==invoke.Name)continue
                        const calls=walk(scope,script,method,[],new Set())
                        handlers.push({script,method,calls})
                    }
                }
                if(!handlers.length)continue
                if(!ref&&!row.some(s=>s.go===sender.go&&index.targets.has(s.source)))continue
                const trigger={file,go:sender.go,dispatcher:sender.source,collect:collector.Line,invoke:invoke.Line,callback:invoke.Name}
                const route={...trigger,via:ref?.name,owner:owner?.source,handlers:handlers.map(h=>({
                    file:h.script.source,line:h.method.Line,channels:h.method.Events,
                    calls:h.calls.filter(c=>!c.call.Type.startsWith('UnityEngine.')).map(c=>c.chain.at(-1)).slice(0,8)
                }))}
                push(routes,route)
                if(!owner?.fact)continue
                for(const producer of handlers){
                    for(const event of producer.method.Events){
                        const subscriber=owner.fact.Methods.find(m=>m.Listens.some(s=>s.Name===event.Name&&s.Type===event.Type))
                        if(!subscriber)continue
                        for(const update of owner.fact.Methods.filter(m=>m.Name==='OnUpdate')){
                            for(const refresh of update.Calls.filter(c=>c.Changed&&c.Scope==='self')){
                                for(const h of handlers.filter(h=>h!==producer)){
                                    const path=h.calls.find(c=>c.owner.go===owner.go&&c.call.Type===refresh.Type&&c.call.Name===refresh.Name)
                                    if(!path)continue
                                    push(checks,{kind:'repeat',File:owner.source,Line:refresh.Line,prefab:owner.file,prefabLine:ref.line,entry:ref.name,
                                        trigger,first:path.chain,source:producer.script.source,event,subscription:subscriber.Line,
                                        refresh:refresh.Code,receiver:path.owner.source,method:refresh.Name})
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    for(const file of index.marked){
        const all=group(file)
        for(const s of all){
            if(!index.targets.has(s.source)||s.file!==file)continue
            fields(s,all)
            for(const ref of s.fields){
                const target=index.assets.get(ref.guid)
                if(target)callbacks(target,all,s,ref)
            }
        }
        callbacks(file,all)
    }
    if(bindings.length||routes.length||checks.length)return {bindings,routes,checks}
}
function checks(trace){
    const result={}
    for(const [i,item] of ((trace?.evidence||trace)?.prefabs?.checks||[]).entries())
        result['contract#prefab#'+i]=item
    return result
}

function comment(item){
    const source=item.prefab+':'+item.prefabLine
    const at=' — '+item.File+':'+item.Line+'\n  '
    if(item.kind==='field')
        return '- [P2] 프리팹에 저장된 참조를 유지하세요'+at+source+'에 '+item.saved+'로 저장한 '+item.type+' 참조('+item.id+')는 '+item.declared+'에 연결되지 않는다. 기존 필드명을 유지하거나 직렬화 이름을 이전한다.'
    const route=item.first.map(c=>c.call).join(' → ')
    return '- [P2] 같은 입력의 중복 호출을 제거하세요'+at+source+'에서 연결한 '+item.trigger.file+'의 '+item.trigger.callback+' 경로에서 '+route+'이 이미 실행된다. '+item.event.Name+' 후 '+item.refresh+'이 같은 컴포넌트를 다시 호출한다. 별도 동기화가 필요하면 값이 달라졌을 때만 갱신한다.'
}

function enforce(data,resolutions,findings,deferred,cited){
    for(const [key,item] of Object.entries(checks(data.trace))){
        const answer=resolutions[key]||{}
        const proof=answer.proof
        const reason=typeof answer.reason==='string'&&answer.reason.trim()
        const justified=answer.result==='false_positive'&&reason&&cited(data,proof)
        if(justified)continue
        if(answer.result==='unresolved'||(answer.result!=='finding'&&item.first?.some(edge=>edge.inferred))){
            resolutions[key]={result:'unresolved',reason:reason||'프리팹의 호출 경로 확인 필요'}
            deferred.add(key+' '+resolutions[key].reason)
            continue
        }
        const marker='['+key+']'
        const index=findings.findIndex(f=>f.includes(marker))
        if(index>=0)findings[index]=findings[index].replace(marker,'').replace(/^(- \[P[0-3]\]) +/,'$1 ').trimEnd()
        else findings.push(comment(item))
        resolutions[key]={result:'finding',reason:answer.result==='finding'&&reason||comment(item)}
    }
}

const instructions='Trace prefab bindings and routes alongside C# calls. Inferred edges without Unity references are candidates. Check source types, active branches and the actual instantiated parent before confirming any repeat. Validate each contract#prefab# key against its exact component, field, dispatcher and receiver. A changed serialized field with an unmigrated nonzero reference, or a second call on the same input after a listener refresh, requires a finding. Check intervening conditions and separate paths. Cite proof:{file,line} for a demonstrated exception with result false_positive. For insufficient evidence use unresolved and a blocker. Put [contract#prefab#N] with the actual index in its native finding. No prefab evidence means unknown wiring, never proof of absence.'

module.exports={scan,inspect,checks,enforce,instructions}
