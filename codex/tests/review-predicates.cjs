'use strict'

const assert=require('node:assert/strict')
const {test}=require('node:test')
const {createHash}=require('node:crypto')
const fs=require('node:fs')
const path=require('node:path')
const trace=require('../skills/oojjrs-guidelines/scripts/Trace-Calls.cjs')

function scenario(t,source){
    const trash=path.resolve('$Trash')
    fs.mkdirSync(trash,{recursive:true})
    const root=fs.realpathSync(fs.mkdtempSync(path.join(trash,'review-predicates-')))
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
    const file='Entry.cs'
    fs.writeFileSync(path.join(root,file),source)
    const dir=path.join(root,'$Trash','review')
    fs.mkdirSync(dir,{recursive:true})
    const data={files:{[file]:createHash('sha256').update(source).digest('hex')},analysis:{[file]:{}},guide:{scope:'code/csharp'}}
    const result=trace.prepare(dir,root,path.join(dir,'round'),data,undefined,{inspectUncalled:true})
    const checks=Object.values(trace.required(result))
    const check=name=>checks.find(c=>c.method===name)
    return {root,result,check}
}

function noCache(root,result){
    trace.remember(root,result,{})
    assert.equal(fs.existsSync(path.join(root,'trace-cache.sqlite')),false)
}

test('primitive declarations and delegated Keeper calls retain source locations',t=>{
    const {result}=scenario(t,`
using Key = System.String;
record Turn(Key Actor, int Count);
class Round {
    public Turn Pick(string previous) => new Turn(previous, 1);
}
class TurnKeeper {
    private int? _index;
    public bool IsEmpty => _index == null;
    public Turn Play(Round round) => round.Pick("X");
    public void Clear() { _index = null; }
}
`)
    const {primitiveSlots,keeperOperations}=result.evidence
    assert.deepEqual(primitiveSlots.map(s=>[s.Name,s.Line]),[['Actor',3],['Count',3],['previous',5],['_index',8],['IsEmpty',9]])
    assert.deepEqual(keeperOperations.map(k=>k.Name),['IsEmpty','Play','Clear'])
    assert.deepEqual(keeperOperations[1].Calls,[{Line:10,Name:'Pick',Type:'Round',File:'Entry.cs',Start:5,End:5}])
})

test('private entity candidates are type declarations and direct writes are separate from calculation',t=>{
    const {result}=scenario(t,`
class AnswerSecret { public int Number { get; set; } }
class Answer { public AnswerSecret Secret { get; set; } }
class AnswerKeeper { public Answer Get(int id) => null; }
static class Hub {
    public static class Keeper {
        public static AnswerKeeper Answer { get; } = new();
    }
}
record PrizeSecret(int Quantity);
class Round {
    public PrizeSecret Prize { get; private set; }
    public void Store(PrizeSecret prize) { Prize = prize; }
    public void Compute(int value) { Prize = new PrizeSecret(value + 1); }
}
`)
    const {secretModels,writes}=result.evidence
    const answer=secretModels.find(m=>m.Name==='AnswerSecret')
    assert.deepEqual(answer.Entities,[{File:'Entry.cs',Line:3}])
    assert.equal(answer.Keepers[0].Line,4)
    assert.equal(answer.Access[0].Line,7)
    const prize=secretModels.find(m=>m.Name==='PrizeSecret')
    assert.equal(prize.Entity,'Prize')
    assert.deepEqual(prize.Entities,[])
    assert.deepEqual(prize.Keepers,[])
    assert.deepEqual(writes.map(w=>[w.Owner,w.Target,w.Input,w.Line]),[['Round','Prize','prize',13]])
})

