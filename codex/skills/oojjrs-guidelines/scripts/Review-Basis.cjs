'use strict'

const fs=require('node:fs')
const path=require('node:path')
const {gunzipSync}=require('node:zlib')
const {DatabaseSync}=require('node:sqlite')
const {nameTokens}=require('./Review-Design.cjs')

const text=value=>typeof value==='string'&&value.trim().length>0
const uuid='[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}'
const link=new RegExp('^codex://threads/'+uuid+'#'+uuid+'$','i')

function present(refs,type){
    return refs.some(r=>r.code.match(/[\p{L}_][\p{L}\p{N}_]*/gu)?.includes(type))
}

function files(home,root,project,targets){
    const scope=require(path.join(home,'scope.cjs'))
    if(scope.project(root))return []
    return targets.filter(f=>/\.(?:cs|prefab)$/i.test(f)&&scope.included(project.repo,f)&&!/(^|\/)(Plugins|Generated|Library|Samples?|Tests?)\/|[.](?:g|designer|generated)[.]cs$/i.test(f))
}

function catalog(home){
    const index=require(path.join(home,'example-index.cjs'))
    const bytes=fs.readFileSync(index.pack)
    const bodies=require(path.join(home,'implementations.cjs')).readBodies(bytes)
    const db=new DatabaseSync(path.join(home,'decisions.sqlite'),{readOnly:true})
    let filter
    try{filter=require(path.join(home,'similar.cjs')).evidence(db)}finally{db.close()}
    const {secondary}=require(path.join(home,'provenance.cjs'))
    const rows=JSON.parse(gunzipSync(bytes,{maxOutputLength:96*1024*1024})).rows
    return rows.filter(r=>r.weight>=0.5&&bodies[r.blob]&&!secondary(r.repo)&&index.eligible(r.repo,r.path)&&
        !filter.blocked.has(r.blob)&&!filter.limited.has(r.blob)&&!filter.avoid.has(r.repo+'/'+r.path)&&!filter.avoid.has(r.repo+'/'+path.posix.parse(r.path).name))
        .map(({blob,repo,revision,path})=>({blob,repo,revision,path,code:bodies[blob]}))
}

function search(rows,query){
    if(!text(query))throw Error('구조를 확인할 파일명이나 코드 일부를 입력하세요.')
    const key=query.trim().toLowerCase()
    const matches=rows.filter(r=>r.path.toLowerCase().includes(key)||r.code.toLowerCase().includes(key))
    const rank=r=>path.posix.basename(r.path).toLowerCase()===key?0:r.path.toLowerCase().includes(key)?1:2
    matches.sort((a,b)=>rank(a)-rank(b))
    return {count:matches.length,examples:matches.slice(0,8).map(r=>{
        const lines=r.code.split(/\r?\n/)
        const start=Math.max(0,lines.findIndex(line=>line.toLowerCase().includes(key))-6)
        return {...r,start:start+1,code:lines.slice(start,start+60).join('\n').slice(0,4000)}
    }),next:matches.length?'실제 본문과 책임·호출·수명이 일치하는지 확인한다. 다른 역할의 용례로 대신하지 않는다. 입력에서 실제 처리 결과까지 같은 역할이라면 프로젝트가 달라도 기존 역할 키워드를 쓴다.':'다른 명칭과 호출부로도 찾지 못하면 구현을 멈추고 근거와 대안을 oojjrs에게 한 건씩 묻는다.'}
}

function pending(job){
    return (job.targets||[]).filter(file=>!job.basis?.[file])
}

