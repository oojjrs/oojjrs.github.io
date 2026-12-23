'use strict'

const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const {after, before, test} = require('node:test')

const project = path.resolve(__dirname, '../skills/oojjrs-guidelines/scripts/CallTrace/CallTrace.csproj')
const trash = path.resolve('$Trash')
let work

function dotnet(args, input) {
    return execFileSync('dotnet', args, {
        cwd: work, windowsHide: true, timeout: 120000, encoding: 'utf8', input,
        env: {
            ...process.env, DOTNET_CLI_HOME: work, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1',
            DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE: 'true', DOTNET_GENERATE_ASPNET_CERTIFICATE: 'false'
        }
    })
}

before(() => {
    fs.mkdirSync(trash, {recursive: true})
    work = fs.mkdtempSync(path.join(trash, 'call-trace-'))
    dotnet(['build', project, '-c', 'Release', '--artifacts-path', work, '--disable-build-servers', '-p:NuGetAudit=false',
        '-p:ImportDirectoryBuildProps=false', '-p:ImportDirectoryBuildTargets=false'])
})

after(() => {
    if (work) fs.rmSync(work, {recursive: true, force: true})
})

function trace(source, changed) {
    const file = 'Fixture.cs'
    const lines = source.trim().split(/\r?\n/)
    const line = text => {
        const index = lines.findIndex(row => row.trim() === text)
        assert.notEqual(index, -1, text)
        assert.equal(lines.findLastIndex(row => row.trim() === text), index, text)
        return index + 1
    }
    fs.writeFileSync(path.join(work, file), lines.join('\r\n'))
    const Targets = {[file]: changed.map(text => [line(text), line(text)])}
    const input = JSON.stringify({Files: [file], Targets, Units: null, HasImplicitUsings: false})
    const {normal} = JSON.parse(dotnet(['bin/CallTrace/release/CallTrace.dll'], input))
    const declaration = id => {
        const method = normal.methods[id]
        assert.equal(method.File, file)
        return lines[method.Line - 1].trim()
    }
    assert.deepEqual(normal.targets.map(declaration).sort(), [...changed].sort())
    const edges = normal.edges.map(edge => [declaration(edge.Caller), lines[edge.Line - 1].trim(), declaration(edge.Target)])
    return {graph: normal, edges, entries: normal.entries.map(declaration), gaps: normal.gaps, line}
}

function checkGraph(source, changed, expected) {
    const {edges, entries, gaps} = trace(source, changed)
    assert.deepEqual(gaps, [])
    assert.deepEqual(entries, ['static void Main()'])
    assert.deepEqual(edges.sort(), expected.sort())
}

test('inherited caller reaches an abstract override without matching siblings or hidden methods', () => {
    const read = 'public override int Read() => 1;'
    const execute = 'public int Execute() => Read();'
    checkGraph(`
abstract class Source {
    public abstract int Read();
    public int Execute() => Read();
}
class Branch : Source {
    public override int Read() => 1;
}
sealed class Sibling : Source {
    public override int Read() => 2;
}
sealed class Hidden : Branch {
    public new int Read() => 3;
}
sealed class Unrelated {
    public int Read() => 4;
}
class Entry {
    static void Main()
    {
        Source source = new Branch();
        source.Execute();
        new Sibling().Read();
        new Hidden().Read();
        new Unrelated().Read();
    }
}`, [read], [
        ['static void Main()', 'source.Execute();', execute],
        [execute, execute, read]
    ])
})

test('a base call reaches the virtual body exactly once without re-entering the override', () => {
    const parent = 'public virtual void Run() {}'
    const child = 'public override void Run() => base.Run();'
    checkGraph(`
class Parent {
    public virtual void Run() {}
}
sealed class Child : Parent {
    public override void Run() => base.Run();
}
class Entry {
    static void Main()
    {
        new Child().Run();
    }
}`, [parent, child], [
        ['static void Main()', 'new Child().Run();', child],
        [child, child, parent]
    ])
})

