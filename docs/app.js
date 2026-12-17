'use strict';
const cats = {bno:'9軸（BNO）',attitude:'姿勢表示',cato:'異常燃焼判定（CATO）',hardware:'ハードウェア',test:'試験'};
const colors = {bno:'#3569cd',attitude:'#8151cc',cato:'#c4473d',hardware:'#b36a09',test:'#12826e'};
const states = {not_started:'未着手',in_progress:'進行中',done:'完了',blocked:'停滞中'};
const $ = id => document.getElementById(id);
const form = $('edit'), editor = $('editor');
const esc = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const format = s => s ? esc(s.replaceAll('-','/')) : '未設定';
const day = s => Date.parse(s)/86400000;
function today() {
  const now = new Date();
  return Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())/86400000;
}
const API_URL = 'https://script.google.com/macros/s/AKfycbyNeUD3ubum7t2LIOn_v7-bRlLcYBkuBWvxD4M8LiLAOs-ZCYtfhPUih7m_0ZeR4nM/exec';
let tasks = [], view = 'chart', before, editId, busy = false, session = '';
const palette = ['#086b87','#b8427c','#557429','#6450b9','#9c5426','#14766c'];
const categories = new Map(Object.entries(cats));
const categorySelect = form.elements.category;
let canCreateCategory = false;

function loadCategories(names) {
  canCreateCategory = Array.isArray(names);
  categories.clear();
  for (const [key,name] of Object.entries(cats)) categories.set(key,name);
  for (const name of names || []) {
    if (typeof name !== 'string' || !name.trim() || name.length>40) throw new Error();
    const id = 'custom:'+name;
    categories.set(id,name);
    let hash=0;
    for(const c of name) hash=(hash*31+c.codePointAt(0))>>>0;
    colors[id]=palette[hash%palette.length];
  }
  const filter=$('category'), previous=filter.value;
  filter.replaceChildren(new Option('全カテゴリ',''));
  for (const [id,name] of categories) filter.add(new Option(name,id));
  if(categories.has(previous)) filter.value=previous;
  if (!editor.open) refreshCategoryOptions();
}

function refreshCategoryOptions() {
  categorySelect.replaceChildren();
  for (const [id,name] of categories) categorySelect.add(new Option(name,id));
  categorySelect.add(new Option('＋ 新しいカテゴリを追加','new'));
}

function toggleCategoryInput() {
  const creating = categorySelect.value==='new';
  $('newCategoryLabel').hidden=!creating;
  $('newCategory').required=creating;
  $('editError').textContent='';
  if(creating) $('newCategory').focus();
}
categorySelect.onchange=toggleCategoryInput;
for (const [k,v] of Object.entries(states)) form.elements.status.add(new Option(v,k));

