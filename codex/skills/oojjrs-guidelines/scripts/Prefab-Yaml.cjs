'use strict'

const internal=new Set([
    'm_ObjectHideFlags','m_CorrespondingSourceObject','m_PrefabInstance','m_PrefabAsset',
    'm_PrefabParentObject','m_PrefabInternal','m_GameObject','m_Enabled','m_EditorHideFlags',
    'm_Script','m_Name','m_EditorClassIdentifier','serializedVersion'
])

function reference(value){
    const ref=value?.match(/^\{fileID:\s*(-?\d+)\s*[,}]/)?.[1]||null
    const guid=ref&&value.match(/,\s*guid:\s*([a-f\d]{32})\b/i)?.[1]?.toLowerCase()||null
    return {ref,guid}
}

function short(value){
    if(!value)return ''
    return value.length>120?value.slice(0,119)+'…':value
}

function* items(rows,index){
    const first=rows[index+1]
    if(!first?.list||first.indent<rows[index].indent)return
    let item
    for(let i=index+1;i<rows.length;i++){
        const row=rows[i]
        if(row.indent<first.indent||row.indent===first.indent&&!row.list)break
        if(row.indent===first.indent){
            if(item)yield item
            item=Object.create(null)
        }else if(row.list||row.indent!==first.indent+2)continue
        item[row.name]=row
    }
    if(item)yield item
}

function connections(rows){
    const events=[]
    for(const [i,row] of rows.entries()){
        if(row.name!=='m_Calls'||row.value)continue
        const calls=rows[i-1]
        if(calls?.name!=='m_PersistentCalls'||calls.indent+(calls.list?4:2)!==row.indent)continue
        for(const item of items(rows,i)){
            const method=item.m_MethodName?.value
            const target=reference(item.m_Target?.value).ref
            if(method&&method!=='""'&&method!=="''"&&target&&target!=='0'&&['1','2'].includes(item.m_CallState?.value))
                events.push({method,target,line:item.m_MethodName.line})
        }
    }
    return events
}

function instance(rows,source){
    const added=[],removed=[],overrides=[]
    let parent=null
    for(const [i,row] of rows.entries()){
        if(row.indent!==4||row.list)continue
        if(row.name==='m_TransformParent')parent=reference(row.value).ref
        if(row.name==='m_RemovedComponents'){
            for(const item of items(rows,i)){
                const id=reference(item['']?.value).ref
                if(id&&id!=='0')removed.push(id)
            }
        }
        if(row.name==='m_AddedComponents'){
            for(const item of items(rows,i)){
                const id=reference(item.addedObject?.value).ref
                const target=reference(item.targetCorrespondingSourceObject?.value).ref
                if(id&&id!=='0'&&target&&target!=='0')added.push({id,target})
            }
        }
        if(row.name==='m_Modifications'){
            for(const item of items(rows,i)){
                const target=reference(item.target?.value).ref
                const path=item.propertyPath
                if(target&&path?.value)
                    overrides.push({target,name:path.value,line:path.line,value:short(item.value?.value),...reference(item.objectReference?.value)})
            }
        }
    }
    return {guid:reference(source.value).guid,line:source.line,parent,added,removed,overrides}
}

function parse(text){
    const scripts=[],instances=[],parents={},transforms={},fathers={}
    const result={scripts,parents,instances,transforms,rects:[]}
    const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/)
    for(let i=0;i<lines.length;){
        const header=lines[i++].match(/^--- !u!(\d+) &(-?\d+)\b/)
        if(!header)continue
        const [,type,id]=header
        const rows=[],top=Object.create(null)
        while(i<lines.length&&!lines[i].startsWith('--- ')){
            const match=lines[i++].match(/^( +)(- )?(?:([^ :{}]+):(?: |$)|(?=\{fileID:))(.*)$/)
            if(!match)continue
            const indent=match[1].length,list=!!match[2],name=match[3]||'',line=i
            let value=match[4].trim()
            while(value.startsWith('{fileID:')&&value.length<128&&!value.includes('}')&&/^ +(?:guid|type):/.test(lines[i]))
                value+=' '+lines[i++].trim()
            const row={indent,list,name,value,line}
            rows.push(row)
            if(indent===2&&!list)top[name]=row
        }
        const go=reference(top.m_GameObject?.value).ref
        if(type==='4'||type==='224'){
            if(go&&go!=='0'){
                if(type==='224')result.rects.push(id)
                transforms[id]=go
                fathers[go]=reference(top.m_Father?.value).ref
            }
        }else if(type==='1001'){
            if(top.m_SourcePrefab)instances.push({id,...instance(rows,top.m_SourcePrefab)})
        }else{
            const events=connections(rows)
            const guid=type==='114'&&reference(top.m_Script?.value).guid
            if(guid){
                const fields=[]
                for(const {name,line,value} of Object.values(top)){
                    if(!internal.has(name))fields.push({name,line,value:short(value),...reference(value)})
                }
                scripts.push({id,go,guid,line:top.m_Script.line,fields,events})
            }else if(events.length){
                result.nativeEvents||=[]
                result.nativeEvents.push({id,go,events})
            }
        }
    }
    for(const [go,father] of Object.entries(fathers))
        if(transforms[father])parents[go]=transforms[father]
    return result
}

module.exports={parse}