test('explicit interface calls distinguish reads, writes and read-modify-write sites', () => {
    const callback = 'void IListener.Notify() {}'
    const get = 'get => count;'
    const set = 'set => count = value;'
    const caller = 'static void Send(IListener listener)'
    checkGraph(`
interface IListener {
    void Notify();
    int Count { get; set; }
}
sealed class Listener : IListener {
    int count;
    void IListener.Notify() {}
    int IListener.Count {
        get => count;
        set => count = value;
    }
}
class Entry {
    static void Main()
    {
        Send(new Listener());
    }
    static void Send(IListener listener)
    {
        listener.Notify();
        int saved = listener.Count;
        listener.Count = saved;
        listener.Count++;
    }
}`, [callback, get, set], [
        ['static void Main()', 'Send(new Listener());', caller],
        [caller, 'listener.Notify();', callback],
        [caller, 'int saved = listener.Count;', get],
        [caller, 'listener.Count = saved;', set],
        [caller, 'listener.Count++;', get],
        [caller, 'listener.Count++;', set]
    ])
})

test('dynamic dispatch blocks tracing at the unresolved call site', () => {
    const {edges, gaps, line} = trace(`
class Listener {
    public virtual void Notify() {}
}
class Entry {
    static void Main()
    {
        dynamic listener = new Listener();
        listener.Notify();
    }
}`, ['public virtual void Notify() {}'])
    const site = 'Fixture.cs:' + line('listener.Notify();') + ':'
    assert.ok(gaps.some(gap => gap.includes(site)), JSON.stringify(gaps))
    assert.deepEqual(edges, [])
})

test('immediate enumeration and a possible event subscription retain the actual call sites', () => {
    const source = `
using System;
using System.Linq;
class View {
    public View(int value) {}
    static event Action Changed;
    static void Observe() {}
    static void Select() { Changed?.Invoke(); }
    static void Main()
    {
        Changed += Observe;
        var views = new[] { 1 }.Select(x => new View(x)).ToArray();
        Select();
        Changed -= Observe;
    }
}`
    const ctor='public View(int value) {}'
    const observer='static void Observe() {}'
    const select='static void Select() { Changed?.Invoke(); }'
    checkGraph(source,[ctor,observer],[
        ['static void Main()', 'var views = new[] { 1 }.Select(x => new View(x)).ToArray();', ctor],
        ['static void Main()', 'Select();', select],
        [select, select, observer]
    ])
    const deferred=trace(source.replace('.ToArray()', ''),[ctor])
    assert.ok(deferred.gaps.some(gap=>gap.startsWith('Indirect reference:')))
})

test('immediate predicates trace to their consumer including short circuits and nested lambdas', () => {
    const read='static bool Read(int x) => x != 0;'
    const main='static void Main()'
    const source=`
using System.Collections.Generic;
using System.Linq;
class State {
    static bool Read(int x) => x != 0;
    static void Main()
    {
        var data = new List<int> { 0, 1 };
        data.Any(x => Read(x));
        Enumerable.All(data, x => Read(x));
        data.Where(x => Read(x)).ToList();
        data.ForEach(x => { Read(x); });
        data.Any(x => data.Any(y => Read(y + x)));
    }
}`
    const calls=source.split('\n').map(s=>s.trim()).filter(s=>s.includes('=>')&&!s.includes('static'))
    const {graph,gaps,edges}=trace(source,[read])
    assert.deepEqual(gaps,[])
    assert.deepEqual(edges.sort(),calls.map(s=>[main,s,read]).sort())
    assert.ok(graph.edges.every(e=>e.Call.includes('conditional synchronous callback')))
    assert.ok(graph.edges.some(e=>e.Call.includes('Enumerable.Any inside Enumerable.Any')))
})

test('stored, asynchronous, lazy and lookalike lambdas do not inherit caller guarantees', () => {
    const read='static bool Read(int x) => x != 0;'
    const source=`
using System;
using System.Linq;
class State {
    static bool Read(int x) => x != 0;
    static void Any(Func<int,bool> fn) {}
    static void Main()
    {
        var data = new[] { 0, 1 };
        var lazy = data.Where(x => data.Any(y => Read(x + y)));
        Func<int,bool> saved = x => Read(x);
        Any(x => Read(x));
        Array.ForEach(data, async x => { await System.Threading.Tasks.Task.Yield(); Read(x); });
    }
}`
    const {edges,gaps}=trace(source,[read])
    assert.deepEqual(edges,[])
    assert.equal(gaps.filter(g=>g.startsWith('Indirect reference:')).length,4)
})

test('collection checks follow member assignments and clear-refill independently of local snapshots', () => {
    const update='static void Sync(List<object> input)'
    const {graph,gaps}=trace(`
using System.Collections.Generic;
class State {
    static Dictionary<int,object> cache = new();
    static List<object> items = new();
    static string label;
    static void Main() { Sync(new List<object>()); }
    static void Sync(List<object> input)
    {
        var next = new Dictionary<int,object>();
        var temp = input;
        temp = new List<object>();
        cache = next;
        items.Clear();
        items.AddRange(input);
        label = "test";
    }
}`,[update])
    assert.deepEqual(gaps,[])
    assert.deepEqual(graph.collections.map(c=>[c.Owner,c.Operation]),[['State.cache','assign'],['State.items','clear and refill']])
})

