'use strict'
const prefabs=require('./Trace-Prefabs.cjs')
const precedent=require('./Review-Basis.cjs')

function checks(trace){
    const graph=trace?.evidence||trace
    const result=prefabs.checks(trace)
    for(const [i,fact] of (graph?.conversions||[]).entries())
        result['contract#parse#'+i]=fact
    for(const [i,fact] of (graph?.guards||[]).entries())
        result[(fact.Kind==='fallback'?'contract#fallback#':'contract#guard#')+i]=fact
    const groups=new Map()
    for(const fact of graph?.presentation||[]){
        const type=fact.Target.startsWith('Hub.Ui.Panel.')?'panel':'dialog'
        const id=JSON.stringify([fact.File,type])
        if(!groups.has(id))groups.set(id,{File:fact.File,type,calls:[]})
        groups.get(id).calls.push(fact)
    }
    for(const [i,group] of [...groups.values()].entries())result['contract#screen#'+i]=group
    return result
}

function cited(data,proof){
    if(!proof?.file||!Number.isInteger(proof.line)||proof.line<1)return false
    const {file,line}=proof
    if(data.lookups?.some(r=>!r.failed&&r.file===file&&r.startLine<=line&&line<=r.endLine))return true
    const source=data.sources?.find(s=>s.file===file&&!s.partial)?.source
    if(source)return !!source.split(/\r?\n/)[line-1]?.trim()
    const methods=Object.values(data.trace?.evidence?.methods||{})
    return methods.some(m=>m.File===file&&line>=m.Line&&(line===m.Line||m.Body?.split(/\r?\n/)[line-m.Line]?.trim()))
}

function located(data,proof){
    if(!proof?.file)return false
    if(cited(data,proof))return true
    const change=data.origins?.files?.find(f=>f.file===proof.file)
    return Number.isInteger(proof.line)&&proof.line>0&&change?.ranges.some(([first,last])=>first<=proof.line&&proof.line<=last)
}

function precedentResult(data,item,answer){
    if(!located(data,answer.proof)||answer.proof.file!==item.file)return 'unresolved'
    if(answer.basis==='novel'||answer.basis==='drift')return 'finding'
    if(answer.result!=='false_positive')return 'unresolved'
    if(item.approval)return answer.basis==='approved'&&answer.source===item.approval.source?'false_positive':'unresolved'
    if(answer.basis!=='matched'||!Array.isArray(answer.references))return 'unresolved'
    if(answer.references.length!==item.refs.length||!item.refs.every((r,i)=>answer.references.includes(i)))return 'unresolved'
    if(item.roles?.length){
        if(!Array.isArray(answer.roles)||answer.roles.length!==item.roles.length)return 'unresolved'
        for(const [i,role] of item.roles.entries()){
            const actual=answer.roles[i]
            if(!located(data,actual)||actual.file!==item.file||actual.keyword!==role.keyword||typeof actual.why!=='string'||!actual.why.trim())return 'unresolved'
        }
    }
    const operations=(data.trace?.evidence||data.trace)?.keeperOperations||[]
    const calls=operations.filter(op=>op.File===item.file).flatMap(op=>op.Calls)
    const storage=calls.filter(c=>c.Type&&/^(?:AddOrUpdate|TryGetValue|TryAdd|ContainsKey)$/.test(c.Name))
    if(storage.some(c=>!precedent.present(item.refs,c.Type)))return 'unresolved'
    if(storage.length){
        for(const part of ['remove','clear']){
            const proof=answer[part]
            if(!located(data,proof)||typeof proof.why!=='string'||!proof.why.trim())return 'unresolved'
            if(proof.file===item.file&&storage.some(c=>c.Line===proof.line))return 'unresolved'
        }
    }
    return 'false_positive'
}

function primitiveResult(data,answer){
    if(answer.basis==='substitute')return 'finding'
    if(answer.result!=='false_positive'||!located(data,answer.proof))return 'unresolved'
    if(answer.basis==='resolved')return answer.requiresEntity===true?'false_positive':'unresolved'
    if(answer.basis==='scalar'||answer.basis==='boundary')return answer.requiresEntity===false?'false_positive':'unresolved'
    return 'unresolved'
}