function stats() {
  const avg = tasks.length ? Math.round(tasks.reduce((a,t)=>a+t.progress,0)/tasks.length) : 0;
  const next = tasks.filter(t=>t.milestone && t.status!=='done' && day(t.endDate)>=today())
    .sort((a,b)=>day(a.endDate)-day(b.endDate))[0];
  $('stats').innerHTML = `
    <article>全体進捗<strong>${avg}%</strong><progress value="${avg}" max="100"></progress></article>
    <article>完了タスク<strong>${tasks.filter(t=>t.status==='done').length} / ${tasks.length}</strong></article>
    <article>次の節目<strong>${next?'あと'+(day(next.endDate)-today())+'日':'未設定'}</strong>
    ${next?esc(next.title)+'（'+format(next.endDate)+'）':''}</article>`;
}
function title(t) {
  return `<em style="color:${colors[t.category]}">${esc(categories.get(t.category))}</em> ${esc(t.title)}${t.milestone?' ◆':''}`;
}
function dates(t) {
  return t.startDate || t.endDate ? format(t.startDate)+' 〜 '+format(t.endDate) : '期間未設定';
}
function chart(rows) {
  const dated = rows.filter(t=>t.startDate && t.endDate);
  const start = dated.length ? Math.min(...dated.map(t=>day(t.startDate)))-3 : today()-3;
  const end = dated.length ? Math.max(...dated.map(t=>day(t.endDate)))+3 : today()+52;
  const length = end-start+1;
  const pct = n => n/length*100+'%';
  const step = length<=10 ? 1 : Math.ceil(length/56)*7;
  let ticks = '';
  for(let n=0;n<length;n+=step) {
    const d = new Date((start+n)*86400000);
    ticks += `<b style="left:${pct(n)}">${d.getUTCMonth()+1}/${d.getUTCDate()}</b>`;
  }
  const marker = today()>=start && today()<=end ?
    `<span class="today" title="今日" style="left:${pct(today()-start)}"></span>` : '';
  return `<div style="--step:${pct(step)}"><div class="axis"><div>タスク・担当・期間</div>
    <div class="track">${ticks}${marker}</div></div>` + rows.map((t,i)=>{
    const bar = t.startDate && t.endDate ?
      `<span class="bar" style="background:${colors[t.category]};left:${pct(day(t.startDate)-start)};width:${pct(day(t.endDate)-day(t.startDate)+1)}"><span style="width:${t.progress}%"></span></span>`:'';
    return `<button class="row" data-index="${i}"><span class="label">${title(t)}
      <span class="sub">${esc(t.assignee||'担当未設定')}・${dates(t)}<br>${states[t.status]}・${t.progress}%</span></span>
      <span class="track">${marker}${bar}</span></button>`;
  }).join('')+'</div>';
}
function list(rows) {
  rows.sort((a,b)=>(a.endDate||'z').localeCompare(b.endDate||'z'));
  return '<table><thead><tr><th>期限</th><th>タスク</th><th>担当</th><th>期間</th><th>状態</th><th>進捗</th></tr></thead><tbody>'+
    rows.map((t,i)=>`<tr data-index="${i}" tabindex="0"><td>${format(t.endDate)}</td><td>${title(t)}</td>
      <td>${esc(t.assignee)}</td><td>${dates(t)}</td><td>${states[t.status]}</td><td>${t.progress}%</td></tr>`).join('')+'</tbody></table>';
}
function render() {
  stats();
  for(const v of ['list','chart']) $(v).setAttribute('aria-pressed',v===view);
  const who = $('who'), last = who.value;
  who.replaceChildren(new Option('全担当',''));
  for (const w of new Set(tasks.map(t=>t.assignee))) {
    who.add(new Option(w||'担当未設定','@'+w,false,last==='@'+w));
  }
  const rows = tasks.filter(t=>(!who.value || '@'+t.assignee===who.value) &&
    (!$('category').value || $('category').value===t.category));
  $('main').innerHTML = rows.length ? (view==='list'?list(rows):chart(rows)) : '<p>　該当するタスクがありません。</p>';
  for(const row of $('main').querySelectorAll('[data-index]')) {
    row.onclick = ()=>openTask(rows[row.dataset.index]);
    if(view==='list') row.onkeydown = e=>{if(e.key==='Enter') row.click();};
  }
}

const errors = {
  auth:'ログインの有効期限が切れました。もう一度ログインしてください。',
  forbidden:'このアカウントにはアクセス権がありません。申請状況を管理者に確認してください。',
  capacity:'申請数の上限に達しました。管理者にお問い合わせください。',
  setup:'管理者による Google ログインの設定が必要です。設定後に再読み込みしてください。',
  oauth:'Google 認証に失敗しました。再度ログインするか、管理者に OAuth 設定の確認を依頼してください。',
  busy:'他の操作を処理中です。少し待ってから再度お試しください。',
  invalid:'入力内容またはシートの形式を確認してください。',
  server:'GAS 側の設定と実行履歴を確認してください。',
  conflict:'このタスクはすでに変更されています。入力内容を控え、キャンセルして最新の状態を確認してください。'
};

async function api(body) {
  const options = {credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(30000)};
  if (body) Object.assign(options, {
    method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify(body)
  });
  const response = await fetch(API_URL, options);
  if (!response.ok) throw new Error();
  return response.json();
}