test('outgoing consumers follow forwarding, enumeration, indexed storage and reuse across files', () => {
    const files=['Owner.cs','Consumer.cs']
    fs.writeFileSync(path.join(work,files[0]),`using System.Collections.Generic;
class Owner {
    static List<object> storage;
    public static IEnumerable<object> Items => storage;
    public static void Replace(List<object> input) { storage = input; }
    static void Main() { Replace(new List<object>()); Consumer.Show(Items); }
}`)
    fs.writeFileSync(path.join(work,files[1]),`using System.Collections.Generic;
using System.Linq;
class Consumer {
    static Dictionary<object,object> retained = new();
    static List<object> added = new();
    public static void Show(IEnumerable<object> values) { Show(values, true); }
    static void Show(IEnumerable<object> values, bool use) {
        added.AddRange(values.Except(retained.Keys));
        foreach (var value in added) Save(value);
    }
    static void Save(object item) { retained[item] = item; }
}
class Unrelated {
    static object storage;
    static object Items => storage;
}`)
    const input={Files:files,Targets:{'Owner.cs':[[5,5]]},Units:null,HasImplicitUsings:false}
    for(const SourceOnly of [false,true]){
        const {normal}=JSON.parse(dotnet(['bin/CallTrace/release/CallTrace.dll'],JSON.stringify({...input,SourceOnly})))
        const {links,truncated}=normal.consumers
        assert.equal(truncated,false)
        const route=(line,action,from,to)=>assert.ok(links.some(l=>l.Line===line&&l.Action===action&&l.From.includes(from)&&l.To?.includes(to)),JSON.stringify(links))
        route(4,'return','Owner.storage','Owner.Items')
        route(6,'pass','Owner.Items','Consumer.Show')
        route(6,'pass','Consumer.Show','bool)/values')
        route(8,'store via AddRange','/values','Consumer.added')
        route(9,'enumerate','Consumer.added','/value')
        route(9,'pass','/value','Consumer.Save')
        route(11,'indexed store','/item','Consumer.retained')
        route(8,'store via AddRange','Consumer.retained','Consumer.added')
        assert.ok(!JSON.stringify(links).includes('Unrelated'))
        assert.ok(links.some(l=>l.File==='Consumer.cs'&&l.Line===8&&l.Candidate))
    }
})

test('a compiled consumer passes a returned collection into a separate retaining assembly', () => {
    const runtime=dotnet(['--list-runtimes']).split(/\r?\n/).map(r=>r.match(/^Microsoft\.NETCore\.App (10\.\S+) \[([^\]]+)\]/)).find(Boolean)
    assert.ok(runtime)
    const refs=['System.Private.CoreLib.dll','System.Runtime.dll','System.Collections.dll'].map(name=>path.join(runtime[2],runtime[1],name))
    const files=['Binding.cs','Producer.cs']
    fs.writeFileSync(path.join(work,files[0]),`using System.Collections.Generic;
public class Binding {
    static List<object> rows = new();
    public static void Bind(IEnumerable<object> entries) { rows.AddRange(entries); }
}`)
    fs.writeFileSync(path.join(work,files[1]),`using System.Collections.Generic;
public class Producer {
    static List<object> data;
    static IEnumerable<object> Exposed => data;
    static void Init(List<object> values) { data = values; }
    void Render() { Binding.Bind(Exposed); }
}`)
    const input={Files:files,Targets:{'Producer.cs':[[5,5]]},Units:[
        {Name:'Binding',Files:['Binding.cs'],References:refs,Dependencies:[],Defines:[]},
        {Name:'App',Files:['Producer.cs'],References:refs,Dependencies:['Binding'],Defines:[]}
    ]}
    for(const graph of Object.values(JSON.parse(dotnet(['bin/CallTrace/release/CallTrace.dll'],JSON.stringify(input))))){
        assert.deepEqual(graph.gaps,[])
        const {links}=graph.consumers
        assert.ok(links.some(l=>l.File==='Producer.cs'&&l.To?.includes('Binding.Bind')&&!l.Candidate),JSON.stringify(links))
        assert.ok(links.some(l=>l.File==='Binding.cs'&&l.To==='Binding.rows'),JSON.stringify(links))
    }
})

