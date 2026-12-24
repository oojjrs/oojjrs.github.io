'use strict'
const assert=require('node:assert/strict')
const {test}=require('node:test')
const {verdict}=require('../skills/oojjrs-guidelines/scripts/Review-Code.cjs')
const evidence=require('../skills/oojjrs-guidelines/scripts/Review-Evidence.cjs')

const parse='contract#parse#0'
const site={File:'Request.cs',Line:8}
const trace={evidence:{
    conversions:[{...site,Input:'Settings.Mode',Method:'System.Enum.Parse<Mode>(string)',Serialization:'Send.cs:9:80'}],
    presentation:[{...site,Line:11,Target:'Hub.Ui.Panel.Menu.SetActive'},{...site,Line:12,Target:'Hub.Ui.Panel.Room.SetActiveSafety'},
        {...site,Line:15,Target:'Hub.Ui.Asker.OpenOk'}]
}}
const required=evidence.checks(trace)
const proof={file:'Caller.cs',line:1}
const data={trace,required,sources:[{file:proof.file,source:'Mode.TryParse(value, out var mode);'}]}
function decide(packet,resolutions,decision,extra){
    const summary={round:'r',evidence:'review',blockers:[],resolutions,decision}
    return verdict({thread:'t',hash:'h',answer:JSON.stringify(summary)+'\n'+extra},'r',packet)
}

test('same unguarded conversion and direct UI calls override a pass or dismissed comparisons',()=>{
    const results=['finding','false_positive','pre_existing'].map(result=>{
        const resolutions=Object.fromEntries(Object.keys(required).map(k=>[k,{result,reason:'checked'}]))
        Object.assign(resolutions[parse],{input:'unguarded',failure:'escapes'})
        return decide(data,resolutions,'pass','')
    })
    for(const r of results){
        assert.equal(r.decision,'changes')
        assert.equal(r.findings.length,3)
        assert.deepEqual(r.findings,results[0].findings)
        assert.match(r.findings[0],/Request.cs:8/)
        assert.match(r.findings[1],/11, 12/)
        assert.match(r.findings[2],/OpenOk/)
        assert.ok(Object.values(r.resolutions).every(x=>x.result==='finding'))
    }
})

test('a proven invariant or handler clears the parse check, missing evidence cannot pass',()=>{
    const packet={...data,required:{[parse]:required[parse]}}
    const run=answer=>decide(packet,{[parse]:{reason:'evidence',result:'false_positive',...answer}},'pass','')
    assert.equal(run({input:'guaranteed',failure:'escapes',proof}).decision,'pass')
    assert.equal(run({input:'unguarded',failure:'handled',proof}).decision,'pass')
    assert.equal(run({input:'guaranteed',failure:'escapes'}).decision,'blocked')
    assert.equal(run({input:'unknown',failure:'unknown'}).decision,'blocked')
    assert.equal(run({input:'unguarded',failure:'intentional',proof:{...proof,line:95}}).decision,'blocked')
    assert.equal(run({}).decision,'blocked')
})

test('a native finding is retained once, without suppressing other direct UI calls',()=>{
    const resolutions=Object.fromEntries(Object.keys(required).map(k=>[k,{result:'finding',reason:'checked'}]))
    Object.assign(resolutions[parse],{input:'unguarded',failure:'escapes'})
    const decision=decide(data,resolutions,'changes','- [P2] [contract#parse#0] format failure — Request.cs:8')
    assert.equal(decision.findings.length,3)
    assert.match(decision.findings[0],/format failure/)
    assert.ok(!decision.findings[0].includes('[contract#'))
})

test('a verified source lookup can support an exemption and missing evidence preserves other findings',()=>{
    const packet={...data,required:{[parse]:required[parse]},sources:[{file:'Caller.cs',partial:true}]}
    const guarded={input:'guaranteed',failure:'escapes',reason:'verified in caller',result:'false_positive',proof}
    const summary={round:'r',evidence:'checked',blockers:[],resolutions:{[parse]:guarded},decision:'pass'}
    const lookup={file:'Caller.cs',startLine:1,endLine:12}
    const response={thread:'t',hash:'h',answer:JSON.stringify(summary),lookups:[lookup]}
    assert.equal(verdict(response,'r',packet).decision,'pass')
    const blocked=decide(packet,{[parse]:guarded},'changes','- [P1] unrelated failure')
    assert.equal(blocked.decision,'blocked')
    assert.equal(blocked.findings.length,1)
    assert.equal(blocked.resolutions[parse].result,'unresolved')
})

