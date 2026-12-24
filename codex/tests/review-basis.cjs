'use strict'
const assert=require('node:assert/strict')
const {test}=require('node:test')
const basis=require('../skills/oojjrs-guidelines/scripts/Review-Basis.cjs')
const {verdict}=require('../skills/oojjrs-guidelines/scripts/Review-Code.cjs')

const source='codex://threads/01234567-abcd-4321-9876-012345678901#76543210-abcd-4321-9876-123456789012'
const approval={source,quote:'이 경우에는 허용'}
const file='Server/RewardKeeper.cs'
const rows=[
    {repo:'A',path:'UserKeeper.cs',blob:'a',revision:'1',code:'using System;\nclass UserKeeper {\n Dictionary<int, Reward> Rewards;\n}'},
    {repo:'B',path:'InroomStartButton.cs',blob:'b',revision:'2',code:'void OnClick()\n{\n Host.TryGame();\n}\nvoid OnUpdate()\n{\n button.Enabled = IsReadyToLaunch();\n}'},
    {repo:'C',path:'MultiReadyButton.cs',blob:'c',revision:'3',code:'void OnClick()\n{\n Player.SetReady(true);\n}'}
]
const entry={file,pattern:'keyed storage',storage:'Dictionary',refs:[{blob:'a',line:3}]}
const files=[file]
const proof={file,line:3}
const key='contract#precedent#0'
const matched={basis:'matched',result:'false_positive',reason:'compared',references:[0],proof}
const confirmed=basis.resolve(rows,files,[entry]).accepted

test('pending targets cannot rely on another file or a fabricated source line',()=>{
    const job={targets:[file,'Next.cs'],basis:confirmed}
    assert.deepEqual(basis.pending(job),['Next.cs'])
    assert.throws(()=>basis.resolve(rows,files,[]))
    for(const ref of [{blob:'own',line:1},{blob:'a',line:0},{blob:'a',line:1},{blob:'a',line:4},{blob:'a',line:5}])
        assert.throws(()=>basis.resolve(rows,files,[{...entry,refs:[ref]}]))
    assert.equal(basis.search(rows,'ConditionalWeakTable').count,0)
    assert.throws(()=>basis.resolve(rows,files,[{...entry,storage:undefined}]))
    assert.equal(basis.present(confirmed[file].refs,'Dict'),false)
})

test('unknown mechanism waits for a scoped answer or matching source',()=>{
    const other={...entry,storage:'ConditionalWeakTable'}
    const {accepted,questions}=basis.resolve(rows,files,[other])
    assert.equal(accepted[file],undefined)
    assert.equal(questions[file].storage,other.storage)
    assert.ok(basis.resolve(rows,files,[{...entry,refs:[]}]).questions[file])
    const answer={...other,refs:undefined,approval}
    assert.throws(()=>basis.resolve(rows,files,[answer]))
    for(const changed of [{pattern:'second choice'},{storage:'List'},{approval:{source,quote:''}},{approval:{source:'unknown',quote:'ok'}}])
        assert.throws(()=>basis.resolve(rows,files,[{...answer,...changed}],questions))
    const ok=basis.resolve(rows,files,[answer],questions)
    assert.deepEqual(ok.questions,{})
    assert.equal(decide(ok.accepted,{...matched,basis:'approved',source},[]).decision,'pass')
    assert.equal(decide(ok.accepted,matched,[]).decision,'blocked')
    assert.deepEqual(basis.resolve(rows,files,[entry],questions).questions,{})
})

const button={file:'InroomStartButton.cs',pattern:'start',refs:[{blob:'b',line:1},{blob:'b',line:3}]}
const start={name:'InroomStartButton',keyword:'Start',entry:0,effect:1,trigger:'click',outcome:'request game start',operation:'Hub.Net.Phase.TryStart();'}

function register(file,role,refs){
    return basis.resolve(rows,[file],[{...button,file,refs,roles:[role]}],undefined,[file],[file]).accepted
}

test('same responsibility requires the earlier keyword despite different layers and method names',()=>{
    const renamed='LocalRoomLaunchButton'
    const attempt={...start,name:renamed}
    assert.throws(()=>register(renamed+'.cs',attempt,button.refs),/Start/)
    assert.throws(()=>register(renamed+'.cs',start,button.refs),/파일명/)
    const name='LocalRoomStartButton'
    assert.ok(register(name+'.cs',{...start,name},button.refs)[name+'.cs'])
    assert.throws(()=>register(renamed+'.cs',{...attempt,keyword:'Launch'},button.refs),/역할 이름/)
    assert.throws(()=>basis.resolve(rows,[button.file],[{...button,differentRole:'different'}],undefined,[button.file]),/진입점/)
})