test('responsibility preview discovers the existing owner and its callers before the target exists', () => {
    const target='Menu.Notice.cs'
    const file='Coordinator.cs'
    fs.writeFileSync(path.join(work,file),`class Coordinator {
    static Coordinator Active { get; set; }
    void Start() {
        if (Active != null) Active.Close();
        Active = this;
        StartTimer(Settings.Notice.Delay);
    }
    void Close() { Active = null; }
    void StartTimer(int delay) {}
}
class Page { void Show() { Menu.Notice.Open(); } }
class Settings { public class Notice { public static int Delay => 4; } }`)
    const input={Files:[file],Targets:{[target]:[[1,1000]]},Units:null,HasImplicitUsings:false,SourceOnly:true,Preview:true}
    const {normal}=JSON.parse(dotnet(['bin/CallTrace/release/CallTrace.dll'],JSON.stringify(input)))
    const [check]=normal.responsibilities
    assert.equal(check.file,target)
    assert.equal(check.callers[0].Line,11)
    assert.match(check.callers[0].Code,/Menu\.Notice\.Open\(\)/)
    const owner=check.owners.find(o=>o.Type==='Coordinator')
    assert.equal(owner.State[0].Line,2)
    assert.ok(owner.Effects.some(e=>e.Line===4 && e.Code.includes('Active.Close()')))
    assert.ok(owner.Effects.some(e=>e.Line===5))
    assert.match(owner.Relation,/candidate/)
})

test('ownership follows typed members and implementations across partial classes without similar name guesses', () => {
    const files=['Vendor.cs','Expire.cs','Store.cs']
    fs.writeFileSync(path.join(work,files[0]),`interface ILease { void Release(); }
partial class Rental : ILease {
    static Rental active;
    public void Release() { active = null; }
}
class StoreHelper { void Remove() { System.Console.WriteLine(1); } }`)
    fs.writeFileSync(path.join(work,files[1]),`partial class Rental {
    void Start() { active?.Release(); active = this; }
}`)
    fs.writeFileSync(path.join(work,files[2]),`class Store {
    static ILease lease;
    public static void Clear() { lease.Release(); }
    static void Main() { Clear(); }
}`)
    for(const [Preview,SourceOnly] of [[true,true],[false,true],[false,false]]){
        const input={Files:files,Targets:{'Store.cs':[[3,3]]},Units:null,HasImplicitUsings:false,Preview,SourceOnly}
        const {normal}=JSON.parse(dotnet(['bin/CallTrace/release/CallTrace.dll'],JSON.stringify(input)))
        const [check]=normal.responsibilities
        const owner=check.owners.find(o=>o.Type==='Rental')
        assert.ok(owner.State.some(s=>s.File==='Vendor.cs'&&s.Line===3))
        assert.ok(owner.Effects.some(s=>s.File==='Expire.cs'&&s.Line===2))
        if(!Preview)assert.ok(check.owners.every(o=>o.Type!=='StoreHelper'))
    }
})

test('bound predicates keep the other receiver and the selected overload in both directions', () => {
    const predicate = 'public bool Test(int n) => Positive(n);'
    const caller = 'static int Pick(int[] values, Filter filter) => values.FirstOrDefault(filter.Test);'
    const source = `
using System.Linq;
class Filter {
    public bool Test(string text) => false;
    ${predicate}
    static bool Positive(int n) => n > 0;
}
class App {
    ${caller}
    static void Main() { Pick(new[] { 1 }, new Filter()); }
}`
    const {graph,gaps} = trace(source,[caller,predicate])
    assert.deepEqual(gaps,[])
    const direct = graph.edges.find(e=>e.Call.startsWith('filter.Test '))
    assert.equal(direct.Current,false)
    assert.match(direct.Call,/conditional synchronous callback via Enumerable.FirstOrDefault/)
    assert.deepEqual(graph.calls.map(e=>graph.methods[e.Target].Name),['Filter.Test(int)','Filter.Positive(int)'])
    assert.equal(graph.calls[0].Target,direct.Target)
})

