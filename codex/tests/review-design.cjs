'use strict'
const assert=require('node:assert/strict')
const {test}=require('node:test')
const design=require('../skills/oojjrs-guidelines/scripts/Review-Design.cjs')

const required=design.checks([{dimensions:['command'],references:[{role:'packet'},{role:'command'}]}])
const key='contract#design#0#command'
const data={
    required,
    lookup:{files:[['A.cs','a'],['B.cs','b'],['C.cs','c']]},
    origins:{
        files:[{file:'A.cs',kind:'new',ranges:[[1,60]]},{file:'B.cs',kind:'modified',ranges:[[6,11]]}],
        sites:[{file:'B.cs',line:5,origin:'task'},{file:'C.cs',line:9,origin:'unknown'}]
    }
}
function missing(resolution){
    return design.missing(data,{[key]:{result:'false_positive',peer:1,...resolution}})
}

test('existing design obligations must come from unchanged source',()=>{
    for(const [file,line] of [['A.cs',1],['B.cs',5],['B.cs',7],['C.cs',9],['D.cs',18]])
        assert.equal(missing({basis:'existing',file,line}).length,1)
    assert.deepEqual(missing({basis:'existing',file:'B.cs',line:4}),[])
    assert.deepEqual(missing({basis:'existing',file:'C.cs',line:1}),[])
})

test('only independent, role-matched evidence can discharge a comparison',()=>{
    assert.deepEqual(required[key].peers,[1])
    assert.equal(missing({basis:'task'}).length,1)
    assert.equal(missing({peer:0,basis:'precedent'}).length,1)
    assert.equal(missing({basis:'precedent',peer:77}).length,1)
    assert.deepEqual(missing({basis:'precedent',result:'finding'}),[])
    assert.deepEqual(missing({basis:'requirement'}),[])
    assert.deepEqual(missing({result:'unresolved'}),[])
})

test('queue handoff and reply timing require independent implementation evidence',()=>{
    const references=['forward','host','reply','receive'].map(role=>({role,repo:'Historical',implementation:{code:'void Update() {}'}}))
    const studies=[{dimensions:['handoff','batching'],references}]
    const required=design.checks(studies)
    const [handoff,batching]=Object.keys(required)
    assert.deepEqual(required[handoff].peers,[0,1,3])
    assert.deepEqual(required[batching].peers,[1,2])
    const good={result:'finding',peer:1,basis:'precedent',reason:'Historical NetHandler.Update'}
    const judgments={[handoff]:good,[batching]:{...good,peer:2}}
    assert.deepEqual(design.missing({studies,required},judgments),[])
    assert.ok(design.missing({studies,required},{[handoff]:good}).length)
    judgments[batching].reason='the new caller does this'
    assert.ok(design.missing({studies,required},judgments).length)
    judgments[batching].reason=good.reason
    delete references[2].implementation
    assert.ok(design.missing({studies,required},judgments).length)
})

test('excluded implementation details are linked to current decisions before writing and at review',()=>{
    const guide={
        rules:[{event:91,topic:'encapsulation.view',label:'current view rule'},{event:92,topic:'unrelated'}],
        passages:[{id:'pattern.9',body:'The calling system handles setup and cleanup.'},{id:'cs.1'},{id:'pattern.23'}]
    }
    const completion={role:'completion',notEvidenceFor:[91]}
    const studies=[{dimensions:['command','completion'],references:[completion]}]
    const entries=[{file:'Net/Requests/SyncRequest.cs',design:studies}]
    const focus=design.focus([entries[0].file],entries,guide)
    assert.deepEqual(completion.excludedTopics,['encapsulation.view'])
    assert.equal(focus.rules[0].label,'current view rule')
    assert.equal(focus.rules.length,1)
    assert.deepEqual(focus.passages.map(p=>p.id),['pattern.9','cs.1'])
    const required=design.obligations(focus)
    const resolved={'contract#intent#subscription':{result:'finding',reason:'A.cs:14'}}
    assert.equal(design.missing({required},resolved).length,1)
    resolved['contract#intent#selection']={result:'false_positive',reason:'B.cs:28'}
    assert.deepEqual(design.missing({required},resolved),[])
})

