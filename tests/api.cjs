const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

function mockApi(path='gas/Code.gs') {
  const props = {}, rows = [];
  const sheet = {
    setName(){return this}, setFrozenRows(){}, setColumnWidths(){}, setColumnWidth(){},
    getRange(row) {
      return {
        setValues(values){rows.splice(row-1,values.length,...values);return this},
        setNumberFormat(){return this},setBackground(){return this},setFontColor(){return this},setFontWeight(){}
      };
    },
    getDataRange(){return {getDisplayValues:()=>rows}},
    deleteRow(row){rows.splice(row-1,1)}
  };
  const book = {getId:()=>1,getSheets:()=>[sheet],getSheetByName:()=>sheet};
  const ctx = vm.createContext({
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k],setProperty:(k,v)=>props[k]=v})},
    LockService:{getScriptLock:()=>({waitLock(){},tryLock:()=>true,hasLock:()=>true,releaseLock(){}})},
    ContentService:{MimeType:{JSON:1},createTextOutput:s=>({setMimeType:()=>JSON.parse(s)})},
    Utilities:{getUuid:()=>'test-key'},
    SpreadsheetApp:{create:()=>book,openById:()=>book,flush(){}}
  });
  vm.runInContext(fs.readFileSync(path,'utf8').replace("const DEPLOYMENT_ID = '';", "const DEPLOYMENT_ID = 'example';"),ctx);
  ctx.setup();
  ctx.setup();
  assert.equal(ctx.doGet().error, 'auth');
  return obj=>ctx.doPost({postData:{contents:JSON.stringify(obj)}});
}
module.exports = mockApi;
if (require.main===module) {
  const call = mockApi();
  const api = (action,args={})=>call({action,key:'example.test-key',...args});
  assert.equal(call({action:'list'}).error,'auth');
  assert.deepEqual(api('list').tasks,[]);
  const id='my-id',task={id,title:'Test',category:'test',assignee:'',note:'',startDate:'',endDate:'',milestone:false,progress:0,status:'not_started'};
  assert.equal(api('add',{id,task:{...task,startDate:'2026-02-30'}}).error,'invalid');
  assert.deepEqual(api('add',{id,task}).tasks,[task]);
  assert.equal(api('add',{id,task}).error,'conflict');
  const after=api('update',{id,before:task,task:{...task,status:'done'}}).tasks[0];
  assert.equal(after.progress,100);
  assert.equal(api('delete',{id,before:task}).error,'conflict');
  assert.deepEqual(api('delete',{id,before:after}).tasks,[]);
  console.log('API mock tests passed');
}