function keeperResult(data,item,answer,resolutions){
    if(answer.basis==='workflow')return 'finding'
    if(answer.result!=='false_positive'||!located(data,answer.proof))return 'unresolved'
    if(!['storage','notification','unrelated'].includes(answer.basis))return 'unresolved'
    for(const [key,decision] of Object.entries(resolutions)){
        if(!key.startsWith('contract#decision#')||!['computed','selected'].includes(decision?.basis))continue
        const proof=decision.proof
        if(proof&&item.Calls.some(call=>call.File===proof.file&&call.Start<=proof.line&&proof.line<=call.End))return 'unresolved'
    }
    return 'false_positive'
}

function secretResult(data,item,answer){
    if(answer.basis==='omitted'||answer.result==='finding')return 'finding'
    if(answer.result!=='false_positive')return 'unresolved'
    if(answer.basis==='unrelated')return located(data,answer.proof)?'false_positive':'unresolved'
    if(answer.basis!=='modeled')return 'unresolved'
    for(const [part,sites] of [['entity',item.Entities],['keeper',item.Keepers],['access',item.Access]]){
        const proof=answer[part]
        if(!located(data,proof))return 'unresolved'
        if(!sites.some(s=>s.File===proof.file&&s.Line===proof.line))return 'unresolved'
    }
    return located(data,answer.owner)?'false_positive':'unresolved'
}

function decisionResult(data,answer){
    if(answer.result==='finding'||['storage','omitted'].includes(answer.basis))return 'finding'
    if(answer.result!=='false_positive')return 'unresolved'
    if(answer.basis==='unrelated'){
        const quote=answer.requirement
        return typeof quote==='string'&&quote.trim()&&data.requirements?.includes(quote)?'false_positive':'unresolved'
    }
    if(!['computed','selected','lookup'].includes(answer.basis)||!located(data,answer.proof))return 'unresolved'
    const {file,line}=answer.proof
    const writes=(data.trace?.evidence||data.trace)?.writes||[]
    if(writes.some(w=>w.File===file&&w.Line===line))return 'unresolved'
    if(typeof answer.inputs!=='string'||!answer.inputs.trim())return 'unresolved'
    return 'false_positive'
}

function requiredState(data,key,answer,resolutions){
    const origin=key.startsWith('contract#requiredOrigin#')
    const other=resolutions[origin?key.replace('requiredOrigin','requiredKeeper'):key.replace('requiredKeeper','requiredOrigin')]
    const subjects=Object.entries(answer.subjects||{})
    if(!subjects.length)return 'unresolved'
    const models=(data.trace?.evidence||data.trace)?.secretModels||[]
    let finding=false
    for(const [name,part] of subjects){
        if(!name.trim()||typeof part?.requirement!=='string'||!part.requirement.trim()||!data.requirements?.includes(part.requirement)||typeof part.why!=='string'||!part.why.trim()||!located(data,part))return 'unresolved'
        if(part.basis==='omitted'){
            finding=true
            continue
        }
        const peer=other?.subjects?.[name]
        if(!peer||peer.requirement!==part.requirement)return 'unresolved'
        if(['shared','transient','unrelated'].includes(part.basis)){
            if(part.basis!==peer.basis)return 'unresolved'
            continue
        }
        if(part.basis!=='modeled'||!['modeled','omitted'].includes(peer.basis)||!located(data,part.link))return 'unresolved'
        const model=models.find(m=>m.Entity===name)
        if(model){
            const sites=origin?[model]:model.Keepers
            if(!sites.some(s=>s.File===part.file&&s.Line===part.line))return 'unresolved'
            if(!origin&&!model.Access.some(s=>s.File===part.link.file&&s.Line===part.link.line))return 'unresolved'
        }else if(!cited(data,part)||!cited(data,part.link))return 'unresolved'
    }
    if(finding)return 'finding'
    return answer.result==='false_positive'?'false_positive':'unresolved'
}

function requirementResult(data,item,answer){
    const subjects=Object.entries(answer.subjects||{})
    if(!subjects.length)return !item.roles?.length&&answer.basis==='scope'&&answer.result==='false_positive'?'false_positive':'unresolved'
    let finding=answer.result==='finding'
    for(const role of item.roles||[]){
        const entry=answer.roles?.[role]
        if(!located(data,entry)||typeof entry.why!=='string'||!entry.why.trim())return 'unresolved'
        if(entry.basis==='omitted')finding=true
        else if(!['connected','unrelated'].includes(entry.basis))return 'unresolved'
    }
    for(const [quote,subject] of subjects){
        if(!quote.trim()||!item.clause.includes(quote)||typeof subject?.why!=='string'||!subject.why.trim())return 'unresolved'
        if(!located(data,subject))return 'unresolved'
        if(subject.basis==='omitted')finding=true
        else if(!['connected','value'].includes(subject.basis))return 'unresolved'
    }
    if(finding)return 'finding'
    return answer.result==='false_positive'?'false_positive':'unresolved'
}

