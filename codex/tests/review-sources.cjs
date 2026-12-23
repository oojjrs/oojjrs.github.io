'use strict'
const assert=require('node:assert/strict')
const {test}=require('node:test')
const {createHash}=require('node:crypto')
const fs=require('node:fs')
const path=require('node:path')
const {context,options,manifest,outline}=require('../skills/oojjrs-guidelines/scripts/Review-Sources.cjs')
const {lookupSource,audit,missing}=require('../skills/oojjrs-guidelines/scripts/Review-Lookup.cjs')

function setup(t){
    const trash=path.resolve('$Trash')
    fs.mkdirSync(trash,{recursive:true})
    const root=fs.realpathSync(fs.mkdtempSync(path.join(trash,'review-sources-')))
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
    const files=new Map()
    function put(file,content){
        fs.writeFileSync(path.join(root,file),content)
        files.set(file,createHash('sha256').update(content).digest('hex'))
    }
    return {root,files,put}
}

test('Windows review requests shell-free access without changing other platforms',()=>{
    assert.deepEqual(options('win32').flags,['--disable','shell_tool','--disable','unified_exec'])
    assert.deepEqual(options('linux').flags,[])
})

test('only traced and verified sources supplement the diff, including partially edited files',t=>{
    const snapshot=setup(t)
    const caller='class Caller { string Text => "가"; }'
    snapshot.put('New.cs','class New {}')
    snapshot.put('Caller [1].cs',Buffer.from('\uFEFF'+caller))
    snapshot.put('Existing.cs','class Existing {}')
    snapshot.put('Unrelated.cs','class Unrelated {}')
    const targets={'New.cs':[[1,2147483647]],'Existing.cs':[[1,2]]}
    const files=['New.cs','Caller [1].cs','Existing.cs']
    assert.deepEqual(context(snapshot,files,targets),[
        {file:'Caller [1].cs',source:caller},{file:'Existing.cs',source:'class Existing {}'}
    ])
    fs.writeFileSync(path.join(snapshot.root,'Caller [1].cs'),'changed')
    assert.throws(()=>context(snapshot,files,targets),/Trace source changed/)
})

test('out-of-scope and missing files never become evidence',t=>{
    const snapshot=setup(t)
    snapshot.files.set('../Elsewhere.cs','bad')
    snapshot.files.set('Absent.cs','bad')
    snapshot.put('Other.txt','x')
    assert.throws(()=>context(snapshot,['../Elsewhere.cs'],{}),/Invalid trace source/)
    assert.throws(()=>context(snapshot,['Unknown.cs'],{}),/Unknown trace source/)
    assert.throws(()=>context(snapshot,['Other.txt'],{}),/Unknown trace source/)
    assert.throws(()=>context(snapshot,['Absent.cs'],{}),/ENOENT/)
})

test('the supplemental byte limit marks omissions without truncating or skipping later small sources',t=>{
    const snapshot=setup(t)
    snapshot.put('Large.cs','a'.repeat(32769))
    snapshot.put('Medium.cs','a'.repeat(32766))
    snapshot.put('Unicode.cs','가')
    snapshot.put('Small.cs','xy')
    const result=context(snapshot,[...snapshot.files.keys()],{})
    assert.deepEqual(result[0],{file:'Large.cs',partial:true})
    assert.equal(result[1].source.length,32766)
    assert.deepEqual(result[2],{file:'Unicode.cs',partial:true})
    assert.deepEqual(result[3],{file:'Small.cs',source:'xy'})
})

test('on-demand reads reach checks beyond the initial budget and stay inside the compiled source set',t=>{
    const snapshot=setup(t)
    const file='Large [1].cs'
    snapshot.put(file,'a'.repeat(33000)+'\r\ntry { Work(); }\r\ncatch { return; }')
    snapshot.put('Uncompiled.cs','Work()')
    snapshot.put('Data.txt','Work()')
    snapshot.unity={units:[{Files:[file]}]}
    const scope=manifest(snapshot)
    const reviewed={root:scope.root,files:new Map(scope.files)}
    assert.deepEqual(JSON.parse(lookupSource(reviewed,'find_source',{query:'Work()'})),{matches:[{file,line:2}]})
    const read=file=>lookupSource(reviewed,'read_source',{file,startLine:2,endLine:3})
    assert.equal(read(file),'2 try { Work(); }\n3 catch { return; }\n')
    for(const name of ['Uncompiled.cs','Data.txt','../'+file,path.resolve(snapshot.root,file)])
        assert.throws(()=>read(name),/Unknown trace source/)
    fs.writeFileSync(path.join(snapshot.root,file),'changed')
    assert.throws(()=>read(file),/Trace source changed/)
    assert.throws(()=>lookupSource(reviewed,'find_source',{query:'changed'}),/Trace source changed/)
})

