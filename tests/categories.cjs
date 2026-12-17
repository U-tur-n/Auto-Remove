// Offline only. All routes are served from disk or the in-memory Sheets mock.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const api=require('./api.cjs')();
(async()=>{
  const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    const context=await browser.newContext({serviceWorkers:'block'});
    await context.route('**/*',route=>{
      const request=route.request();
      const url=new URL(request.url());
      if(url.hostname!=='local.invalid') return route.abort();
      if(url.pathname==='/api') return route.fulfill({json:request.method()==='GET'?api.config():api(request.postDataJSON())});
      if(url.pathname==='/auth.js') return route.fulfill({contentType:'application/javascript',body:
        "window.google={accounts:{oauth2:{initCodeClient:o=>({requestCode:()=>o.callback({code:'owner'})})}}}"});
      if(url.pathname==='/') return route.fulfill({contentType:'text/html',body:
        fs.readFileSync('docs/index.html','utf8').replace('connect-src ',"connect-src 'self' ").replace('src="https://accounts.google.com/gsi/client"','src="/auth.js"')});
      if(url.pathname==='/app.js') return route.fulfill({contentType:'application/javascript',body:
        fs.readFileSync('docs/app.js','utf8').replace(/const API_URL = .*;/,"const API_URL='/api';")});
      if(url.pathname==='/style.css') return route.fulfill({path:'docs/style.css'});
      return route.abort();
    });
    const p=await context.newPage(),q=await context.newPage();
    for (const page of [p,q]) {
      page.setDefaultTimeout(3000);
      await page.goto('https://local.invalid/');
      await page.click('#signIn');
      await page.waitForSelector('#board');
    }
    await p.click('#add');
    await p.fill('[name=title]','Example');
    await p.selectOption('[name=category]','new');
    await p.fill('#newCategory','  ');
    await p.click('#save');
    await p.waitForSelector('#editError:text("カテゴリ名")');
    await p.fill('#newCategory',' 設計<b>レビュー</b> ');
    await p.click('#save');
    await p.waitForSelector('.row');
    await q.click('#refresh');
    await q.waitForSelector('.row');
    await q.selectOption('#category','custom:設計<b>レビュー</b>');
    assert.equal(await q.locator('.row em').innerText(),'設計<b>レビュー</b>');
    await q.click('#list');
    await q.click('tbody tr');
    assert.equal(await q.inputValue('[name=category]'),'custom:設計<b>レビュー</b>');
    console.log('Offline category sharing passed');
  } finally {await browser.close();}
})()
