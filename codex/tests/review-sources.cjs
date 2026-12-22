'use strict'
const assert=require('node:assert/strict')
const {test}=require('node:test')
const {createHash}=require('node:crypto')
const fs=require('node:fs')
const path=require('node:path')
const {context,options}=require('../skills/oojjrs-guidelines/scripts/Review-Sources.cjs')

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