test('a deferred selector follows explicit dispatch only when its enumeration is visible', () => {
    const query = 'static IEnumerable<int> Query(int[] values, IScore score) => values.OrderBy(score.Read).Take(2);'
    const source = `
using System.Collections.Generic;
using System.Linq;
interface IScore {
    int Read(int n);
    int Read(string text);
}
class Score : IScore {
    int IScore.Read(string text) => 0;
    int IScore.Read(int n) => Value(n);
    int Value(int n) => n;
}
class App {
    ${query}
    static void Main()
    {
        var score = new Score();
        var result = Query(new[] { 1 }, score).ToArray();
        foreach (var item in Query(result, score)) {}
    }
}`
    const {graph,gaps} = trace(source,[query])
    assert.deepEqual(gaps,[])
    assert.deepEqual(graph.calls.map(e=>graph.methods[e.Target].Name),['Score.IScore.Read(int)','Score.Value(int)'])
    assert.match(graph.calls[0].Call,/score.Read .*deferred callback during enumeration of Query via Enumerable.ToArray at Fixture.cs:.*foreach at Fixture.cs:/)
    const escaped = trace(source.replace('.ToArray();',';').replace('Query(result, score)','Query(new[] { 1 }, score)'),[query])
    assert.ok(escaped.gaps.some(gap=>gap.startsWith('Unresolved LINQ callback:')))
    assert.deepEqual(escaped.graph.calls,[])
})

test('a property exposing a bound filter needs an actual consumer', () => {
    const property = 'IEnumerable<int> Matches => values.Where(filter.Check);'
    const source = `
using System.Collections.Generic;
using System.Linq;
class Filter { public bool Check(int n) => n > 0; }
class App {
    int[] values;
    Filter filter;
    ${property}
    bool Use() => Matches.Any();
}`
    const {graph,gaps} = trace(source,[property])
    assert.deepEqual(gaps,[])
    assert.match(graph.calls[0].Call,/enumeration of Matches via Enumerable.Any/)
    const unused = trace(source.replace('bool Use() => Matches.Any();',''),[property])
    assert.ok(unused.gaps.some(gap=>gap.startsWith('Unresolved LINQ callback:')))
})

test('event handlers run at the matching raise, separately from the registering caller', () => {
    const done = 'static void Done(int n) {}'
    const refused = 'static void Refused() {}'
    const source = `
using System;
class Job {
    public event Action<int> Success;
    public event Action Failure;
    public void Register(Action<int> value, Action error)
    {
        Failure += error;
        Success += value;
    }
    public void Complete(int n) { Success?.Invoke(n); }
    public void Stop() { Failure.Invoke(); }
}
class Unrelated {
    public event Action<int> Success;
    public void Complete(int n) { Success?.Invoke(n); }
}
class App {
    ${done}
    ${refused}
    static void Done(string text) {}
    static void Start(Job job) { job.Register(Done, Refused); }
}`
    const {graph, gaps} = trace(source,[done,refused])
    assert.deepEqual(gaps,[])
    const name = key => graph.methods[key].Name
    assert.deepEqual(graph.subscriptions.map(s=>[
        name(s.Handoff.Caller),name(s.Handoff.Target),s.Parameter,s.Registration.Call,
        s.Event,name(s.Invocation.Caller),name(s.Invocation.Target)
    ]).sort(),[
        ['App.Start(Job)','Job.Register(System.Action<int>, System.Action)','error','Failure += error','Job.Failure','Job.Stop()','App.Refused()'],
        ['App.Start(Job)','Job.Register(System.Action<int>, System.Action)','value','Success += value','Job.Success','Job.Complete(int)','App.Done(int)']
    ])
    assert.deepEqual(graph.edges.map(e=>name(e.Caller)).sort(),['Job.Complete(int)','Job.Stop()'])
    assert.ok(graph.edges.every(e=>e.Call.includes('possible subscription')))
    const mixed = trace(source.replace('Success += value;', 'Success += value; value(1);'),[done])
    assert.ok(mixed.gaps.some(g=>g.startsWith('Unresolved callback forwarding')))
    assert.deepEqual(mixed.graph.subscriptions,[])
    const silent = trace(source.replace('Success?.Invoke(n);',''),[done])
    assert.ok(silent.gaps.some(g=>g.startsWith('Unresolved event invocation')))
    assert.deepEqual(silent.graph.subscriptions,[])
})

