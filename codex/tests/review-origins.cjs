'use strict'
const assert=require('node:assert/strict')
const {test}=require('node:test')
const fs=require('node:fs')
const path=require('node:path')
const {origins}=require('../skills/oojjrs-guidelines/scripts/Review-Origins.cjs')

function fixture(t,before,after){
    const trash=path.resolve('$Trash')
    fs.mkdirSync(trash,{recursive:true})
    const tmp=fs.mkdtempSync(path.join(trash,'review-origins-'))
    t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
    for(const [side,files] of Object.entries({before,after})){
        for(const [file,text] of Object.entries(files)){
            const name=path.join(tmp,side,file)
            fs.mkdirSync(path.dirname(name),{recursive:true})
            fs.writeFileSync(name,text)
        }
    }
    return trace=>origins(tmp,{...before,...after},trace)
}

test('new, modified and deleted ranges survive missing trace evidence',t=>{
    const inspect=fixture(t,{'Old.cs':'Gone();','A.cs':'Keep();\nRemove();\nEnd();','Same.cs':'X();'},
        {'New.cs':'One();\r\nTwo();\r\n','A.cs':'Keep();\nEnd();','Same.cs':'X();','Other.txt':'x'})
    assert.deepEqual(inspect(),{files:[
        {file:'Old.cs',kind:'deleted',ranges:[[1,1]]},
        {file:'A.cs',kind:'modified',ranges:[[2,1]]},
        {file:'New.cs',kind:'new',ranges:[[1,2]]}
    ],sites:[]})
    assert.deepEqual(inspect({sites:[{Caller:'unity/New.cs:1:0',Line:2}]}).sites,
        [{index:0,file:'New.cs',line:2,origin:'task'}])
})

test('fresh and cached paths distinguish changed calls from untouched calls in the same file',t=>{
    const file='Src/A.cs',Caller='normal/'+file+':1:0'
    const text='Keep();\r\nRun(\r\n    2);\r\nEnd();\r\n'
    const inspect=fixture(t,{[file]:'\uFEFF'+text.replace('2','1')},{[file]:'\uFEFF'+text})
    const sites=['Keep()','Run(\r\n    2)','End()'].map((Call,i)=>{
        const Offset=text.indexOf(Call)
        return {Caller,Line:[1,2,4][i],Offset,End:Offset+Call.length,Call}
    })
    const fresh=inspect({evidence:{methods:{[Caller]:{File:file}},sites}})
    assert.deepEqual(fresh.files,[{file,kind:'modified',ranges:[[3,3]]}])
    assert.deepEqual(fresh.sites.map(s=>s.origin),['existing','task','existing'])
    assert.deepEqual(inspect({sites}),fresh)
})

test('a removed argument changes only the enclosing call and uncertain mappings stay unknown',t=>{
    const inspect=fixture(t,{'A.cs':'Run(\n    x,\n    y);\nEnd();'},{'A.cs':'Run(\n    y);\nEnd();'})
    const sites=[
        {Caller:'a',Line:1,Call:'Run(\n    y)'},
        {Caller:'a',Line:3,Call:'End()'},
        {Caller:'missing',Line:1},
        {Caller:'normal/Other/A.cs:1:0',Line:1},
        {Caller:'normal/Other.cs:1:0',Line:1}
    ]
    assert.deepEqual(inspect({evidence:{methods:{a:{File:'A.cs'}},sites}}).sites.map(s=>s.origin),
        ['task','existing','unknown','unknown','existing'])
})