test('transport handoff and batching do not justify public collections or imply a completion listener',()=>{
    const guide={rules:[],passages:[]}
    const focus=design.focus(['Hub.Net.cs'],[{design:[{dimensions:['handoff','batching'],references:[]}]}],guide)
    assert.deepEqual(Object.keys(focus.compare),['responseSuccess','queues','buffer'])
    assert.deepEqual(design.focus(['Entity/Item.cs'],[],guide).compare,{})
    assert.equal(design.scopeFor(['Program.cs'],['code/csharp']),'code/csharp,work/log/system')
    assert.equal(design.scopeFor(['Program.cs'],['code/library']),'code/library,code/csharp')
})

test('record refresh, durable identity, first write and success have independent review obligations',()=>{
    const files=['Client/Hub.App.cs','Net/Requests/AccountLoginRequest.cs','Entity/AccountManager.cs','Server/Hub.Net.ResponseBuilder.cs']
    const topics=['keyword.Manager','entity.sync','encapsulation.record','network.boundary','stream.input']
    const guide={scope:'code/csharp,unity',rules:topics.map((topic,event)=>({event,topic})),passages:[]}
    const plan=design.focus(files,[],guide)
    assert.deepEqual(plan.rules.map(r=>r.topic),topics)
    const required=design.obligations(plan)
    const keys=['recordRefresh','identityLocation','identityCommit','responseSuccess'].map(t=>'contract#intent#'+t)
    assert.deepEqual(Object.keys(required),keys)
    const answers=Object.fromEntries(keys.map(key=>[key,{result:'false_positive',reason:'source evidence'}]))
    assert.deepEqual(design.missing({required},answers),[])
    for(const key of keys){
        const errors=design.missing({required},{...answers,[key]:undefined})
        assert.equal(errors.length,1)
        assert.ok(errors[0].startsWith(key+' '))
    }
})

test('layer ownership follows the active rule from planning to review even without a matching example',()=>{
    const rules=[{topic:'architecture.layers',label:'request up'}]
    const references=[{id:'hub.client.boundary',status:'draft',body:'legacy coupling'}]
    const guide={rules,references,passages:[{id:'pattern.2'},{id:'pattern.4'}],scope:'code/csharp'}
    const files=['Client/Session.cs']
    const plan=design.focus(files,[],guide)
    assert.equal(plan.rules[0].label,'request up')
    assert.deepEqual(plan.passages.map(p=>p.id),['pattern.2','pattern.4','hub.client.boundary'])
    assert.equal(plan.passages[2].status,'draft')
    const required=design.obligations(design.focus(files,[],guide,''))
    const direction='contract#intent#layerDirection'
    const presentation='contract#intent#presentation'
    assert.equal(required[direction].check,plan.compare.layerDirection)
    assert.equal(required[presentation].check,plan.compare.presentation)
    const answer={[direction]:{result:'false_positive',reason:'Publisher and listener'}}
    assert.ok(design.missing({required},answer)[0].startsWith(presentation))
    answer[presentation]={result:'finding',reason:'Session.cs:15'}
    assert.deepEqual(design.missing({required},answer),[])
    const server=design.focus(['Server/Session.cs'],[],guide)
    assert.ok(server.compare.layerDirection)
    assert.equal(server.compare.presentation,undefined)
    const library=design.focus(['Packages/Owned/Session.cs'],[],{...guide,scope:'unity/library'})
    assert.ok(library.compare.layerDirection)
    assert.equal(library.compare.presentation,undefined)
    assert.deepEqual(design.focus(['Plugins/A.cs'],[],guide).compare,{})
})

test('entity boundaries apply to shared and private state before implementation and during review',()=>{
    const application={repo:'Example',subject:'Currency',label:'notify an entity, display an amount'}
    const rule={event:37,topic:'entity.unit',label:'entity',condition:'state',application}
    const guide={scope:'code/csharp',rules:[rule],passages:[]}
    for(const file of ['Shared/Inventory.cs','Server/Secrets.cs','Client/Displays.cs']){
        const plan=design.focus([file],[],guide)
        assert.deepEqual(plan.rules,[rule])
        const required=design.obligations(plan)
        const storage='contract#intent#entityStorage'
        const notification='contract#intent#entityNotification'
        assert.equal(required[storage].check,plan.compare.entityStorage)
        assert.equal(required[notification].check,plan.compare.entityNotification)
        const answers={
            [storage]:{result:'false_positive',reason:'Currency owns the state'},
            [notification]:{result:'finding',reason:'Split amount and unit signals'}
        }
        assert.deepEqual(design.missing({required},answers),[])
        for(const key of [storage,notification])
            assert.ok(design.missing({required},{...answers,[key]:undefined}).some(e=>e.startsWith(key)))
    }
    assert.deepEqual(design.focus(['Assets/Plugins/ThirdParty.cs'],[],guide).compare,{})
    assert.deepEqual(design.focus(['Assets/Ui.prefab'],[],guide).compare,{})
    assert.deepEqual(design.focus(['Client/Local.cs'],[],{...guide,rules:[]}).compare,{})
})