test('the changed line itself cannot excuse the same new defect as pre-existing',()=>{
    const current={...site,File:'Caller.cs',Line:1}
    const packet={...data,required:{[parse]:current},origins:{files:[{file:'Caller.cs',kind:'modified',ranges:[[1,2]]}]}}
    const answer={input:'unguarded',failure:'escapes',result:'pre_existing',reason:'unchanged',proof}
    assert.equal(decide(packet,{[parse]:answer},'pass','').decision,'changes')
})
test('each speculative guard gets a finding and an omitted judgment blocks a pass',()=>{
    const guards=[['Display.cs',12,'ThrowIfNull'],['Display.cs',13,'ThrowIfNegative'],['Reward.cs',11,'ThrowIfNegative']]
        .map(([File,Line,Kind])=>({File,Line,Kind}))
    const required=evidence.checks({evidence:{guards}})
    assert.equal(Object.keys(required).length,3)
    assert.deepEqual(evidence.checks({guards,guarantees:[]}),required)
    const answers=Object.fromEntries(Object.keys(required).map((key,i)=>[key,{
        need:['internal','redundant','unsupported'][i],result:'false_positive',reason:'no independent input source'
    }]))
    const r=decide({required},answers,'pass','')
    assert.equal(r.decision,'changes')
    assert.equal(r.findings.length,3)
    for(const {File,Line} of guards)assert.ok(r.findings.some(f=>f.includes(File+':'+Line)))
    const omitted=decide({required},{...answers,'contract#guard#1':undefined},'pass','')
    assert.equal(omitted.decision,'blocked')
    assert.equal(omitted.findings.length,2)
})

test('a public declaration and the guard itself cannot justify a restriction',()=>{
    const key='contract#guard#0'
    const guard={File:'Entry.cs',Declaration:1,Line:2,Kind:'ThrowIfNegative'}
    const packet={required:{[key]:guard},requirements:'Reject negative counts.',sources:[
        {file:'Entry.cs',source:'public void Set(int count) {\n    ArgumentOutOfRangeException.ThrowIfNegative(count);\n}'},
        {file:'Caller.cs',source:'store.Set(request.Count);\naction.Invoke();'}
    ]}
    const run=answer=>decide(packet,{[key]:{result:'false_positive',reason:'value source',...answer}},'pass','').decision
    for(const line of [1,2])assert.equal(run({need:'external',proof:{file:'Entry.cs',line}}),'blocked')
    for(const need of ['unknown','external','flow','invalidated','contract'])assert.equal(run({need}),'blocked')
    assert.equal(run({need:'external',proof}),'pass')
    assert.equal(run({need:'invalidated',proof:{...proof,line:2}}),'pass')
    assert.equal(run({need:'contract',requirement:'Reject negative counts.'}),'pass')
    assert.equal(run({need:'contract',requirement:'Reject missing names.'}),'blocked')
    assert.equal(run({result:'finding',need:'unsupported'}),'changes')
    guard.Kind='exit'
    assert.equal(run({need:'flow'}),'pass')
})

test('an unsupported absence mapping cannot pass or disappear behind another guard',()=>{
    const guards=[{...site,Kind:'ThrowIfNull'},{...site,Line:9,Kind:'fallback'}]
    const required=evidence.checks({evidence:{guards}})
    const key='contract#fallback#1'
    assert.deepEqual(evidence.checks({guards,guarantees:[]}),required)
    const answers={'contract#guard#0':{need:'external',proof,result:'false_positive',reason:'request'}}
    const packet={required,sources:data.sources}
    assert.equal(decide(packet,answers,'pass','').decision,'blocked')
    for(const basis of ['unsupported','conflict']){
        const r=decide(packet,{...answers,[key]:{basis,result:'false_positive',reason:'absence is indistinguishable from zero'}},'pass','')
        assert.equal(r.decision,'changes')
        assert.equal(r.findings.length,1)
        assert.match(r.findings[0],/Request.cs:9/)
    }
    answers[key]={result:'finding',basis:'unsupported',reason:'not specified'}
    const r=decide(packet,answers,'changes','- [P2] ['+key+'] preserve absence — Request.cs:9')
    assert.deepEqual(r.findings,['- [P2] preserve absence — Request.cs:9'])
})

