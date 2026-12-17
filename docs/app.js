'use strict';
const cats = {bno:'9軸（BNO）',attitude:'姿勢表示',cato:'異常燃焼判定（CATO）',hardware:'ハードウェア',test:'試験'};
const colors = {bno:'#3569cd',attitude:'#8151cc',cato:'#c4473d',hardware:'#b36a09',test:'#12826e'};
const states = {not_started:'未着手',in_progress:'進行中',done:'完了',blocked:'停滞中'};
const $ = id => document.getElementById(id);
const form = $('edit'), editor = $('editor'), login = $('login');
const esc = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const format = s => s ? esc(s.replaceAll('-','/')) : '未設定';
const day = s => Date.parse(s)/86400000;
function today() {
  const now = new Date();
  return Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())/86400000;
}
let tasks = [], view = 'chart', before, editId, busy = false, connected = false;
const endpoint = /^https:\/\/script\.google\.com\/macros\/s\/([\w-]+)\/exec$/;
let connection;
function parseConnection(value) {
  // Never select a secret's destination from the page URL.
  if (endpoint.test(value)) return {url:value, readOnly:true};
  const match = /^([\w-]+)\.([\w-]+)$/.exec(value);
  if (!match) return null;
  return {url:'https://script.google.com/macros/s/'+match[1]+'/exec', key:value, readOnly:false};
}
for (const [k,v] of Object.entries(cats)) {
  $('category').add(new Option(v,k));
  form.elements.category.add(new Option(v,k));
}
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
  return `<em style="color:${colors[t.category]}">${cats[t.category]}</em> ${esc(t.title)}${t.milestone?' ◆':''}`;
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
  auth:'共有キーを確認してください。', busy:'他の操作を処理中です。少し待ってから再度お試しください。',
  invalid:'入力内容またはシートの形式を確認してください。',server:'GAS 側の設定と実行履歴を確認してください。',
  conflict:'このタスクはすでに変更されています。入力内容を控え、キャンセルして最新の状態を確認してください。'
};
async function request(action, data={}) {
  if (busy || !connection || (connection.readOnly && action!=='list')) return;
  busy = true;
  const controls = document.querySelectorAll('button, #edit input, #edit textarea, #edit select, #login input');
  controls.forEach(c=>c.disabled=true);
  const message = editor.open ? $('editError') : connected ? $('sync') : $('loginError');
  message.textContent = action==='list'?'読み込み中…':'保存中…';
  $('sync').className = '';
  const controller = new AbortController();
  const timeout = setTimeout(()=>controller.abort(),30000);
  try {
    const options = {credentials:'omit', signal:controller.signal, cache:'no-store'};
    if (!connection.readOnly) Object.assign(options, {
      method:'POST',
      headers:{'Content-Type':'text/plain;charset=UTF-8'},
      body:JSON.stringify({action,key:connection.key,...data})
    });
    const response = await fetch(connection.url,options);
    if (!response.ok) throw new Error();
    const result = await response.json();
    if (connection.readOnly && result.error==='auth') {
      message.textContent='共有キーが必要です。管理者から受け取った TEAM_KEY を入力してください。';
      return;
    }
    if (result.error==='Unknown action') {
      message.textContent='GAS が共有キーに未対応です。管理者にデプロイの更新を依頼してください。';
      return;
    }
    if (Array.isArray(result.tasks)) {
      if (!result.tasks.every(t => Number.isInteger(t.progress) && t.progress >= 0 && t.progress <= 100 && Object.hasOwn(cats,t.category) && Object.hasOwn(states,t.status))) throw new Error();
      tasks = result.tasks;
      render();
    }
    if(result.error) {
      message.textContent = errors[result.error] || '処理に失敗しました。';
      if (message===$('sync')) message.className='error';
      return;
    }
    if(!Array.isArray(result.tasks)) throw new Error();
    connected = true;
    login.reset();
    $('loginError').textContent = '';
    $('readOnly').hidden = !connection.readOnly;
    $('fields').disabled = $('add').hidden = $('save').hidden = $('invite').hidden = connection.readOnly;
    if (connection.readOnly) {
      $('help').textContent='タスクを選択すると詳細を確認できます。編集には認証対応の GAS と共有キーが必要です。';
      $('cancel').textContent='閉じる';
    }
    $('welcome').hidden = true;
    $('board').hidden = $('logout').hidden = false;
    editor.close();
    $('sync').textContent = '同期済み '+new Date().toLocaleTimeString('ja-JP');
  } catch {
    message.className = 'error';
    message.textContent = action==='list'?'読み込めませんでした。通信環境、URL、GAS の公開設定を確認してください。':'保存結果を確認できません。更新して反映状況を確認してください。';
  } finally {
    clearTimeout(timeout);
    controls.forEach(c=>c.disabled=false);
    busy = false;
  }
}

function openTask(t) {
  if (busy) return;
  before = t;
  editId = t ? t.id : crypto.randomUUID();
  form.reset();
  if(t) for(const el of form.elements) {
    if(!el.name) continue;
    if(el.type==='checkbox') el.checked=t[el.name];
    else el.value=t[el.name];
  }
  $('heading').textContent=connection.readOnly?'タスク詳細':t?'タスク編集':'タスク追加';
  $('del').hidden=connection.readOnly || !t;
  $('editError').textContent='';
  editor.showModal();
}
form.onsubmit = e=>{
  e.preventDefault();
  const task = Object.fromEntries(new FormData(form));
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
login.onsubmit=e=>{
  e.preventDefault();
  if (busy) return;
  connection = parseConnection(login.elements.key.value.trim());
  if (!connection) {
    $('loginError').textContent='共有キーの全文、または旧版のウェブアプリ URL（末尾が /exec）を入力してください。';
    return;
  }
  request('list');
};
$('logout').onclick=()=>{login.reset();location.reload();};
$('invite').onclick=async()=>{
  const url=location.origin+location.pathname;
  try {
    await navigator.clipboard.writeText(url);
    $('copied').textContent='コピーしました。共有キーは別途お知らせください。';
  } catch { $('copied').textContent=url; }
};
$('refresh').onclick=()=>request('list');
setInterval(()=>{if(connected && !document.hidden && !editor.open && !busy) request('list');},60000);