test('an unrelated entry point or condition is not the cited action',()=>{
    assert.throws(()=>register(button.file,start,[button.refs[0],{blob:'b',line:7}]),/진입점/)
    assert.throws(()=>register(button.file,start,[button.refs[0],entry.refs[0]]),/진입점/)
    assert.throws(()=>register(button.file,{...start,outcome:''},button.refs),/outcome/)
    const ready={...start,name:'MemberReadyButton',keyword:'Ready',outcome:'mark ready',operation:'My.Player.IsReady = true;'}
    const refs=[{blob:'c',line:1},{blob:'c',line:3}]
    assert.ok(register(ready.name+'.cs',ready,refs)[ready.name+'.cs'])
    assert.throws(()=>register(button.file,{...start,keyword:'Start'},refs),/역할 이름/)
    assert.throws(()=>register(button.file,{...start,operation:'return 1;'},button.refs),/결과 반환/)
    assert.ok(register(ready.name+'.cs',{...ready,operation:'Hub.Net.My.SetStrategyReady(true);'},refs)[ready.name+'.cs'])
})

test('the reviewed role needs proof at the changed implementation',()=>{
    const accepted=register(button.file,start,button.refs)
    const line={file:button.file,line:3}
    const answer={...matched,proof:line,references:[0,1]}
    assert.equal(decide(accepted,answer,[]).decision,'blocked')
    const role={...line,keyword:'Start',why:'click requests game start'}
    assert.equal(decide(accepted,{...answer,roles:[role]},[]).decision,'pass')
    assert.equal(decide(accepted,{...answer,roles:[{...role,keyword:'Ready'}]},[]).decision,'blocked')
})

test('the business role check follows rules 2 and -1 without applying to library-only work',()=>{
    const design=require('../skills/oojjrs-guidelines/scripts/Review-Design.cjs')
    const guide={scope:'code/csharp',rules:[{event:-1,topic:'keyword.unique'},{event:2,topic:'keyword.reverse'}],passages:[]}
    const plan=design.focus([file],[],guide,'')
    assert.deepEqual(plan.rules.map(r=>r.event),[-1,2])
    assert.ok(plan.compare.roleKeyword)
    assert.equal(design.focus([file],[],{...guide,scope:'code/library'},'').compare.roleKeyword,undefined)
})

function decide(entries,answer,calls){
    const data={required:basis.checks(entries),origins:{files:[{file:Object.keys(entries)[0],ranges:[[1,16]]}]},
        trace:{evidence:{keeperOperations:[{File:file,Calls:calls}]}}}
    const summary={round:'r',decision:'pass',evidence:'checked',blockers:[],resolutions:{[key]:answer}}
    return verdict({thread:'t',hash:'h',answer:JSON.stringify(summary)},'r',data)
}

test('a silent pass or an unrelated comparison cannot clear a new structure',()=>{
    for(const answer of [undefined,{...matched,references:[]},{...matched,proof:{file:'Other.cs',line:2}}])
        assert.equal(decide(confirmed,answer,[]).decision,'blocked')
    for(const basis of ['novel','drift'])
        assert.equal(decide(confirmed,{...matched,basis},[]).decision,'changes')
    assert.equal(decide(confirmed,matched,[]).decision,'pass')
})

test('keyed storage requires actual storage, removal and reset evidence',()=>{
    const both={...matched,remove:{file,line:12,why:'expired'},clear:{file,line:16,why:'session ended'}}
    const dictionary=[{Type:'Dictionary',Name:'TryGetValue',Line:8}]
    assert.equal(decide(confirmed,matched,dictionary).decision,'blocked')
    assert.equal(decide(confirmed,{...both,clear:undefined},dictionary).decision,'blocked')
    assert.equal(decide(confirmed,{...both,remove:{file,line:8,why:'lookup'}},dictionary).decision,'blocked')
    assert.equal(decide(confirmed,both,dictionary).decision,'pass')
    assert.equal(decide(confirmed,both,[{Type:'ConditionalWeakTable',Name:'AddOrUpdate',Line:6}]).decision,'blocked')
})
