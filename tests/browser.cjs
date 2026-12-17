const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const api=require('./api.cjs')();
const {session}=api({action:'login',code:'owner'});
for (let i=1;i<=13;i++) {
  const id=String(i);
  const task={id,title:"Example "+i,assignee:"",category:"test",note:"",status:"not_started",milestone:false,progress:0,startDate:"",endDate:""};
  assert.ok(api({action:"add",task,id,session}).tasks);
}
(async()=>{
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
try{
const errors=[];
async function start(width,denied=false) {
 const p=await browser.newPage({viewport:{width,height:830}});
 p.setDefaultTimeout(2500);
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('https://board.test/**',route=>{
   const path=new URL(route.request().url()).pathname;
   return route.fulfill({path:'docs'+(path==='/'?'/index.html':path)});
 });
 await p.route('https://accounts.google.com/gsi/client',route=>route.fulfill({
   contentType:'application/javascript',
   body:`window.google={accounts:{oauth2:{initCodeClient:opts=>({
     requestCode:()=>opts.callback({code:'${denied?'other':'owner'}'})
   })}}}`
 }));
 await p.route('https://script.google.com/**',route=>{
   const request=route.request();
   assert.match(request.url(),/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/);
   const json = request.method()==='GET' ? api.config() : api(request.postDataJSON());
   return route.fulfill({json,headers:{'access-control-allow-origin':'*'}});
 });
 await p.goto('https://board.test/#gas=untrusted');
 await p.click('#signIn');
 if (denied) {
   await p.waitForSelector('#loginError:text("アクセス権がありません")');
   assert(await p.locator('#board').isHidden());
   return p;
 }
 await p.waitForSelector('.row');
 assert.equal(await p.locator('.row').count(),13);
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 return p;
}
const denied=await start(390,true);
await denied.close();
const p=await start(1200),q=await start(390);
await q.locator('.row').first().click();
await p.locator('.row').first().click();
await p.fill('[name=startDate]','2027-01-10');
await p.fill('[name=endDate]','2027-01-22');
await p.selectOption('[name=status]','done');
await p.click('#save');
await p.waitForSelector('.bar');
await q.click('#save');
await q.waitForSelector('#editError:text("すでに")');
await q.click('#cancel');
await q.click('#list');
assert.match(await q.locator('tbody tr').first().innerText(),/100%/);
await q.click('#add');
await q.fill('[name=title]','<b>new</b>');
await q.click('#save');
await q.waitForSelector('tbody tr:nth-child(14)');
await p.click('#refresh');
await p.waitForSelector('.row:nth-child(15)');
assert.match(await p.locator('.row').last().innerText(),/<b>new<\/b>/);
await p.locator('.row').last().click();
p.once('dialog',d=>d.accept());
await p.click('#del');
await p.waitForSelector('#editor',{state:'hidden'});
assert.equal(await p.locator('.row').count(),13);
await p.click('#logout');
assert.equal(await p.locator('.row').count(),0);
api.props.EDITOR_EMAILS='guest@example.com';
await q.click('#refresh');
await q.waitForSelector('#loginError:text("アクセス権がありません")');
assert.equal(await q.locator('tbody tr').count(),0);
assert.deepEqual(errors,[]);
console.log('Two-client tests passed');
}finally{await browser.close()}
})()