test('merging a missing value requires a specification or a pre-task contract',()=>{
    const key='contract#fallback#0'
    const packet={
        required:{[key]:{File:'Count.cs',Line:1,Kind:'fallback'}},
        requirements:'Display zero when missing.',
        sources:[{file:'Count.cs',source:'int Count => source ?? 0;'}, {file:'Caller.cs',source:'Render(source ?? 0);'}],
        origins:{files:[{file:'Count.cs',kind:'new',ranges:[[1,1]]}]}
    }
    const run=answer=>decide(packet,{[key]:{result:'false_positive',reason:'display policy',...answer}},'pass','').decision
    assert.equal(run({basis:'requirement',requirement:packet.requirements}),'pass')
    assert.equal(run({basis:'requirement',requirement:'No preview means zero.'}),'blocked')
    assert.equal(run({basis:'existing',proof:{file:'Count.cs',line:1}}),'blocked')
    assert.equal(run({basis:'existing',proof}),'pass')
    packet.origins.files.push({file:'Caller.cs',kind:'modified',ranges:[[1,1]]})
    assert.equal(run({basis:'existing',proof}),'blocked')
    assert.equal(run({basis:'distinct'}),'blocked')
    packet.sources[1].source='Render(source.HasValue, source ?? 0);'
    assert.equal(run({basis:'distinct',proof}),'pass')
})

test('primitive role and workflow responsibility are independent of a correct calculation',()=>{
    const file='Turn.cs'
    const slot='contract#primitive#0',keeper='contract#keeper#0',decision='contract#decision#0'
    const packet={origins:{files:[{file,ranges:[[1,9]]}]},required:{
        [slot]:{File:file,Line:1,Owner:'Turn',Name:'Actor'},
        [keeper]:{File:file,Line:3,Owner:'TurnKeeper',Name:'Play',Calls:[{File:file,Start:6,End:9}]},
        [decision]:{clause:'다음 순서를 정한다.'}
    }}
    const run=(basis,requiresEntity,role,line)=>decide(packet,{
        [slot]:{basis,requiresEntity,result:'false_positive',proof:{file,line:1},reason:'대상 확인'},
        [keeper]:{basis:role,result:'false_positive',proof:{file,line:4},reason:'호출 확인'},
        [decision]:{basis:'selected',inputs:'순서',proof:{file,line},result:'false_positive',reason:'계산 확인'}
    },'pass','')
    const found=run('substitute',true,'workflow',8)
    assert.equal(found.decision,'changes')
    assert.equal(found.findings.length,2)
    assert.match(found.findings[0],/Turn.Actor/)
    assert.match(found.findings[1],/TurnKeeper.Play/)
    assert.equal(run('scalar',true,'storage',2).decision,'blocked')
    assert.equal(run('resolved',true,'storage',8).decision,'blocked')
    assert.equal(run('boundary',false,'storage',2).decision,'pass')
    assert.equal(run('scalar',false,'notification',2).decision,'pass')
    assert.equal(run('resolved',true,'storage',2).decision,'pass')
})

test('a parameter write cannot stand in for a decision computed in the caller',()=>{
    const key='contract#decision#0'
    const file='Map.cs'
    const packet={required:{[key]:{clause:'주변 개수를 계산한다.'}},trace:{evidence:{writes:[{File:file,Line:2}]}},
        sources:[{file,source:'var number = neighbors.Count(t => t.IsTarget());\nSecret.Number = number;'}]}
    const run=(basis,line)=>decide(packet,{[key]:{result:'false_positive',reason:'주변 칸 검사',basis,proof:{file,line},inputs:'인접 칸의 정답'}},'pass','')
    assert.equal(run('computed',1).decision,'pass')
    assert.equal(run('computed',2).decision,'blocked')
    assert.equal(run('storage',2).decision,'changes')
    assert.equal(run('omitted',2).decision,'changes')
    assert.equal(run('unrelated',2).decision,'blocked')
    assert.equal(run('unknown',2).decision,'blocked')
})