test('C# file boundaries, Boolean properties and member order each require a review decision',()=>{
    const rules=['layout.role','member.order','naming.declaration'].map((topic,event)=>({event,topic}))
    const passages=[11,12,17,18,29,30,31,34,37].map(n=>({id:'cs.'+n}))
    const guide={scope:'code/csharp',rules,passages}
    const files=['Client/Settings.cs']
    const plan=design.focus(files,[],guide)
    assert.deepEqual(plan.rules.map(r=>r.topic),rules.map(r=>r.topic))
    assert.deepEqual(plan.passages.map(p=>p.id),passages.map(p=>p.id))
    const required=design.obligations(design.focus([...files,'Client/Item.cs'],[],guide,''))
    const answers={}
    for(const topic of ['typeFiles','booleanProperty','memberOrder']){
        const key='contract#intent#'+topic
        assert.ok(plan.compare[topic])
        assert.equal(required[key].check,plan.compare[topic])
        answers[key]={result:'false_positive',reason:'Settings.cs:5'}
    }
    assert.deepEqual(design.missing({required},answers),[])
    for(const key of Object.keys(answers))
        assert.ok(design.missing({required},{...answers,[key]:undefined}).some(e=>e.startsWith(key)))
    assert.deepEqual(design.focus(['Assets/Settings.prefab','Assets/Plugins/Vendor.cs'],[],guide).compare,{})
    assert.deepEqual(design.focus(['Packages/Owned/Settings.cs'],[],{...guide,scope:'code/library'}).compare,plan.compare)
    assert.deepEqual(Object.keys(design.focus(files,[],{...guide,rules:rules.slice(2)}).compare),['booleanProperty'])
})

test('guard decisions start with actual boundaries and stay mandatory without examples',()=>{
    const topics=['validation.defensive','design.guarantee','validation.boundary','validation.client','validation.expiry']
    const guide={scope:'code/csharp',rules:topics.map((topic,event)=>({event,topic})),passages:[{id:'fn.4'}]}
    const plan=design.focus(['Server/Rewards.cs'],[],guide)
    assert.deepEqual(plan.rules.map(r=>r.topic),topics)
    assert.deepEqual(plan.passages.map(p=>p.id),['fn.4'])
    const required=design.obligations(plan)
    assert.ok(required['contract#intent#guardNeed'].check)
    assert.ok(plan.compare.absenceDefault)
    assert.equal(required['contract#intent#absenceDefault'].check,plan.compare.absenceDefault)
    assert.equal(design.missing({required},{}).length,2)
    assert.ok(design.focus(['Packages/Owned/A.cs'],[],{...guide,scope:'code/library'}).compare.guardNeed)
    assert.deepEqual(design.focus(['Assets/Plugins/Vendor.cs'],[],guide).compare,{})
})

test('preflight and review separate actual subjects and Keeper operations even without a secret class',()=>{
    const guide={scope:'code/csharp',rules:[{topic:'entity.existence'},{topic:'keyword.Keeper'}],passages:[]}
    const files=['Server/TurnKeeper.cs']
    const plan=design.focus(files,[],guide)
    assert.ok(plan.compare.entityExistence&&plan.compare.keeperRole)
    const trace={primitiveSlots:[{File:files[0],Name:'actor'},{File:'Assets/Plugins/Client.cs',Name:'id'}],
        keeperOperations:[{File:files[0],Name:'Play'}]}
    const required=design.obligations(plan,{evidence:trace})
    assert.equal(required['contract#primitive#0'].Name,'actor')
    assert.equal(required['contract#primitive#1'],undefined)
    assert.equal(required['contract#keeper#0'].Name,'Play')
    const library=design.focus(files,[],{...guide,scope:'code/library'})
    assert.deepEqual(design.obligations(library,trace),{})
})

