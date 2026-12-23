'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {parse}=require('../skills/oojjrs-guidelines/scripts/Prefab-Yaml.cjs')
const {inspect,checks,enforce}=require('../skills/oojjrs-guidelines/scripts/Trace-Prefabs.cjs')

test('Unity rows retain signed file IDs, nested additions, overrides and active listeners',()=>{
    const doc=parse(`--- !u!224 &-9007199254740999
RectTransform:
  m_GameObject: {fileID: 1}
--- !u!1001 &88
PrefabInstance:
  m_Modification:
    m_TransformParent: {fileID: -9007199254740999}
    m_Modifications:
    - target: {fileID: -3}
      propertyPath: _slot
      objectReference: {fileID: -2}
    m_RemovedComponents:
    - {fileID: -10}
    m_AddedComponents:
    - targetCorrespondingSourceObject: {fileID: 99}
      addedObject: {fileID: 6}
  m_SourcePrefab: {fileID: 100100000, guid: 0123456789abcdef0123456789abcdef,
    type: 3}
--- !u!114 &6
MonoBehaviour:
  m_GameObject: {fileID: 21}
  m_Script: {fileID: 11500000, guid: fedcba9876543210fedcba9876543210, type: 3}
  _view: {fileID: -9007199254740999}
  _event:
    m_PersistentCalls:
      m_Calls:
      - m_Target: {fileID: 6}
        m_MethodName: Refresh
        m_CallState: 2
      - m_Target: {fileID: 6}
        m_MethodName: Off
        m_CallState: 0`)
    assert.equal(doc.instances[0].parent,'-9007199254740999')
    assert.deepEqual(doc.instances[0].removed,['-10'])
    assert.equal(doc.instances[0].overrides[0].ref,'-2')
    assert.deepEqual(doc.instances[0].added,[{id:'6',target:'99'}])
    assert.equal(doc.scripts[0].fields[0].ref,doc.rects[0])
    assert.deepEqual(doc.scripts[0].events.map(e=>e.method),['Refresh'])
    const index={targets:new Set(['Panel.cs']),scripts:new Map([[doc.scripts[0].guid,'Panel.cs']]),
        assets:new Map(),docs:new Map([['Panel.prefab',doc]]),marked:['Panel.prefab']}
    const field={Name:'_panel',Type:'UnityEngine.RectTransform',Line:10,Changed:true,Former:[]}
    const inspectField=()=>inspect(index,[{File:'Panel.cs',Fields:[field],Methods:[]}])
    assert.equal(inspectField().checks[0].saved,'_view')
    field.Former=['_view']
    assert.deepEqual(inspectField().checks,[])
    field.Former=[]
    field.Changed=false
    assert.deepEqual(inspectField().checks,[])
})

function input(){
    const types=['List','Switch','Radio','Button','Apply','Bridge']
    const signal={Type:'Display',Name:'Changed'}
    const component=(name,go)=>({id:String(types.indexOf(name)+1),guid:name,go,fields:[],events:[]})
    const panel=[component('List','11'),component('Switch','11')]
    panel[0].fields=[{name:'_prefab',ref:'3',guid:'row',line:99}]
    const row=[component('Radio','20'),component('Button','21'),component('Apply','21'),component('Bridge','21')]
    const doc=scripts=>({scripts,parents:{21:'20'},instances:[],rects:[]})
    const index={targets:new Set(['List.cs']),scripts:new Map(types.map(t=>[t,t+'.cs'])),
        assets:new Map([['row','Row.prefab']]),marked:['List.prefab'],
        docs:new Map([['List.prefab',doc(panel)],['Row.prefab',doc(row)]])}
    const facts=types.map(Type=>({Type,File:Type+'.cs',Methods:[],Fields:[]}))
    function add(i,Name,options){
        facts[i].Methods.push({Name,Calls:[],Collects:[],Events:[],Listens:[],...options})
    }
    add(0,'Enable',{Listens:[signal]})
    const refresh={Type:'Switch',Name:'Set',Code:'Set(index)',Scope:'self',Changed:true}
    add(0,'OnUpdate',{Calls:[refresh]})
    add(2,'Select',{Calls:[{...refresh,Scope:'parent',Changed:false}]})
    add(3,'Awake',{Collects:['Button.Callback']})
    add(3,'Click',{Calls:[{Type:'Button.Callback',Name:'Click'}]})
    add(4,'Click',{Contract:'Button.Callback',Events:[signal]})
    add(5,'Click',{Contract:'Button.Callback',Calls:[{Name:'Select',Type:'Radio',Scope:'parent',Code:'radio.Select()'}]})
    return {index,facts,row,refresh}
}

test('only calls on the same dispatcher, signal and receiver create a repeat check',()=>{
    const {index,facts,row,refresh}=input()
    const run=()=>inspect(index,facts).checks
    assert.equal(run()[0].kind,'repeat')
    row[3].go='24'
    assert.deepEqual(run(),[])
    row[3].go='21'
    refresh.Changed=false
    assert.deepEqual(run(),[])
    refresh.Changed=true
    facts[0].Methods[0].Listens=[{Type:'Another',Name:'Changed'}]
    assert.deepEqual(run(),[])
})

test('a missing or unsupported dismissal does not pass a confirmed prefab conflict',()=>{
    const {index,facts}=input()
    const trace={prefabs:inspect(index,facts)}
    const key=Object.keys(checks(trace))[0]
    const run=answer=>{
        const output=[]
        const resolutions={[key]:answer}
        enforce({trace},resolutions,output,new Set(),()=>false)
        return output
    }
    assert.match(run(undefined)[0],/radio\.Select/)
    assert.equal(run({result:'false_positive',reason:'same name'}).length,1)
})