test('review facts bind enum conversions and direct presentation to the actual symbols',t=>{
    const {result}=scenario(t,`
using System;
using SystemEnum = System.Enum;
enum Mode { One, Two }
static class Other { public static string Parse(string raw) => raw; }
static class Hub {
    public static class Ui {
        public static class Asker { public static void OpenOk(int id) {} }
        public static class Panel { public static Widget Entry { get; } = new(); }
        public static void Refresh() { Panel.Entry.SetActive(true); }
    }
    public static class Net {
        public static string Wire(Mode mode) => mode.ToString();
        public static string Create(string text) => Wire(SystemEnum.Parse<Mode>(text));
        public static void Receive(string text) {
            Other.Parse(text);
            SystemEnum.TryParse<Mode>(text, out _);
            SystemEnum.Parse<Mode>("One");
            Ui.Asker.OpenOk(1);
            Ui.Panel.Entry.SetActive(false);
        }
    }
}
class Widget { public void SetActive(bool open) {} }
class Entry { static void Main() { Hub.Net.Receive("One"); Hub.Net.Create("One"); Hub.Ui.Refresh(); } }
`)
    const {conversions,presentation}=result.evidence
    assert.equal(conversions.length,1)
    assert.match(conversions[0].Serialization,/Entry\.cs:/)
    assert.equal(presentation.length,2)
    assert.deepEqual(presentation.map(x=>x.Target),['Hub.Ui.Asker.OpenOk','Hub.Ui.Panel.Entry.SetActive'])
    assert.ok(presentation.every(x=>x.Owner.includes('Hub.Net.Receive')))
})

test('semantic names come from declarations, not references, comments or string contents',t=>{
    const {result}=scenario(t,`
using System;
record TileRecord(int RegionId);
class Tile {
    public TileRecord Record { get; private set; }
    public event Action<TileRecord> OnRecordChanged;
    public void SetRecord(TileRecord record) {
        Record = record;
        OnRecordChanged?.Invoke(record);
        Console.WriteLine("BogusName");
    }
}
class Entry { static void Main() { new Tile().SetRecord(new TileRecord(1)); } }
`.trimStart())
    const sites=result.evidence.declarations
    assert.deepEqual(sites.filter(s=>s.Owner==='Tile').map(s=>[s.Line,s.Name]),[
        [3,'Tile'],[4,'Record'],[5,'OnRecordChanged'],[6,'SetRecord'],[6,'record']
    ])
    assert.deepEqual(sites.filter(s=>s.Owner==='TileRecord').map(s=>s.Name),['TileRecord','RegionId'])
    assert.equal(sites.some(s=>s.Name==='BogusName'),false)
})

test('changed guard sites distinguish framework helpers from unrelated names and ordinary control flow',t=>{
    const {result}=scenario(t,`
using System;
using static System.ArgumentNullException;
using Range = System.ArgumentOutOfRangeException;
class Other { public static void ThrowIfNegative(int value) {} }
class Entry {
    public static void Check(string icon, int count) {
        ThrowIfNull(icon);
        Range.ThrowIfNegative(count);
        Other.ThrowIfNegative(count);
        if (icon.Length == 0) throw new ArgumentException();
        if (count == 0) return;
        if (count == 1) Console.WriteLine("ThrowIfNull(icon)");
    }
    static void Main() { Check("coin", 2); }
}
`.trimStart())
    const guards=result.evidence.guards
    assert.deepEqual(guards.map(g=>[g.Kind,g.Line]),[['ThrowIfNull',7],['ThrowIfNegative',8],['throw',10],['exit',11]])
    assert.ok(guards.every(g=>g.Declaration===6))
})

test('missing values have independent checks without treating a throw or plain read as a substitute',t=>{
    const {result}=scenario(t,`
using System;
class Entry {
    static int Count(int? value) => value ?? 0;
    static int Amount(int? value) => value.GetValueOrDefault();
    static string Label(string value) => value ?? string.Empty;
    static int Size(string value) => value is null ? 0 : value.Length;
    static int Read(int? value) {
        if (!value.HasValue) return 0;
        return value.Value;
    }
    static string Require(string value) => value ?? throw new ArgumentNullException();
    static int? Keep(string value) => value?.Length;
    static int Choose(bool next) => next ? 1 : 0;
    static void Main() {}
}
`.trimStart())
    const guards=result.evidence.guards
    assert.deepEqual(guards.filter(g=>g.Kind==='fallback').map(g=>g.Line),[3,4,5,6,8])
    assert.deepEqual(guards.filter(g=>g.Kind!=='fallback').map(g=>g.Kind),['throw'])
})

test('immediate LINQ method groups are conditional and logging argument reads keep their compile-time condition',t=>{
    const {root,result,check}=scenario(t,`
using System.Diagnostics;
using System.Linq;
class Entry {
    static bool Selected(int value) => value > 0;
    static int Code => 3;
    static void Main() {
        var values=new[]{ 1, 2 };
        values.FirstOrDefault(Selected);
        Trace.WriteLine($"code={Code}");
    }
}`)
    const {sites,paths}=result.evidence
    const callback=paths[check('Entry.Selected(int)').paths[0]]
    assert.match(sites[callback.route[0]].Call,/conditional synchronous callback via Enumerable.FirstOrDefault/)
    const getter=check('Entry.Code')
    const id=getter.paths[0]
    assert.deepEqual(sites[paths[id].route[0]].conditionalSymbols,[['TRACE']])
    assert.deepEqual(getter.conditionalSymbols[id],[[['TRACE']]])
    noCache(root,result)
})

