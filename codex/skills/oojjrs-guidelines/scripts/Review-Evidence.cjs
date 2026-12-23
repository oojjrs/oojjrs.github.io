'use strict'
const prefabs=require('./Trace-Prefabs.cjs')

function checks(trace){
    const graph=trace?.evidence||trace
    const result=prefabs.checks(trace)
    for(const [i,fact] of (graph?.conversions||[]).entries())
        result['contract#parse#'+i]=fact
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

function classify(data,key,item,answer){
    if(typeof answer.reason!=='string'||!answer.reason.trim())return 'unresolved'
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

function comment(key,item){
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
        if(!/^contract#(parse|screen)#/.test(key))continue
        const answer=resolutions[key]||{}
        const result=classify(data,key,item,answer)
        const reason=typeof answer.reason==='string'&&answer.reason.trim()||'근거 누락'
        resolutions[key]={...answer,result,reason}
        if(result==='unresolved'){
            deferred.add(key+' '+item.File+' 입력 보장·예외 처리 또는 적용 제외 근거 확인 필요')
            continue
        }
        if(result!=='finding')continue
        const mark='['+key+']'
        const i=findings.findIndex(f=>f.includes(mark))
        if(i<0)findings.push(comment(key,item))
        else findings[i]=findings[i].replace(mark,'').replace(/^(- \[P[0-3]\]) +/,'$1 ').trimEnd()
    }
}

const instructions=[
    prefabs.instructions,
    'For EVERY contract#parse# key, also give input ("guaranteed", "unguarded", "unknown") and failure ("handled", "intentional", "escapes", "unknown"). Inspect the precise string source, checks on every caller and exceptions caught before and around this conversion. A service exception handler does not catch a format error. If the source is writable with no enforced format and there is no guard, use unguarded. Lack of a requirement to accept invalid text does not establish input validity or authorized fail-fast behavior. Treat a string to enum to string round trip separately from a typed input. Serialization identifies a ToString use, not proof of intent.',
    'Unguarded input with an escaping parse exception requires a finding. A demonstrated upstream invariant, applicable handler or explicit fail-fast contract can clear it. For contract#screen# bound Net calls to concrete UI require a finding. Only a designated initial subscription root can justify activation "initial" for panels. For any exemption or pre_existing on these keys include proof:{file,line} using a real project-relative source path and integer line, and explain the controlling evidence. Leave missing evidence unresolved. Do not assume a caller guarantee, an intent to crash or a presentation exemption.',
    'Put the literal marker [contract#parse#N] or [contract#screen#N] with its actual index in each corresponding native finding. Group the same calls within one key. Report other findings as usual.'
].join('\n')

module.exports={checks,enforce,instructions}
