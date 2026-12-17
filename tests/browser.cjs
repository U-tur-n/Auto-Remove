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
async function start(width,pending=false) {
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
     requestCode:()=>opts.callback({code:'${pending?'other':'owner'}'})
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
 if (pending) {
   await p.waitForSelector('#pending');
   assert(await p.locator('#board').isHidden());
   return p;
 }
 await p.waitForSelector('.row');
 assert.equal(await p.locator('.row').count(),13);
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 return p;
}
const pending=await start(390,true);
const p=await start(1200),q=pending;
await p.click('#summary');
assert.match(await p.locator('#members').innerText(),/guest@example.com/);
p.once('dialog',d=>d.accept());
await p.click('#members button:text("承認")');
await p.waitForSelector('#members button:text("権限を取り消す")');
await q.click('#check');
await q.waitForSelector('.row');
assert(await q.locator('#admin').isHidden());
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
await q.selectOption('[name=category]','new');
await q.fill('#newCategory','   ');
await q.click('#save');
await q.waitForSelector('#editError:text("カテゴリ名")');
await q.fill('#newCategory',' 設計<b>レビュー</b> ');
await q.click('#save');
await q.waitForSelector('tbody tr:nth-child(14)');
await p.click('#refresh');
await p.waitForSelector('.row:nth-child(15)');
assert.match(await p.locator('.row').last().innerText(),/<b>new<\/b>/);
const category='custom:設計<b>レビュー</b>';
await p.selectOption('#category',category);
assert.equal(await p.locator('.row').count(),1);
assert.equal(await p.locator('.row em').innerText(),category.slice(7));
await p.locator('.row').last().click();
assert.equal(await p.inputValue('[name=category]'),category);
p.once('dialog',d=>d.accept());
await p.click('#del');
await p.waitForSelector('#editor',{state:'hidden'});
assert.equal(await p.inputValue('#category'),category);
await p.click('#add');
assert.equal(await p.inputValue('[name=category]'),category);
await p.click('#cancel');
await p.selectOption('#category','');
assert.equal(await p.locator('.row').count(),13);
p.once('dialog',d=>d.accept());
await p.click('#members button:text("権限を取り消す")');
await p.waitForSelector('#members:text("いません")');
await p.click('#logout');
assert.equal(await p.locator('.row').count(),0);
await q.click('#refresh');
await q.waitForSelector('#loginError:text("アクセス権がありません")');
assert.equal(await q.locator('tbody tr').count(),0);
assert.deepEqual(errors,[]);
console.log('Two-client tests passed');
}finally{await browser.close()}
})()
