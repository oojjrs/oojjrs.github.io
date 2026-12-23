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
