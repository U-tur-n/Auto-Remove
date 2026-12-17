const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

function mockApi(path='gas/Code.gs') {
  const props = {GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET:'test-secret',TEAM_KEY:'legacy'}, rows = [];
  const sessions = new Map();
  const response = body=>({getResponseCode:()=>200,getContentText:()=>JSON.stringify(body)});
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
  const book = {getOwner:()=>({getEmail:()=>'owner@example.com'}),getId:()=>1,getSheets:()=>[sheet],getSheetByName:()=>sheet};
  const ctx = vm.createContext({
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]??null,setProperty:(k,v)=>props[k]=v,deleteProperty:k=>delete props[k],getProperties:()=>({...props})})},
    LockService:{getScriptLock:()=>({waitLock(){},tryLock:()=>true,hasLock:()=>true,releaseLock(){}})},
    ContentService:{MimeType:{JSON:1},createTextOutput:s=>({setMimeType:()=>JSON.parse(s)})},
    Utilities:{getUuid:require('node:crypto').randomUUID},
    CacheService:{getScriptCache:()=>({
      get:k=>sessions.get(k),put:(k,v,ttl)=>{assert.equal(ttl,3600);sessions.set(k,v)},remove:k=>sessions.delete(k)
    })},
    UrlFetchApp:{fetch:(url,options)=>{
      if (url==='https://oauth2.googleapis.com/token') {
        assert.equal(options.payload.client_secret,'test-secret');
        assert.equal(options.payload.redirect_uri,'https://u-tur-n.github.io');
        if (options.payload.code==='invalid') return {getResponseCode:()=>400};
        return response({access_token:options.payload.code});
      }
      assert.equal(url,'https://openidconnect.googleapis.com/v1/userinfo');
      const code=options.headers.Authorization.slice(7);
      return response({sub:code==='other'?'guest-sub':'owner-sub',email_verified:code!=='unverified',
        email:code==='other'?'guest@example.com':'Owner@EXAMPLE.COM'});
    }},
    SpreadsheetApp:{create:()=>book,openById:()=>book,flush(){}}
  });
  vm.runInContext(fs.readFileSync(path,'utf8'),ctx);
  ctx.setup();
  ctx.setup();
  assert.equal(props.TEAM_KEY,undefined);
  assert.deepEqual(ctx.doGet(),{clientId:props.GOOGLE_CLIENT_ID});
  const call=obj=>ctx.doPost({postData:{contents:JSON.stringify(obj)}});
  return Object.assign(call,{props,sessions,config:ctx.doGet});
}
module.exports = mockApi;
if (require.main===module) {
  const call = mockApi();
  assert.equal(call.props.ADMIN_EMAIL,'owner@example.com');
  for(const action of ['list','add','delete','update']) {
    assert.deepEqual(call({action,email:'owner@example.com',key:'legacy'}),{error:'auth'});
  }
  assert.deepEqual(call({action:'login',code:'invalid'}),{error:'oauth'});
  assert.deepEqual(call({action:'login',code:'unverified'}),{error:'auth'});
  const {session}=call({action:'login',code:'owner'});
  const api = (action,args={})=>call({action,session,...args});
  const apply=()=>call({action:'login',code:'other',email:'owner@example.com'}).session;
  const first=apply();
  assert.deepEqual(call({action:'list',session:first}),{error:'pending'});
  const pending=api('list').members[0];
  assert.equal(pending.email,'guest@example.com');
  assert.deepEqual(call({action:'approve',session:first,...pending}),{error:'pending'});
  assert.equal(api('reject',pending).changed,true);
  const guest=apply();
  assert.deepEqual(call({action:'list',session:first}),{error:'forbidden'});
  assert.equal(api('approve',pending).changed,false);
  const entry=api('list').members[0];
  assert.equal(api('approve',entry).changed,true);
  assert.deepEqual(call({action:'list',session:guest}),{tasks:[]});
  const next=apply();
  assert.deepEqual(call({action:'list',session:next}),{tasks:[]});
  assert.deepEqual(call({action:'revoke',session:guest,...entry}),{error:'forbidden'});
  assert.equal(api('revoke',entry).changed,true);
  assert.deepEqual(call({action:'delete',session:guest}),{error:'forbidden'});
  assert.deepEqual(call({action:'list',session:next}),{error:'forbidden'});
  assert.deepEqual(api('list').tasks,[]);
  const id='my-id',task={id,title:'Test',category:'test',assignee:'',note:'',startDate:'',endDate:'',milestone:false,progress:0,status:'not_started'};
  assert.equal(api('add',{id,task:{...task,startDate:'2026-02-30'}}).error,'invalid');
  assert.deepEqual(api('add',{id,task}).tasks,[task]);
  assert.equal(api('add',{id,task}).error,'conflict');
  const after=api('update',{id,before:task,task:{...task,status:'done'}}).tasks[0];
  assert.equal(after.progress,100);
  assert.equal(api('delete',{id,before:task}).error,'conflict');
  assert.deepEqual(api('delete',{id,before:after}).tasks,[]);
  const expiring=call({action:'login',code:'owner'}).session;
  call.sessions.delete('login:'+expiring);
  assert.deepEqual(call({action:'list',session:expiring}),{error:'auth'});
  assert.equal(api('logout').ok,true);
  assert.deepEqual(api('list'),{error:'auth'});
  call.props.GOOGLE_CLIENT_SECRET='';
  assert.deepEqual(call.config(),{error:'setup'});
  assert.deepEqual(call({action:'login',code:'owner'}),{error:'setup'});
  console.log('API and authorization tests passed');
}
