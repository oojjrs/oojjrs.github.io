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