test('a changed sender finds event registrations and delayed invocations across compilation units', () => {
    const runtime=dotnet(['--list-runtimes']).split(/\r?\n/).map(r=>r.match(/^Microsoft\.NETCore\.App (10\.\S+) \[([^\]]+)\]/)).find(Boolean)
    const refs=['System.Private.CoreLib.dll','System.Runtime.dll'].map(name=>path.join(runtime[2],runtime[1],name))
    fs.writeFileSync(path.join(work,'Receiver.cs'),`using System;
public class Receiver {
    public event Action Changed;
    public void Connect(Action fn) { Changed += fn; }
    public void Emit() { Changed(); }
}`)
    fs.writeFileSync(path.join(work,'Sender.cs'),`class Sender {
    static void Reload() {}
    static void Begin(Receiver r) { r.Connect(Reload); }
}`)
    const input={Files:['Receiver.cs','Sender.cs'],Targets:{'Sender.cs':[[3,3]]},Units:[
        {Name:'Transport',Files:['Receiver.cs'],References:refs,Dependencies:[],Defines:[]},
        {Name:'Client',Files:['Sender.cs'],References:refs,Dependencies:['Transport'],Defines:['UNITY_EDITOR']}
    ]}
    for(const g of Object.values(JSON.parse(dotnet(['bin/CallTrace/release/CallTrace.dll'],JSON.stringify(input))))){
        assert.deepEqual(g.gaps,[])
        assert.equal(g.subscriptions.length,1)
        const [link]=g.subscriptions
        assert.equal(g.methods[link.Handoff.Target].Assembly,'Transport')
        assert.equal(g.methods[link.Invocation.Caller].Name,'Receiver.Emit()')
        assert.equal(g.methods[link.Invocation.Target].Name,'Sender.Reload()')
        assert.ok(g.calls.every(e=>e.Target!==link.Invocation.Target))
    }
})

test('both compilation variants follow a synchronous predicate into its project helper', () => {
    const runtime=dotnet(['--list-runtimes']).split(/\r?\n/).map(r=>r.match(/^Microsoft\.NETCore\.App (10\.\S+) \[([^\]]+)\]/)).find(Boolean)
    assert.ok(runtime)
    const refs=['System.Private.CoreLib.dll','System.Runtime.dll','System.Linq.dll','System.Collections.dll'].map(name=>path.join(runtime[2],runtime[1],name))
    const file='Consumer.cs'
    fs.writeFileSync(path.join(work,file),`using System.Linq;
class Consumer {
    static bool Read(int x) => x > 0;
    static bool Has(int[] items) => items.Any(x => Read(x));
    static void Main() { Has(new[] { 1 }); }
}`)
    const input={Files:[file],Targets:{[file]:[[4,4]]},Units:[
        {Name:'Product',Files:[file],References:refs,Dependencies:[],Defines:['UNITY_EDITOR']}
    ]}
    for(const graph of Object.values(JSON.parse(dotnet(['bin/CallTrace/release/CallTrace.dll'],JSON.stringify(input))))){
        assert.deepEqual(graph.gaps,[])
        assert.ok(graph.calls.some(e=>graph.methods[e.Target].Name==='Consumer.Read(int)'&&e.Call.includes('Enumerable.Any')))
    }
})

test('a call to a base contract reaches its concrete implementation across compilation units', () => {
    const runtime=dotnet(['--list-runtimes']).split(/\r?\n/).map(r=>r.match(/^Microsoft\.NETCore\.App (10\.\S+) \[([^\]]+)\]/)).find(Boolean)
    assert.ok(runtime)
    const refs=['System.Private.CoreLib.dll','System.Runtime.dll'].map(name=>path.join(runtime[2],runtime[1],name))
    fs.writeFileSync(path.join(work,'Core.cs'),'public abstract class Core { public abstract void Act(); public void Step() { Act(); } }')
    fs.writeFileSync(path.join(work,'Game.cs'),'public sealed class Runner : Core {\r\n    public override void Act() {}\r\n    public void Go(Core value) { value.Act(); }\r\n}')
    const input={Files:['Core.cs','Game.cs'],Targets:{'Game.cs':[[2,3]]},Units:[
        {Name:'Shared',Files:['Core.cs'],References:refs,Dependencies:[],Defines:[]},
        {Name:'Product',Files:['Game.cs'],References:refs,Dependencies:['Shared'],Defines:[]}
    ]}
    for(const graph of Object.values(JSON.parse(dotnet(['bin/CallTrace/release/CallTrace.dll'],JSON.stringify(input))))){
        assert.deepEqual(graph.gaps,[])
        const endpoints=e=>[graph.methods[e.Caller].Name,graph.methods[e.Target].Name]
        assert.deepEqual(graph.calls.map(endpoints),[['Runner.Go(Core)','Runner.Act()']])
        assert.ok(graph.edges.some(e=>endpoints(e).join(' ')==='Core.Step() Runner.Act()'))
    }
})
