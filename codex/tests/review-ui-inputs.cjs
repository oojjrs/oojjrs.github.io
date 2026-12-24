'use strict'

const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {test}=require('node:test')
const basis=require('../skills/oojjrs-guidelines/scripts/Review-Basis.cjs')
const inputs=require('../skills/oojjrs-guidelines/scripts/Review-Inputs.cjs')
const trace=require('../skills/oojjrs-guidelines/scripts/Trace-Calls.cjs')

const source=`public static class Hub
{
    private static object Current;
    public static void Select(object value) { Current = value; }
    public static void Cancel(object value) { Current = null; }
    public static void Toggle(object value) => Change(value);
    private static void Change(object value)
    {
        if (value == Current) Cancel(value);
        else Select(value);
    }
    public static void Submit(object saved) { Select(saved); }
    public static void TrySubmit(object saved) { if (saved != Current) return; Submit(saved); }
    public static void CheckNull(object saved) { if (saved != null) Submit(saved); }
    public static void Log(object saved) { if (saved == Current) Select(saved); Submit(saved); }
    public static void Reset() { Current = null; }
    public static void Stub() { }
    public static void Set(object value) => Select(value);
    public static void Set(string value) => Select(value);
}`

function button(name,operation,outcome){
    const role={entry:0,name,operation,trigger:'사용자 클릭',outcome}
    return {file:name+'.cs',pattern:outcome,roles:[role],refs:[{line:1,start:1,code:'void OnClick()'}]}
}

test('inspect the proposed system call before a UI file exists',()=>{
    const trash=path.resolve('$Trash')
    fs.mkdirSync(trash,{recursive:true})
    const work=fs.mkdtempSync(path.join(trash,'review-inputs-'))
    const entries=[
        button('RowButton','Hub.Select(value);','선택 여부에 따라 해제하거나 선택한다'),
        button('SendButton','Hub.Submit(saved);','확인 후에도 대상이 같으면 요청한다'),
        button('ResetButton','Hub.Reset();','전체 해제'),
        button('SwitchButton','Hub.Toggle(value);','선택·해제'),
        button('ApplyButton','Hub.TrySubmit(saved);','동의 뒤 유효한 경우에만 요청한다'),
        button('InlineButton','if (valid) Hub.Submit(saved);','입력 전달'),
        button('MissingButton','Hub.Missing();','입력 전달'),
        button('EmptyButton','Hub.Stub();','입력 전달'),
        button('AmbiguousButton','Hub.Set(value);','입력 전달'),
        button('WeakButton','Hub.CheckNull(saved);','동의 시 변경 여부 확인'),
        button('IgnoreButton','Hub.Log(saved);','승인 후 변경 여부 확인')
    ]
    const accepted=Object.fromEntries(entries.map(e=>[e.file,e]))
    const questions={}
    const files=Object.keys(accepted)
    const job={scope:'unity/ui',targets:files,questions,basis:accepted}
    try{
        fs.writeFileSync(path.join(work,'Hub.cs'),source)
        inputs.inspect(job,accepted,questions,requests=>trace.plan(work,work,work,files,work,requests))
        assert.deepEqual(Object.keys(accepted),['ResetButton.cs','SwitchButton.cs','ApplyButton.cs'])
        assert.equal(accepted['SwitchButton.cs'].roles[0].system.sites.length,3)
        const blocked=basis.guidance(job,'check')
        assert.equal(blocked.ask.file,'RowButton.cs')
        assert.deepEqual(blocked.blockedInputs.map(q=>q.inputs[0].proof.Status),[
            'missingDecision','missingDecision','notDirect','unresolved','unresolved','ambiguous','missingDecision','missingDecision'
        ])
        assert.ok(files.every(file=>!fs.existsSync(path.join(work,file))))
    }finally{fs.rmSync(work,{recursive:true,force:true})}
})

test('a system change approval does not authorize an in-UI decision',()=>{
    const item=button('TakeButton','Hub.Take(value);','선택·해제')
    const {file,pattern}=item
    const questions={}
    inputs.inspect({scope:'unity/ui'},{[file]:item},questions,()=>[{Status:'unresolved'}])
    const answer={file,pattern,approval:{source:'codex://threads/01234567-abcd-4321-9876-012345678901#76543210-abcd-4321-9876-123456789012',quote:'시스템에 추가'}}
    const retry=basis.resolve([],[file],[{file,pattern,refs:[]}],questions)
    assert.equal(retry.questions[file].inputs[0].operation,'Hub.Take(value);')
    assert.throws(()=>basis.resolve([],[file],[answer],retry.questions),/시스템 함수 추가 승인/)
})

test('omitting a constraint from the outcome or losing source evidence cannot approve input',()=>{
    const a=button('OneButton','Hub.Select(item);','전달')
    const b=button('TwoButton','Hub.Request(data);','전달')
    const job={scope:'unity/ui',intent:'선택하거나 해제한다. 동의 후에도 유효할 때만 요청한다.'}
    const accepted={[a.file]:a,[b.file]:b}
    const questions={}
    inputs.inspect(job,accepted,questions,()=>{throw Error('source unavailable')})
    assert.deepEqual(accepted,{})
    assert.deepEqual(Object.values(questions).map(q=>q.inputs[0].decision),['toggle','validity'])
    assert.equal(questions[a.file].inputs[0].proof.Status,'unavailable')
})