test('private data needs the actual owner, keeper and access path, not a same-named property',()=>{
    const key='contract#secret#0'
    const file='Model.cs'
    const at=line=>({file,line})
    const model={File:file,Line:1,Entity:'Answer',Name:'AnswerSecret',Entities:[{File:file,Line:2}],Keepers:[{File:file,Line:4}],Access:[{File:file,Line:5}]}
    const packet={required:{[key]:model},origins:{files:[{file,ranges:[[1,6]]}]}}
    const answer={result:'false_positive',basis:'modeled',reason:'정답별 비공개 원본을 관리한다.',entity:at(2),owner:at(3),keeper:at(4),access:at(5)}
    const run=changes=>decide(packet,{[key]:{...answer,...changes}},'pass','')
    assert.equal(run({}).decision,'pass')
    for(const change of [{owner:undefined},{keeper:at(2)},{entity:at(6)},{access:at(1)}])
        assert.equal(run(change).decision,'blocked')
    model.Entities=[]
    assert.equal(run({}).decision,'blocked')
    const absent=run({basis:'omitted'})
    assert.equal(absent.decision,'changes')
    assert.match(absent.findings[0],/Answer/)
})

test('missing original and missing storage are actionable separately or together',()=>{
    const origin='contract#requiredOrigin#0',keeper='contract#requiredKeeper#0'
    const file='Round.cs',requirement='서버에서만 순번을 정하고 이력을 보관한다.'
    const required={[origin]:{links:['XSecret','X.Secret']},[keeper]:{links:['XKeeper','Hub.Keeper.X']}}
    const at=Line=>({File:file,Line})
    const model={...at(1),Entity:'Turn',Keepers:[at(3)],Access:[at(4)]}
    const packet={requirements:requirement,required,origins:{files:[{file,ranges:[[1,5]]}]},trace:{evidence:{secretModels:[model]}}}
    const answer=(basis,line)=>({result:'false_positive',reason:'원본 및 보관 위치 확인',subjects:{
        Turn:{requirement,basis,file,line,link:{file,line:line+1},why:'순번의 변경 이력'}
    }})
    const run=(a,b)=>decide(packet,{[origin]:a,[keeper]:b},'pass','')
    const first=answer('modeled',1),second=answer('modeled',3),absent=answer('omitted',5)
    assert.equal(run(first,second).decision,'pass')
    assert.equal(run(first,answer('modeled',4)).decision,'blocked')
    assert.equal(run(first,answer('unrelated',4)).decision,'blocked')
    assert.equal(run(first,absent).findings.length,1)
    assert.equal(run(absent,second).findings.length,1)
    packet.trace.evidence.secretModels=[]
    const both=run(absent,absent)
    assert.equal(both.decision,'changes')
    assert.equal(both.findings.length,2)
    assert.match(both.findings[0],/TurnSecret.*Turn.Secret/)
    assert.match(both.findings[1],/TurnKeeper.*Hub.Keeper.Turn/)
    assert.equal(run(first,second).decision,'blocked')
    assert.equal(run({},{}).decision,'blocked')
    assert.equal(run(answer('unknown',5),absent).decision,'blocked')
    for(const [basis,text] of [['shared','서버가 정한 순번을 즉시 모두에게 공개한다.'],['transient','서버가 임시 순번을 계산 후 버린다.']]){
        packet.requirements=text
        const exemption=answer(basis,5)
        assert.equal(run(exemption,exemption).decision,'blocked')
        exemption.subjects.Turn.requirement=text
        assert.equal(run(exemption,exemption).decision,'pass')
    }
})

test('proving an entity exists does not prove a requested operation exists',()=>{
    const key='contract#requirement#0',clause='점수 변경을 알린다.'
    const packet={required:{[key]:{clause,roles:['publish']}},sources:[{file:'Score.cs',source:'class Score {}'}]}
    const subject={file:'Score.cs',line:1,basis:'connected',why:'점수'}
    const run=publish=>decide(packet,{[key]:{result:'false_positive',reason:'발행 확인',subjects:{점수:subject},roles:{publish}}},'pass','')
    assert.equal(run().decision,'blocked')
    assert.equal(run({...subject,basis:'omitted',why:'변경 발행이 없다.'}).decision,'changes')
    assert.equal(run({...subject,line:2}).decision,'blocked')
})