function guidance(job,id){
    const missing=pending(job)
    if(!missing.length)return {}
    const keywordFiles=missing.filter(file=>job.keywordFiles?.includes(file))
    return {missing,keywordFiles,roles:keywordFiles.length?'해당 파일마다 roles:[{name,keyword,entry,effect,trigger,outcome,operation}]를 추가한다. name은 확장자를 뺀 파일명(신규 파일 필수) 또는 변경할 멤버명, keyword는 기존 역할의 핵심 단어다. entry와 effect는 각각 기존 진입점과 그 안의 요청·반환·상태 변경을 인용한 refs 배열의 0부터 시작하는 번호다. 한 줄 선언·저장은 같은 번호도 된다. operation은 계획한 핵심 동작 한 줄(예로 Hub.Net.Phase.TryStart();), 선언이라면 해당 선언이다. trigger와 outcome에 새 역할의 입력 주체·시점과 상태 소유자·처리 결과를 적고 실제 코드와 대조한다. 위임과 프리팹 연결도 확인한다. 다른 역할의 공통 접미사나 단순히 함께 쓰인 단어로 대신하지 않는다.':undefined,ask:Object.values(job.questions||{})[0],instruction:'작성 금지. 규칙 17·-10·35에 따라 필요한 역할별로 oojjrs가 직접 만든 동작 경로와 실제 구조를 먼저 찾는다. 같은 작업의 코드, 새 API의 편의성, 동작 결과, 유사한 이름만으로 정당화하지 않는다. 저장 주체·자료구조·제거 및 초기화 시점도 각각 확인한다. 근거가 없는 새 방식은 처음 한 건부터 oojjrs에게 대안과 차이를 제시하고 답을 기다린다.',
        find:'Review-Code.ps1 find '+id+' "파일명 또는 코드 일부"',
        confirm:'작성 전 JSON 배열을 Review-Code.ps1 basis '+id+' 에 파이프로 전달한다. 파일마다 {file,pattern,refs:[{blob,line}]}로 역할과 적용할 방식을 명시하고 find의 실제 구현 줄을 연결한다. 같은 역할은 기존 클래스와 호출부의 용어를 유지한다. 새로 선택하는 자료구조의 타입명은 storage에 기재한다(Keeper 필수). 근거가 없으면 refs:[]를 제출하고 ask 항목을 oojjrs에게 먼저 묻는다. 그 방식에 대한 명시적인 허용 답변이 있을 때만 같은 file·pattern·storage에 refs 대신 approval:{source:"codex://threads/…#…",quote:"답변 원문"}를 사용한다. status가 editing일 때만 작성한다.'}
}