test('requirements imply separate source and storage checks even without matching declarations',()=>{
    const guide={scope:'code/csharp',rules:[{topic:'design.requiredStructure'},{topic:'naming.structure'}],passages:[{id:'pattern.29'}]}
    const task='서버가 순번을 정한다. 이 값은 서버에서만 쓴다. 다음 계산에 이전 이력을 쓴다. 변경을 알린다.'
    const plan=design.focus(['Turn.cs'],[],guide,task)
    assert.deepEqual(plan.secrets,[])
    assert.deepEqual(plan.structure.privateState.cues.server,[0,1])
    assert.deepEqual(plan.structure.privateState.cues.restricted,[1])
    const empty=design.obligations(plan,{})
    assert.deepEqual(empty['contract#requiredOrigin#0'].links,['XSecret','X.Secret'])
    assert.deepEqual(empty['contract#requiredKeeper#0'].links,['XKeeper','Hub.Keeper.X'])
    assert.deepEqual(empty['contract#requirement#0'].roles,['decide'])
    assert.deepEqual(empty['contract#requirement#2'].roles,['retain'])
    assert.deepEqual(empty['contract#requirement#3'].roles,['publish'])
    const existing=design.obligations(plan,{secretModels:[{File:'TurnSecret.cs',Entity:'Turn'}]})
    assert.deepEqual(existing['contract#requiredKeeper#0'],empty['contract#requiredKeeper#0'])
    assert.equal(existing['contract#secret#0'].Entity,'Turn')
    assert.equal(design.focus(['X.cs'],[],guide,'The server picks a route and keeps its history.').structure.privateState.cues.server[0],0)
    assert.equal(design.focus(['X.cs'],[],guide,'화면 색상을 저장한다.').structure.privateState,undefined)
    assert.equal(design.focus(['X.cs'],[],{...guide,scope:'code/library'},task).structure,undefined)
    assert.equal(design.focus(['Plugins/Sdk.cs'],[],guide,task).structure,undefined)
})

test('preflight highlights absent candidates without requiring duplicate files',()=>{
    const guide={scope:'code/csharp',rules:[{topic:'design.requiredStructure'}],passages:[{id:'pattern.29'}]}
    const plan=files=>design.focus(files,[],guide,'서버에서만 순번을 정하고 이전 이력을 보관한다.')
    const pending=design.structureAdvice(plan(['Turn.cs','Hub.Keeper.cs']))
    assert.match(pending,/확인되지 않은 후보 경로는 XSecret → X.Secret, XKeeper → Hub.Keeper.X/)
    assert.match(design.structureAdvice(plan(['TurnSecret.cs'])),/확인되지 않은 후보 경로는 XKeeper/)
    assert.match(design.structureAdvice(plan(['TurnKeeper.cs'])),/확인되지 않은 후보 경로는 XSecret/)
    const existing=plan(['Turn.cs'])
    existing.secretModels=[{Keepers:[{File:'TurnKeeper.cs',Line:4}]}]
    assert.doesNotMatch(design.structureAdvice(existing),/확인되지 않은 후보/)
    assert.equal(design.structureAdvice(undefined),'')
})

test('server private data and a requested choice have independent contracts outside Mines',()=>{
    const guide={scope:'code/csharp',rules:[{topic:'naming.structure'}],passages:[{id:'pattern.29'}]}
    const files=['Server/AnswerSecret.cs']
    const plan=design.focus(files,[],guide,'서버가 칸의 정답을 정하고, 결과를 보관한다.')
    assert.deepEqual(plan.secrets,[{file:files[0],entity:'Answer',owner:'Answer.Secret',keeper:'AnswerKeeper',access:'Hub.Keeper.Answer'}])
    assert.ok(plan.compare.decision&&plan.compare.secret)
    const trace={secretModels:[{File:files[0],Entity:'Answer'}],writes:[{Target:'Secret',Input:'secret'}]}
    const required=design.obligations(plan,trace)
    assert.deepEqual(required,design.obligations(plan,{evidence:trace}))
    assert.equal(required['contract#decision#0'].clause,'서버가 칸의 정답을 정하고')
    assert.equal(required['contract#secret#0'].Entity,'Answer')
    assert.deepEqual(required['contract#intent#decision'].writes,trace.writes)
    const store=design.focus(files,[],guide,'이미 결정된 정답을 저장한다.')
    assert.deepEqual(store.decisions,[])
    assert.equal(design.obligations(store,trace)['contract#decision#0'],undefined)
    const library=design.focus(files,[],{...guide,scope:'code/library'},'설정을 보관한다.')
    assert.equal(library.compare.secret,undefined)
    assert.equal(design.obligations(library,trace)['contract#secret#0'],undefined)
})

