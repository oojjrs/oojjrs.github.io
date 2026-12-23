'use strict'

const roles={
    packet:['packet'],
    command:['command'],
    transport:['transport'],
    dispatch:['dispatch','handler'],
    completion:['completion','receive'],
    method:['method']
}

function checks(studies){
    const result={}
    for(const [i,study] of studies.entries()){
        for(const dimension of study.dimensions){
            const peers=study.references.flatMap((r,index)=>roles[dimension].includes(r.role)?[index]:[])
            if(!peers.length)throw Error('Missing independent reference for '+dimension)
            result['contract#design#'+i+'#'+dimension]={study:i,dimension,peers}
        }
    }
    return result
}

function existing(data,file,line){
    if(!Number.isInteger(line)||line<1||typeof file!=='string')return false
    const sources=data.lookup?.files||[]
    if(!sources.some(([path])=>path===file))return false
    const change=data.origins.files.find(r=>r.file===file)
    if(change&&(change.kind!=='modified'||change.ranges.some(([a,b])=>a<=line&&line<=b)))return false
    return !data.origins.sites.some(site=>site.file===file&&site.line===line&&site.origin!=='existing')
}

function missing(data,resolutions){
    const errors=[]
    for(const [key,item] of Object.entries(data.required)){
        if(!key.startsWith('contract#design#'))continue
        const r=resolutions[key]
        if(r?.result==='unresolved')continue
        if(!item.peers.includes(r?.peer)||!['precedent','requirement','rule','existing','not_applicable'].includes(r?.basis))
            errors.push(key+' 독립 비교 근거 누락')
        else if(r.basis==='existing'&&!existing(data,r.file,r.line))
            errors.push(key+' 작업 전 계약의 원본 위치 필요')
    }
    return errors
}

const instructions=[
    'Use origins.files (post-change ranges) and origins.sites (indexes into trace.sites). New or changed calls, producers, consumers, tests and return dependencies within this task show actual behavior only. Never use them to justify the design, even across files. An unknown origin cannot establish a prior obligation. An unchanged caller can establish a constraint only if it required this behavior before the change. Apply the same distinction when checking implicit or indirect usage and source-only reviews.',
    'For design choices compare the independent, pre-existing user precedents in studies and analogues. A new caller immediately consuming a new return value does not require a synchronous API. Evaluate the caller and callee together. Ask what outside this task requires the difference. Repeated applicable design conventions matter even for a new project or a functional prototype. Scope-specific mandatory rules and style comparisons are separate: if strict enforcement is unspecified, still decide independently supported style deviations. Do not enforce unrelated product features or a specific transport technology.',
    'For each contract#design# key compare the relevant changed code, wherever it occurs, with the indicated study across projects. Evaluate the packet base and shared contract; command return versus sending only; shared transport and queuing versus direct request-specific calls; dispatch, domain handler and error ownership; when and where the result is applied and completion is signaled. For method checks compare the actual role and return protocol. Separate justified differences in payload, environment or business rules. Report a material deviation from a consistent applicable pattern without independent justification as a style finding even if tests pass. Show how to preserve the requested scope. Do not infer violations from names alone or a single unrelated precedent. Use restricted examples only for the named topic, respecting notEvidenceFor.',
    'In EVERY contract#design# resolution also include peer (an integer from that key’s peers array, indexing studies[study].references) and basis ("precedent", "requirement", "rule", "existing" or "not_applicable"). Cite the peer project and member, the actual difference and the independent reason in Korean. For existing include file and line of an unchanged source obligation. For requirement quote the actual requirement. For not_applicable identify the concrete mismatch in responsibilities. If genuinely unresolved give result unresolved and a blocker. One native finding can cover several keys. Do not treat an unavailable build as evidence of a defect.'
].join('\n')

module.exports={checks,missing,instructions}