function showMembers(members) {
  $('admin').hidden = !Array.isArray(members);
  $('members').replaceChildren();
  if (!Array.isArray(members)) return;
  const waiting = members.filter(m=>m.status==='pending');
  $('summary').textContent = 'ログイン申請・メンバー管理　承認待ち ' + waiting.length + ' 件';
  $('summary').classList.toggle('waiting',waiting.length>0);
  if (!members.length) $('members').textContent='申請者・承認済みのメンバーはいません。';
  const labels = {approve:'承認',reject:'却下',revoke:'権限を取り消す'};
  for (const m of [...waiting,...members.filter(m=>m.status==='approved')]) {
    const row = document.createElement('div');
    row.className = 'member flex';
    const email = document.createElement('strong');
    email.textContent = m.email;
    const badge = document.createElement('span');
    const pending = m.status==='pending';
    badge.textContent = (pending?'申請中':'承認済み')+' ・ '+new Date(m.requested).toLocaleDateString('ja-JP')+' 申請';
    row.append(email,badge);
    for (const action of pending?['approve','reject']:['revoke']) {
      const button = document.createElement('button');
      button.textContent = labels[action];
      button.className = action==='approve'?'primary':'';
      button.onclick = ()=>{
        const question = {
          approve:'に全タスクの閲覧・編集・削除を許可しますか？',
          reject:'の申請を却下しますか？',
          revoke:'の閲覧・編集権限を取り消しますか？'
        };
        if (confirm(m.email+question[action])) request(action,{subject:m.subject,revision:m.revision});
      };
      row.append(button);
    }
    $('members').append(row);
  }
}

function clearBoard(message) {
  session = '';
  showMembers(null);
  $('pending').hidden = true;
  $('signIn').hidden = false;
  tasks = [];
  before = undefined;
  loadCategories([]);
  editor.close();
  form.reset();
  $('main').replaceChildren();
  $('stats').replaceChildren();
  $('who').replaceChildren();
  refreshCategoryOptions();
  $('category').value = '';
  $('account').textContent = $('copied').textContent = $('sync').textContent = '';
  $('board').hidden = $('logout').hidden = true;
  $('welcome').hidden = false;
  $('loginError').textContent = message;
}

async function initLogin() {
  const button = $('signIn');
  try {
    const config = await api();
    if (!config.clientId) {
      $('loginError').textContent = errors.setup;
      return;
    }
    const client = google.accounts.oauth2.initCodeClient({
      client_id:config.clientId, scope:'openid email', ux_mode:'popup',
      include_granted_scopes:false, select_account:true,
      callback:async response=>{
        if (busy) return;
        if (!response.code) {
          $('loginError').textContent = errors.oauth;
          return;
        }
        busy = button.disabled = true;
        $('loginError').textContent = 'アカウントを確認中…';
        try {
          const result = await api({action:'login',code:response.code});
          if (!result.session || result.error) {
            $('loginError').textContent = errors[result.error] || errors.oauth;
            return;
          }
          session = result.session;
          $('account').textContent = result.email;
        } catch {
          $('loginError').textContent = '接続に失敗しました。通信環境を確認してください。';
          return;
        } finally {
          busy = button.disabled = false;
        }
        await request('list');
      },
      error_callback:()=>{ $('loginError').textContent = 'ログイン画面を開き直してください。ポップアップの許可をご確認ください。'; }
    });
    button.onclick = ()=>client.requestCode();
    button.disabled = false;
    $('loginError').textContent = '';
  } catch {
    $('loginError').textContent = 'Google ログインを読み込めません。接続を確認して再読み込みしてください。';
  }
}