function nameResult(data,item,answer){
    let finding=answer.result==='finding'
    for(const token of item.tokens){
        const layer=answer.layers?.[token]
        if(typeof layer?.why!=='string'||!layer.why.trim())return 'unresolved'
        if(['extra','omitted'].includes(layer.basis)){
            finding=true
            continue
        }
        if(!['structure','role','relation','fixed'].includes(layer.basis))return 'unresolved'
        if(!located(data,{file:layer.file||item.File,line:layer.line}))return 'unresolved'
    }
    if(finding)return 'finding'
    return answer.result==='false_positive'?'false_positive':'unresolved'
}

function fallbackResult(data,item,answer){
    if(answer.result==='finding'||['unsupported','conflict'].includes(answer.basis))return 'finding'
    if(answer.result!=='false_positive')return 'unresolved'
    if(answer.basis==='requirement'){
        const quote=answer.requirement
        return typeof quote==='string'&&quote.trim()&&data.requirements?.includes(quote)?'false_positive':'unresolved'
    }
    if(!cited(data,answer.proof))return 'unresolved'
    if(answer.basis==='distinct')return 'false_positive'
    if(answer.basis!=='existing')return 'unresolved'
    const {file,line}=answer.proof
    if(file===item.File&&(line===item.Line||line===item.Declaration))return 'unresolved'
    const change=data.origins?.files?.find(f=>f.file===file)
    if(change&&(change.kind!=='modified'||change.ranges.some(([first,last])=>first<=line&&line<=last)))return 'unresolved'
    return 'false_positive'
}

function guardResult(data,item,answer){
    if(['internal','redundant','unsupported'].includes(answer.need))return 'finding'
    if(answer.result==='finding')return 'finding'
    if(answer.result!=='false_positive')return 'unresolved'
    if(answer.need==='flow'&&['exit','throw'].includes(item.Kind))return 'false_positive'
    if(answer.need==='contract'&&typeof answer.requirement==='string'&&answer.requirement.trim()&&data.requirements?.includes(answer.requirement))
        return 'false_positive'
    if(!['external','invalidated','contract'].includes(answer.need)||!cited(data,answer.proof))return 'unresolved'
    const {file,line}=answer.proof
    if(file===item.File&&(line===item.Line||line===item.Declaration))return 'unresolved'
    return 'false_positive'
}