test('search and source pages continue without skipping lines',t=>{
    const snapshot=setup(t)
    const file='Caller.cs'
    snapshot.put(file,'가\n'.repeat(161))
    const page=JSON.parse(lookupSource(snapshot,'find_source',{query:'가'}))
    assert.equal(page.nextOffset,40)
    const next=JSON.parse(lookupSource(snapshot,'find_source',{query:'가',offset:page.nextOffset}))
    assert.equal(next.matches[0].line,41)
    const read=startLine=>lookupSource(snapshot,'read_source',{file,startLine,endLine:161})
    assert.match(read(1),/160 가\n$/)
    assert.equal(read(161),'161 가\n')
    assert.throws(()=>read(0),/Invalid line range/)
    assert.throws(()=>read(162),/Invalid line range/)
})

test('only completed reads covering the actual omitted call sites can verify a new trace',()=>{
    const file='Caller.cs'
    const graph={methods:{a:{File:file,Line:10,Body:'try {\r\n    Run();\r\n} catch {}'}},sites:[{Caller:'a',Line:11}]}
    outline(graph,[{file,partial:true}])
    assert.deepEqual(graph.methods.a,{File:file,Line:10,EndLine:12})
    const item={type:'mcp_tool_call',id:'one',server:'review_support',tool:'read_source',arguments:{file,startLine:10,endLine:12}}
    const start={type:'item.started',item}
    const complete=value=>({type:'item.completed',item:{...item,status:'completed',result:{content:[{type:'text',text:value}]}}})
    assert.throws(()=>audit([start]),/Incomplete/)
    assert.throws(()=>audit([{type:'item.completed',item:{...item,server:'other'}}]),/Unexpected/)
    assert.deepEqual(missing(graph,[]),['Caller.cs#11'])
    assert.deepEqual(missing(graph,audit([start,complete('10 try {\n')])),['Caller.cs#11'])
    assert.deepEqual(missing(graph,audit([start,complete('10 try {\n11     Run();\n12 } catch {}\n')])),[])
    assert.deepEqual(missing(undefined,[]),[])
})

const {verdict}=require('../skills/oojjrs-guidelines/scripts/Review-Code.cjs')
const traceCalls=require('../skills/oojjrs-guidelines/scripts/Trace-Calls.cjs')
const {resolveUnity}=require('../skills/oojjrs-guidelines/scripts/Unity-Trace.cjs')

function traceProperty(t,source){
    const {root,files,put}=setup(t)
    put('Entry.cs',source)
    const dir=path.join(root,'$Trash','review')
    fs.mkdirSync(dir,{recursive:true})
    const data={files:Object.fromEntries(files),analysis:{'Entry.cs':{}},guide:{scope:'code/csharp'}}
    return traceCalls.prepare(dir,root,path.join(dir,'round'),data)
}

test('auto accessors without direct references stay visible beside real reads and writes',t=>{
    const trace=traceProperty(t,`
class Entry {
    static int Incoming { get; set; }
    static int Outgoing { get; set; }
    static void Main() { Outgoing = Incoming; }
}`)
    const checks=Object.values(traceCalls.required(trace))
    const unused=checks.filter(check=>check.unreferencedAutoAccessor)
    assert.deepEqual(unused.map(check=>check.method).sort(),['Entry.Incoming.set','Entry.Outgoing.get'])
    for(const check of unused)
        assert.deepEqual(trace.evidence.paths[check.paths[0]].route,[])
    const used=checks.filter(check=>!check.unreferencedAutoAccessor&&!check.method.includes('Main'))
    assert.deepEqual(used.map(check=>check.method).sort(),['Entry.Incoming.get','Entry.Outgoing.set'])
    for(const check of used){
        const route=trace.evidence.paths[check.paths[0]].route
        assert.equal(route.length,1)
        const site=trace.evidence.sites[route[0]]
        assert.equal(trace.evidence.methods[site.Caller].Name,'Entry.Main()')
    }
})