function operationKind(statement){
    const line=statement.trim()
    if(/^return\s+[^();]+;?$/.test(line))return 'value'
    if(/^(?:await\s+)?[\p{L}_][\p{L}\p{N}_.?]*\s*(?:\(|=(?![=>]))/u.test(line))return 'action'
}

function rolePlan(rows,file,refs,roles,fresh){
    if(!Array.isArray(roles)||!roles.length)throw Error(file+'의 역할을 실제 진입점과 처리 결과에 연결하세요. 같은 역할을 찾지 못했다면 refs:[]로 질문을 등록하세요.')
    if(fresh&&!roles.some(role=>role?.name===path.posix.parse(file).name))throw Error(file+'의 실제 파일명에 대응하는 역할을 먼저 확인하세요.')
    return roles.map(({name,keyword,entry,effect,trigger,outcome,operation})=>{
        if(![name,keyword,trigger,outcome,operation].every(text)||![entry,effect].every(i=>Number.isSafeInteger(i)&&refs[i]))
            throw Error(file+'의 roles에 name, keyword, entry, effect, trigger, outcome, operation이 필요합니다.')
        const from=refs[entry],to=refs[effect]
        const source=rows.find(r=>r.blob===from.blob)
        const lines=source.code.split(/\r?\n/)
        const declaration=lines[from.line-1]
        const owner=path.posix.parse(from.path).name
        const member=declaration.match(/^\s*[\w.<>,?[\] ]+\s+(?:\w+\.)*([\p{L}_][\p{L}\p{N}_]*)\s*(?:<[^>]*>)?\s*(?:\(|=>|\{)/u)?.[1]
        if(from.blob!==to.blob||to.line<from.line||!inBody(lines,from.line,to.line))
            throw Error(owner+'에서 해당 진입점 안의 실제 요청·반환·상태 변경 줄을 연결하세요. 위임 이후의 동작은 추가 refs로 대조하세요.')
        const actual=lines[to.line-1]
        const planned=operationKind(operation)
        const prior=operationKind(actual)
        if(planned&&prior&&planned!==prior)throw Error(owner+'의 결과 반환과 동작 요청·상태 변경을 구분해서 근거를 찾으세요.')
        if(!nameTokens(owner).includes(keyword)&&!(member&&nameTokens(member).includes(keyword)))
            throw Error(keyword+'는 '+owner+'의 역할 이름에서 확인되지 않습니다. 호출 대상의 이름만으로 판단하지 마세요.')
        if(!nameTokens(name).includes(keyword))
            throw Error(file+' — '+owner+' 기준으로 같은 역할에는 기존 키워드 '+keyword+'를 사용하세요. 역할이 다르면 실제 동작이 일치하는 다른 구현을 찾으세요.')
        return {name,keyword,entry,effect,trigger,outcome,operation}
    })
}

function inBody(lines,first,last){
    if(first===last)return /=>|[;=]/.test(lines[first-1])
    let depth=0
    for(let i=first-1;i<last-1;++i){
        for(const ch of lines[i]){
            if(ch==='{')depth++
            if(ch==='}'&&--depth<=0)return false
            if(ch===';'&&!depth)return false
        }
    }
    return depth>0
}

function resolve(rows,targets,items,waiting,keywordFiles,newFiles){
    if(!Array.isArray(items)||!items.length)throw Error('구조 근거가 없습니다. 구현 전에 oojjrs에게 물어보세요.')
    const accepted={},questions={...waiting}
    const seen=new Set()
    for(const {file,pattern,storage,refs,approval,roles} of items){
        if(!targets.includes(file)||!text(pattern)||seen.has(file))throw Error('대상 파일과 적용할 구조를 한 건씩 지정하세요.')
        seen.add(file)
        if((storage!==undefined||/Keeper(?:\..*)?\.cs$/i.test(file))&&(!text(storage)||!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(storage)))
            throw Error(file+'의 보관 방식을 구현에서 찾을 수 있는 타입 이름으로 지정하세요.')
        const entry={file,pattern,storage}
        if(approval){
            const asked=waiting?.[file]
            if(!asked||asked.pattern!==pattern||asked.storage!==storage||refs!==undefined||!link.test(approval.source)||!text(approval.quote))
                throw Error('해당 구조를 사전에 질의하고 oojjrs의 실제 답변 원문과 출처를 연결하세요.')
            accepted[file]={...entry,approval:{source:approval.source,quote:approval.quote}}
            delete questions[file]
            continue
        }
        if(!Array.isArray(refs))throw Error('근거가 없으면 refs:[]를 제출하고 oojjrs에게 물어보세요.')
        const excerpts=refs.map(({blob,line})=>{
            const row=rows.find(r=>r.blob===blob)
            const lines=row?.code.split(/\r?\n/)
            if(!Number.isSafeInteger(line)||line<1||!text(lines?.[line-1])||!/[\p{L}_]/u.test(lines[line-1])||/^\s*(using|namespace)\s/.test(lines[line-1]))
                throw Error(file+'의 기존 구현 위치를 확인할 수 없습니다. 다른 근거를 찾거나 oojjrs에게 물어보세요.')
            const start=Math.max(1,line-5)
            return {repo:row.repo,revision:row.revision,path:row.path,blob,line,start,code:lines.slice(start-1,line+5).join('\n')}
        })
        if(!excerpts.length||storage&&!present(excerpts,storage)){
            questions[file]={...entry,reason:'해당 구조의 근거가 없습니다. 대안과 차이를 제시하고 답변 전에 구현하지 마세요.'}
            continue
        }
        const plan=keywordFiles?.includes(file)||roles!==undefined?rolePlan(rows,file,excerpts,roles,newFiles?.includes(file)):undefined
        accepted[file]={...entry,refs:excerpts,roles:plan}
        delete questions[file]
    }
    return {accepted,questions}
}

function checks(entries){
    return Object.fromEntries(Object.values(entries||{}).map((entry,i)=>['contract#precedent#'+i,entry]))
}

module.exports={files,catalog,search,pending,guidance,resolve,checks,present}