test('requested relations survive absent identifiers and missing declaration traces',()=>{
    const guide={scope:'code/csharp',rules:[{topic:'naming.structure'}],passages:[]}
    const files=['Client/Status.cs']
    const task='방장을 조회하고, 방장의 이름을 표시한다. 대기 시간은 1.5초다.\n기존 SDK는 유지한다.'
    const plan=design.focus(files,[],guide,task)
    assert.ok(design.focus(files,[],guide).compare.requirementLayers)
    assert.deepEqual(plan.requirements,['방장을 조회하고','방장의 이름을 표시한다.','대기 시간은 1.5초다.','기존 SDK는 유지한다.'])
    const required=design.obligations(plan)
    assert.equal(required['contract#requirement#0'].clause,'방장을 조회하고')
    assert.equal(required['contract#requirement#1'].clause,'방장의 이름을 표시한다.')
    assert.equal(required['contract#names#0'],undefined)
    assert.deepEqual(design.obligations(design.focus(['Plugins/Status.cs'],[],guide,task)),{})
})

test('semantic layers follow active first-party names from file planning to fresh and cached declarations',()=>{
    const guide={scope:'code/csharp',rules:[{event:-32,topic:'naming.structure'}],passages:[{id:'cs.22'},{id:'naming.1'}]}
    const File='Client/Hub.ProfileView.cs'
    const files=[File,'Plugins/External.cs','UI.prefab']
    const plan=design.focus(files,[],guide)
    assert.deepEqual(plan.names,[{file:File,tokens:['Hub','Profile','View']}])
    assert.ok(plan.compare.nameLayers)
    assert.deepEqual(plan.passages.map(p=>p.id),['cs.22','naming.1'])
    const declarations=[
        {File,Line:2,Owner:'Profile',Name:'_userName'},
        {File,Line:3,Owner:'Profile',Name:'OnUserNameChanged'},
        {File,Line:6,Owner:'Account',Name:'Username'},
        {File:files[1],Line:7,Owner:'External',Name:'VendorProperty'}
    ]
    const required=design.obligations(plan,{evidence:{declarations}})
    assert.deepEqual(required,design.obligations(plan,{declarations,guarantees:[]}))
    assert.deepEqual(required['contract#names#0'].tokens,['User','Name','On','Changed'])
    assert.deepEqual(required['contract#names#1'].tokens,['Username'])
    assert.equal(required['contract#names#2'],undefined)
    for(const input of [{...guide,scope:'code/csharp,unity/library'},{...guide,rules:[]}]){
        const other=design.focus(files,[],input)
        assert.equal(other.names,undefined)
        assert.deepEqual(design.obligations(other,{declarations}),{})
    }
})

test('only applicable first-party contracts follow planned files and later additions',()=>{
    const plan=(files,scope)=>Object.keys(design.focus(files,[],{scope,rules:[],passages:[]}).compare)
    assert.deepEqual(plan(['Entity/TileManager.cs']),['recordRefresh'])
    assert.deepEqual(plan(['Client/DeviceIdentity.cs']),['identityLocation','identityCommit'])
    assert.deepEqual(plan(['Server/Hub.Net.cs']),['responseSuccess'])
    assert.deepEqual(plan(['Server/Hub.Handler.Login.cs']),[])
    assert.deepEqual(plan(['Program.cs','Assets/Tools/Export.cs','AssignIndex.cs','LogOnce.cs']),[])
    assert.deepEqual(plan(['Client/SignInCommand.cs']),['identityLocation','identityCommit'])
    assert.deepEqual(plan(['Packages/X/DeviceId.cs','Plugins/DataManager.cs']),[])
    assert.deepEqual(plan(['Entity/UserManager.cs','DeviceId.cs','ResponseBuilder.cs'],'code/csharp,unity/library'),[])
})
