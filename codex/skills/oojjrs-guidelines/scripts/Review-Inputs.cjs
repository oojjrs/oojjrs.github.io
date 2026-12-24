'use strict'

const inputName=/(?:Button|Toggle|Dropdown|Slider|InputField)(?:\.\w+)?\.cs$/i
const callback=/\bOn(?:Click|DoubleClick|Submit|EndEdit|ValueChanged|Pressed|Drop|Drag|PointerDown|PointerUp)\s*\(/
const ui=/(?:^|[\/,])(?:ui|uiParts)(?:[\/,]|$)/i
const switching=/(?:선택하거나|선택\s*[/·↔]|선택\s*(?:상태|여부).{0,20}(?:따라|맞는|전환)|토글|전환할지|취소할지|toggle\b|select or (?:deselect|cancel)|\b(?:cancel|remove|deselect)\b.{0,20}\b(?:add|select)\b)/iu
const changed=/(?:유효|변경되|바뀌|일치|같을 때|같으면|같은 경우|여전히|다시 확인|변경 여부|revalidat|still (?:current|valid)|unchanged|stale)/i
const confirm=/(?:동의|승인|확인창|확인 후|수락|confirm|approval|accept)/i

function isInput(entry,role,scope){
    const from=entry.refs[role.entry]
    const declaration=from.code.split('\n')[from.line-from.start]
    if(callback.test(declaration))return true
    if(!inputName.test(entry.file)&&!ui.test(scope)&&!ui.test(entry.file))return false
    if(/(?:클릭|누를 때|누르|버튼 입력|드래그|입력 확정|사용자 입력|\b(?:click|press|submit|drag|drop)\b)/i.test(role.trigger))return true
    return inputName.test(entry.file)&&!/\b(?:OnEnable|OnDisable|OnUpdate|Refresh|GetIndex|UpdateView)\s*\(/.test(declaration)
}

function responsibility(entry,role,intent){
    const plan=[entry.pattern,role.trigger,role.outcome].join(' ')
    const operation=role.operation
    const request=intent||''
    if(role.decision==='toggle'||role.decision==='validity')return role.decision
    if(confirm.test(plan)&&changed.test(plan)||confirm.test(request)&&changed.test(request)&&/\b(?:Request|TryRequest|Submit|Accept|Confirm|Purchase|Apply|TryBuy)\w*\s*\(/i.test(operation))return 'validity'
    if(switching.test(plan)||switching.test(request)&&/\b(?:Select|Cancel|Deselect|Toggle|Switch|SetSelected|Add|Remove)\w*\s*\(/i.test(operation))return 'toggle'
    if(role.decision==='decision'||/(?:검증|판단|결정|분기|판별|경우에만|여부에 따라|이면.{0,40}아니면|validate|decide|choose between|only if)/i.test(role.outcome))return 'decision'
    return 'forward'
}

function inspect(job,accepted,questions,trace){
    const requests=[]
    for(const entry of Object.values(accepted)){
        for(const role of entry.roles||[]){
            if(!isInput(entry,role,job.scope))continue
            const decision=responsibility(entry,role,job.intent)
            requests.push({entry,role,decision})
        }
    }
    if(!requests.length)return
    let proofs
    try{
        proofs=trace(requests.map(({role,decision})=>({Operation:role.operation,Decision:decision})))
    }catch(error){
        proofs=requests.map(()=>({Status:'unavailable',error:error.message.slice(0,300)}))
    }
    for(const [i,{entry,role,decision}] of requests.entries()){
        const proof=proofs?.[i]
        if(proof?.Status==='verified'){
            role.system={decision,method:proof.Method,sites:proof.Sites}
            continue
        }
        const file=entry.file
        const need=decision==='toggle'?'현재 상태를 읽고 선택·해제 중 하나를 결정하는 시스템 함수':
            decision==='validity'?'확인 당시의 대상과 현재 상태를 비교해 유효한 요청만 실행하는 시스템 함수':
            decision==='decision'?'입력에 따른 판단과 처리를 맡는 시스템 함수':'사용자 입력을 한 번에 전달할 수 있는 시스템 함수'
        const reason=proof?.Status==='missingDecision'?'호출 대상은 있으나 필요한 판단을 담당하는 근거가 없습니다.':
            proof?.Status==='notDirect'?'입력 콜백에 분기·처리를 넣지 마세요.':
            '호출 가능한 시스템 진입점을 현재 소스에서 확정할 수 없습니다.'
        questions[file]??={file,pattern:entry.pattern,storage:entry.storage,inputs:[],reason:'구현 중단. 기존 진입점이나 필요한 시스템 변경 범위를 oojjrs에게 먼저 확인하세요. UI나 UI 도우미에서 처리하지 마세요.'}
        const question=role.trigger+'에 필요한 '+need+'를 확인하지 못했습니다. 기존에 위임할 함수가 있나요, 아니면 시스템에 추가할까요?'
        questions[file].inputs.push({name:role.name,question,operation:role.operation,trigger:role.trigger,outcome:role.outcome,decision,need,reason,proof})
        delete accepted[file]
    }
}

module.exports={inspect,inputName}