async function request(action, data={}) {
  if (busy || !session) return;
  busy = true;
  const controls = document.querySelectorAll('button, #edit input, #edit textarea, #edit select');
  controls.forEach(c=>c.disabled=true);
  const message = editor.open ? $('editError') : $('board').hidden ? $('loginError') : $('sync');
  message.textContent = action==='list'?'読み込み中…':'保存中…';
  $('sync').className = '';
  try {
    const result = await api({action,session,...data});
    if (result.error==='pending') {
      $('pending').hidden = $('logout').hidden = false;
      $('signIn').hidden = true;
      $('loginError').textContent = '';
      return;
    }
    if (['auth','forbidden','setup'].includes(result.error)) {
      clearBoard(errors[result.error]);
      return;
    }
    if (Array.isArray(result.members)) showMembers(result.members);
    if (typeof result.changed==='boolean') {
      message.textContent = result.changed ? '権限を更新しました。' : '別の画面で変更済みです。最新の一覧を表示しています。';
      return;
    }
    if (Array.isArray(result.tasks)) {
      loadCategories(result.categories);
      if (!result.tasks.every(t => Number.isInteger(t.progress) && t.progress >= 0 && t.progress <= 100 && categories.has(t.category) && Object.hasOwn(states,t.status))) throw new Error();
      if (!result.error && action==='add') {
        $('category').value='';
        $('who').value='';
      }
      tasks = result.tasks;
      render();
    }
    if (result.error) {
      message.textContent = errors[result.error] || '処理に失敗しました。';
      if (message===$('sync')) message.className='error';
      return;
    }
    if (!Array.isArray(result.tasks)) throw new Error();
    $('loginError').textContent = '';
    $('pending').hidden = true;
    $('welcome').hidden = true;
    $('board').hidden = $('logout').hidden = false;
    editor.close();
    $('sync').textContent = '同期済み '+new Date().toLocaleTimeString('ja-JP');
  } catch {
    message.className = 'error';
    message.textContent = action==='list'?'読み込めませんでした。通信環境、GAS の公開設定を確認してください。':'保存結果を確認できません。更新して反映状況を確認してください。';
  } finally {
    controls.forEach(c=>c.disabled=false);
    busy = false;
  }
}

function openTask(t) {
  if (busy) return;
  before = t;
  editId = t ? t.id : crypto.randomUUID();
  refreshCategoryOptions();
  form.reset();
  if(!t && $('category').value) categorySelect.value=$('category').value;
  if(t) for(const el of form.elements) {
    if(!el.name) continue;
    if(el.type==='checkbox') el.checked=t[el.name];
    else el.value=t[el.name];
  }
  $('heading').textContent=t?'タスク編集':'タスク追加';
  $('del').hidden=!t;
  $('editError').textContent='';
  toggleCategoryInput();
  editor.showModal();
}
form.onsubmit = e=>{
  e.preventDefault();
  const task = Object.fromEntries(new FormData(form));
  if(task.category==='new') {
    const name=$('newCategory').value.trim().normalize('NFC');
    if (!name || name.length>40) {
      $('editError').textContent='カテゴリ名は1〜40文字で入力してください。';
      return;
    }
    const match=[...categories].find(([,v])=>v.normalize('NFKC').toLowerCase()===name.normalize('NFKC').toLowerCase());
    if (!match && !canCreateCategory) {
      $('editError').textContent='新しいカテゴリの追加には、管理者による GAS の更新が必要です。';
      return;
    }
    task.category=match ? match[0] : 'custom:'+name;
  }
  task.title=task.title.trim();
  task.assignee=task.assignee.trim();
  task.progress=Number(task.progress);
  task.milestone=form.elements.milestone.checked;
  task.id=editId;
  if(!task.title || (task.startDate && task.endDate && task.startDate>task.endDate)) {
    $('editError').textContent='タイトルを入力し、期限は開始日以降にしてください。';
    return;
  }
  request(before?'update':'add',{id:editId,before,task});
};
$('del').onclick=()=>{
  if(confirm('このタスクを全員の進捗表から削除しますか？')) request('delete',{id:editId,before});
};
$('add').onclick=()=>openTask();
$('cancel').onclick=()=>editor.close();
editor.oncancel=e=>{if(busy)e.preventDefault();};
for(const v of ['list','chart']) $(v).onclick=()=>{view=v;render();};
$('who').onchange=$('category').onchange=render;
$('logout').onclick=async()=>{
  const current = session;
  clearBoard('');
  try { await api({action:'logout',session:current}); } catch { /* Session expires on the server. */ }
};
initLogin();
$('invite').onclick=async()=>{
  const url=location.origin+location.pathname;
  try {
    await navigator.clipboard.writeText(url);
    $('copied').textContent='コピーしました。初回ログイン時に利用申請が届きます。';
  } catch { $('copied').textContent=url; }
};
$('check').onclick=$('refresh').onclick=()=>request('list');
setInterval(()=>{if(session && !document.hidden && !editor.open && !busy) request('list');},60000);