test('a source-only entry keeps its own body and downstream uses distinct from reachable calls',t=>{
    const {root,result,check}=scenario(t,`
class Entry {
    static int Value => Read();
    static int Read() => 1;
    static void Main() { Read(); }
}`)
    const getter=check('Entry.Value')
    const child=check('Entry.Read()')
    assert.deepEqual(getter.noSourceCallers,[getter.changed])
    assert.deepEqual(child.noSourceCallers,[getter.changed])
    const {methods,paths}=result.evidence
    assert.equal(child.paths.length,2)
    assert.equal(child.paths.filter(i=>paths[i].noSourceCaller).length,1)
    assert.equal(paths[getter.paths[0]].noSourceCaller,getter.changed)
    assert.match(methods[getter.changed].Body,/Read\(/)
    noCache(root,result)
})

test('lazy and stored delegates cannot be mistaken for calls from the declaration site',t=>{
    assert.throws(()=>scenario(t,`
using System;
using System.Linq;
class Entry {
    static bool Pick(int n) => n > 0;
    static void Main() {
        Func<int,bool> predicate = Pick;
        var lazy = new[]{ 1, 2 }.Where(Pick);
    }
}`),/Indirect reference: Entry\.cs:7:.*Indirect reference: Entry\.cs:8:/)
})

test('known bound callbacks remain visible alongside unrelated unresolved calls without caching a guarantee',t=>{
    const {root,result}=scenario(t,`
using System;
using System.Linq;
class Filter { public bool Accept(int n) => n>0; }
class Entry {
    static bool Other(int n) => n>1;
    static void Main() {
        var filter=new Filter();
        new[]{ 1 }.Any(filter.Accept);
        Func<int,bool> later=Other;
    }
}`)
    assert.match(result.evidence.incomplete,/Indirect reference/)
    assert.ok(result.evidence.sites.some(site=>site.Call.startsWith('filter.Accept [conditional synchronous callback')))
    noCache(root,result)
})

test('a callback passed to an event is reviewed separately from the code that subscribes it',t=>{
    const {result}=scenario(t,`
using System;
class Listener {
    public static event Action Signal;
    public static void Bind(Action handler) { Signal += handler; }
    public static void Raise() { Signal?.Invoke(); }
}
class Entry {
    static void Observe() {}
    static void Main() {
        Listener.Bind(Observe);
        Listener.Raise();
    }
}`)
    const graph=trace.forReview(result,[], '')
    assert.equal(graph.subscriptions.length,1)
    const [link]=graph.subscriptions
    assert.match(graph.sites[link.handoff].Call,/Listener.Bind\(Observe\)/)
    assert.equal(graph.sites[link.registration].Call,'Signal += handler')
    assert.match(graph.sites[link.invocation].Call,/Signal\?\.Invoke\(\) .*possible subscription/)
    assert.equal(trace.required(result)['trace#event#0'].subscription,0)
    assert.ok(result.evidence.paths.some(p=>p.route.includes(link.invocation)))
    assert.ok(result.evidence.paths.every(p=>!p.route.includes(link.registration)))
})

test('all caller combinations survive beyond 128 paths, including the upstream checks',t=>{
    const source=[
        'class Entry {',
        '    static void Main() {',
        ...Array.from({length:12},(_,i)=>'        if (Allowed('+i+')) Forward();'),
        '    }',
        '    static bool Allowed(int n) => n != 3;',
        '    static void Forward() {',
        ...Array(12).fill('        Read();'),
        '    }',
        '    static void Read() {}',
        '}'
    ].join('\r\n')
    const {root,result,check}=scenario(t,source)
    const evidence=structuredClone(result.evidence)
    const diff='--- /dev/null\n+++ b/Entry.cs\n@@ -0,0 +1,32 @@\n+'+source.replaceAll('\n','\n+')+'\n'
    const compact=trace.forReview(result,[],diff)
    const group=check('Entry.Read()')
    const pairs=group.paths.map(i=>{
        const route=compact.paths[i].route
        assert.deepEqual(route,evidence.paths[i].route)
        const [first,last]=route.map(index=>compact.sites[index])
        assert.equal(compact.methods[first.Caller].Name,'Entry.Main()')
        assert.equal(first.Target,last.Caller)
        assert.equal(last.Target,group.changed)
        assert.equal(first.Call,undefined)
        return first.Line+'-'+last.Line
    })
    assert.equal(new Set(pairs).size,144)
    assert.equal(compact.methods[group.changed].Body,undefined)
    assert.equal(compact.methods[group.changed].EndLine,31)
    assert.ok(JSON.stringify(compact).length<JSON.stringify(evidence).length/2)
    assert.deepEqual(result.evidence,evidence)
    const absent=trace.forReview(result,[],diff.replace('Read() {}','Skip() {}'))
    assert.equal(absent.methods[group.changed].Body,'static void Read() {}')
    const resolutions=Object.fromEntries(Object.keys(trace.required(result)).map(key=>[key,{reason:'x'.repeat(140000)}]))
    trace.remember(root,result,{resolutions})
    assert.equal(fs.existsSync(path.join(root,'trace-cache.sqlite')),false)
})

test('compact reviewer evidence keeps conditional call annotations, local ownership and distinct boundaries',()=>{
    const id='normal/App.cs:1:0'
    const methods={[id]:{File:'App.cs',Line:1,Body:'Read()'}}
    const sites=[{Caller:id,Offset:0,End:6,Call:'Read() [conditional synchronous callback via Enumerable.Any]',conditionalSymbols:[['TRACE']]}]
    const boundary={Caller:id,Line:1,Target:'external',conditionalSymbols:[['DEBUG']]}
    const paths=[boundary,boundary,{...boundary,Line:2}].map(b=>({route:[0],boundaries:[b],noSourceCaller:id}))
    const owner={Type:'Service',Relation:'first',State:[],Effects:[{Line:1}],Truncated:false}
    const responsibilities=[owner,{...owner,Relation:'second'},{...owner,Truncated:true}].map(o=>({owners:[o]}))
    const evidence={methods,sites,paths,responsibilities}
    const compact=trace.forReview({evidence},[{file:'App.cs',source:'Read()'}])
    assert.deepEqual(compact.sites,sites)
    assert.deepEqual(compact.paths[0].boundaries,[boundary])
    assert.equal(compact.paths[1].boundariesFrom,0)
    assert.equal(compact.paths[1].noSourceCaller,id)
    assert.equal(compact.paths[2].boundaries[0].Line,2)
    assert.deepEqual(compact.responsibilities[1].owners[0],{Type:'Service',Relation:'second',detailsFrom:[0,0]})
    assert.equal(compact.responsibilities[2].owners[0].Truncated,true)
})

test('path explosion fails closed even when the underlying graph is small',t=>{
    const body=['class Entry {','static void Main() { F0(); }']
    for(let n=0;n<7;n++)body.push('static void F'+n+'() { '+('F'+(n+1)+'(); ').repeat(4)+'}')
    body.push('static void F7() {}','}')
    assert.throws(()=>scenario(t,body.join('\n')),/Caller traversal budget exceeded/)
})

test('a bound projection on either receiver runs through ToArray but cannot escape',t=>{
    const body=`
using System.Linq;
class Entry {
    static void Main() { new Entry().Run(); }
    int Map(int n) => n+1;
    void Run() { var result = new[]{ 1, 2 }.Select(Map).ToArray(); }
}`
    const {result,check}=scenario(t,body)
    const evidence=result.evidence
    const route=evidence.paths[check('Entry.Map(int)').paths[0]].route
    assert.match(evidence.sites[route.at(-1)].Call,/Map .*conditional synchronous callback via Enumerable.ToArray/)
    assert.throws(()=>scenario(t,body.replace('.ToArray()','')),/Indirect reference/)
    const other=body.replace('Select(Map)','Select(new Entry().Map)')
    const bound=scenario(t,other)
    const {sites,paths}=bound.result.evidence
    const path=paths[bound.check('Entry.Map(int)').paths[0]]
    assert.match(sites[path.route.at(-1)].Call,/new Entry\(\)\.Map .*conditional synchronous callback via Enumerable.ToArray/)
    assert.throws(()=>scenario(t,other.replace('.ToArray()','')),/Indirect reference/)
})