function classify(data,key,item,answer,resolutions){
    if(typeof answer.reason!=='string'||!answer.reason.trim())return 'unresolved'
    if(/^contract#required(Origin|Keeper)#/.test(key))return requiredState(data,key,answer,resolutions)
    if(key.startsWith('contract#precedent#'))return precedentResult(data,item,answer)
    if(key.startsWith('contract#primitive#'))return primitiveResult(data,answer)
    if(key.startsWith('contract#keeper#'))return keeperResult(data,item,answer,resolutions)
    if(key.startsWith('contract#secret#'))return secretResult(data,item,answer)
    if(key.startsWith('contract#decision#'))return decisionResult(data,answer)
    if(key.startsWith('contract#requirement#'))return requirementResult(data,item,answer)
    if(key.startsWith('contract#names#'))return nameResult(data,item,answer)
    if(key.startsWith('contract#fallback#'))return fallbackResult(data,item,answer)
    if(key.startsWith('contract#guard#'))return guardResult(data,item,answer)
    if(answer.result==='pre_existing'&&cited(data,answer.proof)){
        const change=data.origins?.files?.find(f=>f.file===item.File)
        const basis=data.origins?.files?.find(f=>f.file===answer.proof.file)
        if(change?.kind==='modified'&&!basis?.ranges.some(([first,last])=>first<=answer.proof.line&&answer.proof.line<=last))
            return 'pre_existing'
    }
    if(key.startsWith('contract#screen#')){
        if(item.type==='panel'&&answer.activation==='initial')
            return cited(data,answer.proof)?'false_positive':'unresolved'
        return 'finding'
    }
    if(!['guaranteed','unguarded','unknown'].includes(answer.input)||!['handled','intentional','escapes','unknown'].includes(answer.failure))
        return 'unresolved'
    if(answer.input==='unguarded'&&answer.failure==='escapes')return 'finding'
    if(answer.input==='guaranteed'||['handled','intentional'].includes(answer.failure))
        return cited(data,answer.proof)?'false_positive':'unresolved'
    return 'unresolved'
}

function comment(key,item,reason,answer){
    if(key.startsWith('contract#precedent#'))
        return '- [P2] oojjrs의 구현 근거와 다른 구조를 확인하세요 — '+item.file+':'+answer.proof.line+'\n  '+reason
    if(/^contract#required(Origin|Keeper)#/.test(key)){
        const [name,site]=Object.entries(answer.subjects).find(([,s])=>s.basis==='omitted')
        const links=item.links.map(s=>s.replace('X',name)).join(' · ')
        return '- [P2] '+links+' 구조를 확인하세요 — '+site.file+':'+site.line+'\n  '+site.why+' '+reason
    }
    if(key.startsWith('contract#primitive#'))
        return '- [P2] '+item.Owner+'.'+item.Name+'에 필요한 엔터티를 연결하세요 — '+item.File+':'+item.Line+'\n  '+reason
    if(key.startsWith('contract#keeper#'))
        return '- [P2] '+item.Owner+'.'+item.Name+'에서 업무 진행을 분리하세요 — '+item.File+':'+item.Line+'\n  '+reason
    if(key.startsWith('contract#secret#'))
        return '- [P2] '+item.Entity+'의 비공개 원본과 소유·보관 구조를 확인하세요 — '+item.File+':'+item.Line+'\n  '+reason
    if(key.startsWith('contract#decision#')){
        const site=answer.proof?.file&&answer.proof?.line?' — '+answer.proof.file+':'+answer.proof.line:''
        return '- [P2] 값 결정 경로가 빠졌습니다'+site+'\n  '+item.clause+' — '+reason
    }
    if(key.startsWith('contract#requirement#')){
        const subjects=Object.entries({...answer.subjects,...answer.roles})
        const [quote,proof]=subjects.find(([,s])=>s.basis==='omitted')||subjects[0]
        return '- [P2] 요구한 기능의 구현을 확인하세요 — '+proof.file+':'+proof.line+'\n  '+quote+' — '+proof.why+' '+reason
    }
    if(key.startsWith('contract#names#')&&Object.values(answer.layers).some(l=>l.basis==='omitted'))
        return '- [P2] 이름을 줄이기 전에 필요한 대상과 연결을 구현하세요 — '+item.File+':'+item.Line+'\n  '+reason
    if(key.startsWith('contract#names#'))
        return '- [P3] 이름의 각 계층을 실제 구조와 맞추세요 — '+item.File+':'+item.Line+'\n  '+reason
    if(key.startsWith('contract#fallback#'))
        return '- [P3] 값이 없을 때 기본값을 반환해도 되는지 확인하세요 — '+item.File+':'+item.Line+'\n  '+reason
    if(key.startsWith('contract#guard#'))
        return '- [P3] 방어 검사의 필요성을 확인하세요 — '+item.File+':'+item.Line+'\n  '+reason
    if(key.startsWith('contract#parse#')){
        const via=item.Serialization?' '+item.Serialization.replace(/:\d+$/,'')+'에서 다시 문자열로 만든다.':''
        return '- [P2] 입력 형식 보장 없이 예외가 나는 변환을 처리하세요 — '+item.File+':'+item.Line+
            '\n  '+item.Method+' 호출에서 입력값 '+item.Input+'의 형식이 잘못되면 예외가 호출 밖으로 전파된다.'+via+
            ' 문자열을 유지할 수 있다면 변환을 없애고, 변환이 필요하다면 입력 경계에서 유효성이나 실패 처리를 보장한다.'
    }
    const panel=item.type==='panel'
    const action=panel?'패널 전환을':'안내창 표시를'
    const lines=[...new Set(item.calls.map(c=>c.Line))].join(', ')
    const targets=[...new Set(item.calls.map(c=>c.Target))].join(', ')
    return '- [P2] '+action+' 화면 구독자에게 맡기세요 — '+item.File+':'+lines+
        '\n  Net이 '+targets+' 호출로 하위 화면을 직접 제어한다. 처리 결과를 발행하고 화면에서 구독해 '+action+' 결정한다.'
}

function enforce(data,resolutions,findings,deferred){
    prefabs.enforce(data,resolutions,findings,deferred,cited)
    for(const [key,item] of Object.entries(data.required)){
        if(!/^contract#(parse|screen|guard|fallback|names|requirement|secret|decision|primitive|keeper|requiredOrigin|requiredKeeper|precedent)#/.test(key))continue
        const answer=resolutions[key]||{}
        const result=classify(data,key,item,answer,resolutions)
        const reason=typeof answer.reason==='string'&&answer.reason.trim()||'근거 누락'
        resolutions[key]={...answer,result,reason}
        if(result==='unresolved'){
            if(key.startsWith('contract#precedent#'))deferred.add(key+' '+item.file+' 기존 구조·수명 근거가 부족합니다. oojjrs에게 확인하세요.')
            else if(/^contract#required(Origin|Keeper)#/.test(key))deferred.add(key+' 요구사항에 따른 '+item.links.join(' · ')+' 필요 여부와 구현 위치 확인 필요')
            else if(key.startsWith('contract#primitive#'))deferred.add(key+' '+item.Owner+'.'+item.Name+' 실체가 필요한 대상인지 값 자체인지 확인 필요')
            else if(key.startsWith('contract#keeper#'))deferred.add(key+' '+item.Owner+'.'+item.Name+' 업무 진행과 보관의 책임 확인 필요')
            else if(key.startsWith('contract#secret#'))deferred.add(key+' '+item.Name+'의 소유 엔터티·보관·접근 경로 확인 필요')
            else if(key.startsWith('contract#decision#'))deferred.add(key+' 결과 저장과 별개로 어떤 입력에서 값을 정하는지 확인 필요 — '+item.clause)
            else if(key.startsWith('contract#requirement#'))deferred.add(key+' 요구한 대상·동작과 실제 구현의 연결 확인 필요 — '+item.clause)
            else if(key.startsWith('contract#names#'))deferred.add(key+' '+item.File+' '+item.Owner+' 이름의 토큰별 근거 확인 필요')
            else if(key.startsWith('contract#fallback#'))deferred.add(key+' '+item.File+':'+item.Line+' 부재와 기본값을 구분할 필요가 없는 근거 또는 구별 방법 확인 필요')
            else deferred.add(key+' '+item.File+' 입력 보장·예외 처리 또는 적용 제외 근거 확인 필요')
            continue
        }
        if(result!=='finding')continue
        const mark='['+key+']'
        const i=findings.findIndex(f=>f.includes(mark))
        if(i<0)findings.push(comment(key,item,reason,answer))
        else findings[i]=findings[i].replace(mark,'').replace(/^(- \[P[0-3]\]) +/,'$1 ').trimEnd()
    }
}

const instructions=[
    prefabs.instructions,
    'For EVERY contract#precedent# compare the actual changed design against the cited pre-edit oojjrs implementation excerpts or the exact scoped user decision. Give proof:{file,line} at the changed implementation and a Korean reason covering each applicable structural choice, actual owner, data structure, calls and cleanup. New domain names or changed content alone are not new patterns. For each roles entry compare the planned trigger, operation and outcome with actual callers, UI bindings, state owner and effect, and the cited refs[entry] and refs[effect]. Check the actual declaration, not just the file. One screen or a shared helper does not establish equal responsibility. Different calls can implement the same responsibility. Apply keyword.reverse to the business role and keyword.unique to collisions, not a shared suffix. Report drift when these roles or keywords disagree. Follow current rules over obsolete APIs in historical examples. Another role, an incidental syntax match, a passing functional test, or own code from this task cannot justify a structural departure.',
    'If roles are present, a matched answer must include roles in the same order, each {keyword,file,line,why} citing the implementation in this file and explaining the actual responsibility and matching keyword. If equivalent give result false_positive, basis "matched" and references as the zero-based indexes of ALL compared refs. If explicitly authorized for that exact decision, use "approved" with source matching approval.source. If unsupported use "novel", if contradicting approved structure "drift", result finding with [contract#precedent#N], and identify what must be confirmed with oojjrs before proceeding. If genuinely unclear use unresolved. A generic or irrelevant approval is not authorization.',
    'For a Keeper storing keyed state, check the actual storage mechanism against the cited first-party storage code. For matched include remove and clear each {file,line,why} proving individual end-of-life removal and whole-session reset or proven equivalent behavior at those boundaries. Key isolation and eventual GC alone demonstrate neither boundary. If missing, explicitly name each missing lifecycle operation and the unsupported mechanism in the native finding. Do not demand particular spellings or implement a policy without evidence.',
    'Start with focus.structure.steps BEFORE inspecting names. Infer necessary roles from the whole task. Correlate across clauses by subject, including pronouns, and distinguish decision, original data, ownership, retention across operations, lookup and publication. Tags and cue indexes are hints, never an exhaustive list or proof. In each contract#requirement# with roles also give roles keyed by every listed role, each {basis:"connected"|"omitted"|"unrelated"|"unknown",file,line,why}. Cite the actual implementation, or nearest changed line for a missing role. Use unrelated with explanation for a lexical mismatch only. A missing role is a finding. A role can be implemented by an existing type. Do not invent a type per verb.',
    'For contract#requiredOrigin# and contract#requiredKeeper# judge existence independently of files and suffixes. Apply design.requiredStructure and pattern.29 to server-exclusive authoritative domain state. A server-only value decided from inputs and retained as history for the next decision IS private original state even without a packet, disclosure rule, persistence request, separate owner in current code or explicit secrecy wording. A domain object doing the computation can still be improperly storing its results. A correct algorithm, holding the entity directly, or the absence of a Keeper driving business logic cannot clear these checks.',
    'Resolve BOTH keys with matching subjects keyed by domain type X (infer the intended base if missing). Each subject is {requirement:exact quote identifying this subject,basis,file,line,why} with the SAME quote in both keys and Korean reasoning. Handle each distinct state separately. Use the whole requirements, inspect existing project sources first. For requiredOrigin, modeled needs file,line at XSecret and link:{file,line} at X.Secret owning the original. For requiredKeeper, modeled needs file,line at XKeeper managing X and link:{file,line} at Hub.Keeper.X. Verify actual use, lifetime and registration. Look up unchanged code with read_source.',
    'A missing structure or link requires basis "omitted" at the nearest changed line, result finding, naming the specific missing types and links. Give independent native findings for missing original ownership [contract#requiredOrigin#0] and missing storage [contract#requiredKeeper#0]. Include the consequence and minimal correction. Do not let one omission excuse the other. Group other markers for the same defect. Only exempt with source evidence for "shared" values, "transient" intermediate computations without retained domain state, or "unrelated" subjects outside this contract. Missing declarations, a server-local namespace or missing network behavior alone do not justify an exemption. If no subject qualifies, identify the apparent candidate and explain the exemption in BOTH keys. Use false_positive only for evidenced exemptions or modeled links. Truly inaccessible evidence is unresolved.',
    'For EVERY contract#primitive# identify what this slot denotes in its own domain. Include requiresEntity (boolean), basis and a Korean reason. Work from the required subjects, through candidates, storage, history, comparisons and arguments. If an actual subject must exist, could an arbitrary primitive with no such subject fill the slot? A promise of valid inputs, an outer object, equality by key, same-task callers or a similarly named type in a different domain cannot establish that link. No runtime failure is needed for a style finding.',
    'If the primitive stands in for a required entity, use requiresEntity true, basis "substitute", result finding. Identify the missing entity link and the path to the use. Group the same defect into ONE native finding with all relevant [contract#primitive#N] markers. For false_positive give proof:{file,line} at the actual use. Use "scalar" for a value that is itself the fact, attribute, setting or projection, "boundary" for lookup by key or wire representation (both false), "resolved" with true for a proven link to the real entity before use. Do not demand wrappers for independent scalars. Unknown evidence requires unresolved.',
    'For EVERY contract#keeper# inspect the body and Calls including callee implementations. Independently of secret structure and correct calculations, identify who initiates the business action, chooses policy inputs, controls sequence and calls the decision maker. Compare with contract#decision# proof. A Keeper driving any of these steps, even via delegation, requires basis "workflow", result finding and its own native [contract#keeper#N] finding with concrete lines and where responsibility belongs. Keep separate from primitive findings. For false_positive supply proof:{file,line} and basis "storage" for bookkeeping, CRUD or lookup, "notification" for change publication or "unrelated" for an unrelated role with evidence. Explain each call in Korean. Missing evidence requires unresolved.',
    'For every requested decision, trace back from the write to where the responsible party first produces the value. Check ALL requirement clauses, including ones without an extracted decision. Resolve each contract#decision# independently. A requirement to decide, determine, choose or compute is distinct from accepting or storing an already decided argument. Replacing a property, counting instances, packaging fields, constructors, comparisons, notification and the namespace of a setter do not determine the inputs. Inspect contract#intent#decision.writes and real callers. An absent choice policy never converts a decision request into storage. A missing implementation is actionable even when a policy must be clarified. Do not invent that policy or insist the setter itself decide.',
    'For contract#decision# include basis "computed", "selected" or "lookup" with inputs (specific inputs and rule in Korean) and proof:{file,line} at the computation, authoritative selection or lookup. Follow upstream producers outside the diff when present. A direct parameter write is never proof. If the only path accepts a finished value use basis "storage", if the producer is absent use "omitted", result finding, proof at the nearest changed site and a separate native finding with [contract#decision#N]. Mark the missing action in the corresponding requirement too. Use "unrelated" only for a false verb match or an explicitly supplied choice, quoting the exact requirement in requirement. Use "unknown" and unresolved for inaccessible evidence.',
    'For EVERY contract#secret# use pattern.29 for first-party server-private source data across projects. Resolve XSecret → X.Secret → XKeeper managing X → Hub.Keeper.X. Check the actual types, access, update, lifecycle and limited disclosure. Entities, Keepers and Access are source candidates, not proof by name. A parent property named X with type XSecret is NOT an X entity. A wrapper or setter cannot replace a Keeper. Check the existing project even for a singleton. No unrelated framework, persistence, sharing or special ID scheme is required.',
    'If a required link is absent use basis "omitted", result finding and a distinct native finding with [contract#secret#N] naming each missing type or relationship, consequence and correction. Keep it separate from the decision finding. For a complete model use basis "modeled" with entity, owner, keeper, access each {file,line} at the X declaration, X.Secret member, XKeeper declaration and Hub.Keeper.X access respectively. Use read_source for unchanged files. Only for a demonstrated unrelated use of the suffix use "unrelated" with proof:{file,line} and reason. Unknown evidence requires unresolved. Use project-relative files and actual line numbers for all proofs.',
    'Before judging any spelling, reconstruct the requested operations from requirements alone. For EVERY contract#requirement# key, read the clause in context. Cover each domain subject, its owner, related object and requested action even if no token or declaration mentions them. Look for the actual producer, lookup, ownership or binding through to the effect. Could unrelated data be supplied unchanged without the required subject ever existing? A single instance still needs that relationship. A naked identifier, a generic payload, a setter accepting an already computed result, and echoes in new code cannot by themselves prove it. Do not posit unseen callers.',
    'In each such resolution include subjects keyed by exact nonempty substrings of its clause, each {"basis":"connected"|"value"|"omitted"|"unknown","file":"project-relative path","line":integer,"why":"Korean explanation of required operation and actual link or gap"}. Cite the implementation or nearest changed site for a gap. Use connected for a demonstrated relation including existing types, derived roles or lookups. Use value only for independently complete values or projections with an established source. No class per noun. For purely procedural review instructions without any product obligation only, omit subjects and use basis "scope" with reason. Use unknown and unresolved for inaccessible evidence.',
    'A required subject, relation or operation absent from the available implementation is omitted and a finding, even if all current names are simple and internally consistent. Identify each missing subject explicitly, the consequence, and the prerequisite to implement or clarify before proceeding. Never offer a rename as its fix. Include [contract#requirement#N] with the actual index in the native finding. Combine markers for one defect. A clause can pass as false_positive only if all its obligations are supported.',
    'For EVERY contract#names# key, even on changes, check every [line,identifier] under this owner. Include layers in that resolution: an object keyed by EVERY exact token in tokens. Each value is {"basis":"structure"|"role"|"relation"|"fixed"|"extra"|"omitted"|"unknown","line":integer,"why":"short Korean explanation"}. Cite the actual code line, adding file for another project-relative source. Extra, omitted or unknown needs why but no line. Explain each adjacent boundary, including the first pair, in the resolution reason. Check all occurrences even for a reused token.',
    'Read tokens as candidate semantic layers, not a dictionary. For each leading or intermediate domain noun point to a real connected owner, typed object, data model or implemented responsibility independently identifiable from the proposed spelling. Remove the noun mentally: what distinct code relationship would disappear? A generic payload and the task wording alone do not establish a domain object. Same-task echoes across a type, property, event and setter, similar historical suffixes and unrelated same-spelled fields elsewhere are not evidence. Trace any claimed connection. A real role, operation, naming convention or language-required repetition can be shown by behavior or an existing contract. Do not require a separate class per token.',
    'Use fixed for an external or established binding or an excluded infrastructure declaration, citing the constraint. Cross-check each unsupported boundary against the requirement results. Use omitted if the required implementation is missing. Use extra only if the boundary has no purpose in either the requirements or the actual design. Both require result finding and a native finding identifying the declaration. Include [contract#names#N] with its actual index. Combine sites sharing the same naming defect in one finding with all relevant markers. Remove only extra wording. Do not invent a model just to justify a spelling. Use unknown and unresolved only for concrete unavailable evidence. A group passes as false_positive only if every token and boundary is grounded.',
    'For EVERY contract#fallback# key supply result, basis and a Korean reason. Compare absence with a present value equal to the substitute. Trace both results to the consumer of this particular return, stored value or notification. A read-only projection can erase the distinction. Retaining the source elsewhere, an optional independent getter, a non-nullable return type, a missing caller, or a new caller in this task cannot justify merging the states.',
    'If the change merges these states without independent support use basis "unsupported", or "conflict" if consumers require a distinction. Return finding and include [contract#fallback#N] with its actual index in the corresponding native finding. Recommend preserving absence until the intended behavior is established. Do not invent a different substitute. When specific necessary evidence is inaccessible, use unresolved with basis "unknown". Check equivalent forms beyond the listed sites too.',
    'An exemption needs false_positive and basis "requirement" with requirement quoting the exact words that authorize this equivalence, or "existing" with proof:{file,line} citing the pre-task contract or use that demonstrates it. If the expression does not substitute a value for absence or the result itself preserves the distinction, use "distinct" with proof:{file,line} identifying how. Explain both cases. Do not flag an established default merely for its syntax.',
    'For EVERY contract#guard# key give need and a Korean reason tracing the tested value, its producer, caller guarantees, and why this check is or is not needed here. Also inspect other defensive code (including fallback, catch and implicit checks). For each new constraint require independent justification. Public visibility, a missing caller, a representable value, the guard itself, a server folder or throwing instead of hiding a bug cannot establish that justification.',
    'Use need "internal" for internal mistakes alone, "redundant" for still-valid upstream guarantees and "unsupported" for speculative restrictions with no supporting path or contract in the supplied task. These require a separate style finding per site even if the check throws and even in new code without callers. Include [contract#guard#N] with its actual index in that finding. If a specific relevant source or product decision is genuinely missing, use need "unknown" and unresolved, explaining what is missing.',
    'Use need "external" for demonstrated untrusted input, "invalidated" for an actual intervening operation that can break the guarantee, or "contract" for a required invariant or explicit API obligation. For these exemptions return false_positive with proof:{file,line} citing the concrete source, mutation or contract independently of the check and method declaration. For contract you may instead supply requirement with the exact relevant quotation from requirements. Do not remove validation of actual client requests on the server. For normal control flow (exit or throw only) use need "flow" and explain the intended branch and effect. Do not use flow for speculative guards.',
    'For EVERY contract#parse# key, also give input ("guaranteed", "unguarded", "unknown") and failure ("handled", "intentional", "escapes", "unknown"). Inspect the precise string source, checks on every caller and exceptions caught before and around this conversion. A service exception handler does not catch a format error. If the source is writable with no enforced format and there is no guard, use unguarded. Lack of a requirement to accept invalid text does not establish input validity or authorized fail-fast behavior. Treat a string to enum to string round trip separately from a typed input. Serialization identifies a ToString use, not proof of intent.',
    'Unguarded input with an escaping parse exception requires a finding. A demonstrated upstream invariant, applicable handler or explicit fail-fast contract can clear it. For contract#screen# bound Net calls to concrete UI require a finding. Only a designated initial subscription root can justify activation "initial" for panels. For any exemption or pre_existing on these keys include proof:{file,line} using a real project-relative source path and integer line, and explain the controlling evidence. Leave missing evidence unresolved. Do not assume a caller guarantee, an intent to crash or a presentation exemption.',
    'Put the literal marker [contract#parse#N] or [contract#screen#N] with its actual index in each corresponding native finding. Group the same calls within one key. Report other findings as usual.'
].join('\n')

module.exports={checks,enforce,instructions}