test('a missing subject requires implementation even when the name no longer mentions it',()=>{
    const key='contract#requirement#0'
    const clause='방장의 이름을 표시한다.'
    const packet={required:{[key]:{clause}},origins:{files:[{file:'Room.cs',ranges:[[2,3]]}]}}
    const run=subjects=>decide(packet,{[key]:{result:'false_positive',reason:'표시 경로 확인',subjects}},'pass','')
    const host={basis:'omitted',file:'Room.cs',line:2,why:'임의로 받은 문자열을 방장과 연결할 수 없다.'}
    const gap=run({'방장':host})
    assert.equal(gap.decision,'changes')
    assert.match(gap.findings[0],/Room.cs:2/)
    assert.match(gap.findings[0],/방장/)
    assert.equal(run({}).decision,'blocked')
    assert.equal(run({'다른 대상':host}).decision,'blocked')
    assert.equal(run({'방장':{...host,basis:'unknown'}}).decision,'blocked')
    assert.equal(run({'방장':{...host,basis:'connected',line:4}}).decision,'blocked')
})

test('a role resolved through an existing type and a display value need no new type',()=>{
    const key='contract#requirement#0'
    const packet={required:{[key]:{clause:'방장의 이름을 표시한다.'}},sources:[{file:'Room.cs',source:'Player Host => Find(HostId);\nstring Name => Host.Nickname;'}]}
    const subjects={
        '방장':{basis:'connected',file:'Room.cs',line:1,why:'방장 ID로 플레이어 조회'},
        '이름':{basis:'value',file:'Room.cs',line:2,why:'조회한 플레이어의 닉네임'}
    }
    const answer={result:'false_positive',reason:'실제 플레이어에서 표시값 조회',subjects}
    assert.equal(decide(packet,{[key]:answer},'pass','').decision,'pass')
})

test('semantic review needs the first layer too and distinguishes extra wording from omitted implementation',()=>{
    const key='contract#names#0'
    const group={File:'Client.cs',Owner:'Panel',Line:1,tokens:['Skin','Preview'],names:[[1,'SkinPreview']]}
    const packet={required:{[key]:group},sources:[{file:'Client.cs',source:'SkinPreview Value;'}]}
    const run=layers=>decide(packet,{[key]:{result:'false_positive',reason:'check both layers',layers}},'pass','')
    const Preview={basis:'role',line:1,why:'preview'}
    assert.equal(run({Preview}).decision,'blocked')
    assert.equal(run({Preview,Skin:{basis:'structure',line:10,why:'no such line'}}).decision,'blocked')
    const omitted=run({Preview,Skin:{basis:'omitted',why:'required subject has no connection'}})
    assert.equal(omitted.decision,'changes')
    assert.match(omitted.findings[0],/구현/)
    const rejected=run({Preview,Skin:{basis:'extra',why:'only the proposed spelling'}})
    assert.equal(rejected.decision,'changes')
    assert.equal(rejected.findings.length,1)
    assert.equal(rejected.resolutions[key].result,'finding')
})

test('connected model plus role and a single atomic name each have valid evidence',()=>{
    const key='contract#names#0'
    const group={File:'Tile.cs',Owner:'Tile',Line:1,tokens:['Tile','Record','Nickname']}
    const packet={required:{[key]:group},origins:{files:[{file:'Tile.cs',kind:'new',ranges:[[1,5]]}]}}
    const layers={
        Tile:{basis:'structure',line:1,why:'owns the state'},
        Record:{basis:'role',line:3,why:'Tile.Record stores a TileRecord'},
        Nickname:{basis:'structure',line:4,why:'one display name'}
    }
    const answer={result:'false_positive',reason:'owner and stored value',layers}
    assert.equal(decide(packet,{[key]:answer},'pass','').decision,'pass')
    layers.Record.line=9
    assert.equal(decide(packet,{[key]:answer},'pass','').decision,'blocked')
})

test('reused trace evidence still requires the same decisions',()=>{
    assert.deepEqual(evidence.checks({...trace.evidence,guarantees:[]}),required)
})