test('an uncalled getter with executable code still blocks review',t=>{
    assert.throws(()=>traceProperty(t,`
class Entry {
    static int Value { get { return 1; } }
    static void Main() {}
}`),/Unresolved entry: Entry\.cs:3:/)
})

function sourceReview(){
    const evidence={unity:{sourceOnly:true},sourceTargets:{'Panel.cs':[[2,4]]},sites:[],paths:[],methods:{}}
    const trace={evidence}
    const required=traceCalls.required(trace)
    function resolve(decision,blockers,item,comment){
        const response={round:'r',decision,evidence:'Panel.cs:3',blockers,resolutions:{'source#0':item}}
        const answer=[JSON.stringify(response),...comment].join('\n')
        return verdict({thread:'t',answer,hash:'h',lookups:[]},'r',{trace,required,lookup:{}})
    }
    return {trace,required,resolve}
}

test('source review can pass without an editor response but cannot authorize cached caller guarantees',t=>{
    const {trace,required,resolve}=sourceReview()
    assert.deepEqual(required,{'source#0':{file:'Panel.cs',ranges:[[2,4]]}})
    const result=resolve('pass',[],{result:'reviewed',reason:'Panel.cs:3 양쪽 분기 모두 표시 전에 이름을 반영한다.'},[])
    assert.equal(result.decision,'pass')
    const {root}=setup(t)
    traceCalls.remember(root,trace,result)
    assert.equal(fs.existsSync(path.join(root,'trace-cache.sqlite')),false)
    assert.throws(()=>resolve('pass',[],undefined,[]),/Missing source judgment/)
    assert.throws(()=>resolve('pass',[],{result:'verified',reason:'ok'},[]),/Missing source judgment/)
})

test('a configuration-dependent issue stays separate from an independent actionable finding',()=>{
    const {resolve}=sourceReview()
    const reason='Panel.cs:3 ENABLE_INPUT에 따라 입력 검사가 달라진다.'
    const item={result:'unresolved',reason}
    const comment='- [P1] Panel.cs:4 이름 갱신 누락'
    const result=resolve('changes',[reason],item,[comment])
    assert.equal(result.decision,'changes')
    assert.deepEqual(result.deferred,[reason])
    assert.deepEqual(result.findings,[comment])
    assert.equal(resolve('blocked',[reason],item,[]).decision,'blocked')
    assert.equal(resolve('pass',[],item,[]).decision,'blocked')
    assert.equal(resolve('changes',[],{result:'reviewed',reason:'Panel.cs:4'},[comment]).decision,'changes')
})

test('unresolved caller evidence from a compiled trace still prevents approval',()=>{
    const trace={evidence:{incomplete:'unresolved dispatch',paths:[],sites:[],methods:{}}}
    const answer=JSON.stringify({round:'r',decision:'pass',evidence:'ok',blockers:[],resolutions:{}})
    const result=verdict({thread:'t',answer,hash:'h'},'r',{trace,required:{}})
    assert.equal(result.decision,'blocked')
    assert.match(result.deferred[0],/unresolved dispatch/)
})

test('an existing Unity cache directory without a compiler response still permits source review',t=>{
    const {root}=setup(t)
    const folder='Assets/Sources'
    const file=folder+'/Panel.cs'
    fs.mkdirSync(path.join(root,folder),{recursive:true})
    fs.mkdirSync(path.join(root,'Library/Bee/artifacts'),{recursive:true})
    fs.writeFileSync(path.join(root,file),'class Panel {}')
    fs.writeFileSync(path.join(root,folder,'App.asmdef'),'{"name":"App"}')
    fs.writeFileSync(path.join(root,folder,'App.asmdef.meta'),'guid: '+ 'a'.repeat(32))
    const read=name=>fs.readFileSync(path.join(root,name),'utf8')
    const inspect=()=>resolveUnity(root,'Assets',root,{name:'App'},read,null,[file],new Set([file]),'$Trash/cache')
    for(const resolved of [false,true]){
        if(resolved){
            fs.mkdirSync(path.join(root,'Library/PackageManager'))
            fs.writeFileSync(path.join(root,'Library/PackageManager/projectResolution.json'),'{}')
        }
        const result=inspect()
        assert.ok(result.context.sourceOnly)
        assert.deepEqual(result.units,[{Name:'App',Files:[file]}])
    }
})
