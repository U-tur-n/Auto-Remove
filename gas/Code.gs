// Run setup once as the owner. Keep credentials in Script Properties.
// Set this to reuse an existing spreadsheet with a Tasks tab.
const TARGET_SHEET_ID = '';
const INITIAL = [];
const FIELDS = ['id','category','assignee','title','startDate','endDate','progress','status','milestone','note'];
const CATEGORIES = ['bno','attitude','cato','hardware','test'];
const STATES = ['not_started','in_progress','done','blocked'];

function setup() {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const props = PropertiesService.getScriptProperties();
    let id = TARGET_SHEET_ID || props.getProperty('SHEET_ID');
    if (id) {
      const sheet = SpreadsheetApp.openById(id).getSheetByName('Tasks');
      if (!sheet) throw new Error('Tasks タブを確認してください。');
      read_(sheet);
    }
    if (!id) {
      const book = SpreadsheetApp.create('チームプロジェクト進捗表');
      const sheet = book.getSheets()[0].setName('Tasks');
      sheet.getRange(1,1,1,FIELDS.length).setValues([FIELDS])
        .setBackground('#204a71').setFontColor('#ffffff').setFontWeight('bold');
      sheet.setFrozenRows(1);
      sheet.setColumnWidths(1, FIELDS.length, 125);
      sheet.setColumnWidth(4, 390);
      sheet.setColumnWidth(10, 440);
      if (INITIAL.length) write_(sheet, 2, INITIAL.map(task => validate_(task)));
      SpreadsheetApp.flush();
      id = book.getId();
    }
    props.setProperty('SHEET_ID', id);
    const owner = SpreadsheetApp.openById(id).getOwner();
    if (!owner || !owner.getEmail()) throw new Error('シートの所有者を確認できません。');
    const email = owner.getEmail().toLowerCase();
    if (props.getProperty('ADMIN_EMAIL') !== email) props.deleteProperty('ADMIN_SUB');
    props.setProperty('ADMIN_EMAIL',email);
    props.deleteProperty('TEAM_KEY');
    console.log(configured_(props) ? '認証設定を確認しました。' : 'Google OAuth の設定を確認してください。');
  } finally {
    lock.releaseLock();
  }
}

function require_(ok) {
  if (!ok) throw new Error('invalid');
}

const DEFAULT_NAMES = ['9軸（BNO）','姿勢表示','異常燃焼判定（CATO）','ハードウェア','試験'];

function validCategory_(id) {
  if (CATEGORIES.includes(id)) return true;
  if (typeof id !== 'string' || !id.startsWith('custom:')) return false;
  const name = id.slice(7);
  return name.length > 0 && name.length <= 40 && name === name.trim() && !/[\x00-\x1f\x7f]/.test(name);
}

// Keep the catalog in the same spreadsheet, independent of task deletion.
// Called under the script lock so simultaneous additions reuse the first spelling.
function catalog_(book, tasks) {
  const tab = book.getSheetByName('Categories');
  const ids = new Set(tasks.map(t=>t.category).filter(id=>id.startsWith('custom:')));
  if (tab) {
    const [header,...rows] = tab.getDataRange().getDisplayValues();
    require_(header && header[0]==='category');
    for (const [id] of rows) {
      if (id) {
        require_(validCategory_(id) && id.startsWith('custom:'));
        ids.add(id);
      }
    }
  }
  return [...ids].map(id=>id.slice(7));
}

function resolveCategory_(book, names, id) {
  if (CATEGORIES.includes(id)) return id;
  const name = id.slice(7).normalize('NFC');
  const fold = text=>text.normalize('NFKC').toLowerCase();
  const key = fold(name);
  const index = DEFAULT_NAMES.findIndex(n=>fold(n)===key);
  if (index>=0) return CATEGORIES[index];
  const existing = names.find(n=>fold(n)===key);
  if (existing) return 'custom:'+existing;
  let tab = book.getSheetByName('Categories');
  if (!tab) {
    tab = book.insertSheet('Categories');
    tab.appendRow(['category']);
    tab.setFrozenRows(1);
    tab.setColumnWidth(1,320);
  }
  tab.appendRow(['custom:'+name]);
  names.push(name);
  return 'custom:'+name;
}

function validate_(t) {
  require_(t && typeof t.id === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(t.id));
  require_(validCategory_(t.category) && STATES.includes(t.status));
  require_(typeof t.title === 'string' && t.title.trim() && t.title.length <= 300);
  require_(typeof t.assignee === 'string' && t.assignee.length <= 100);
  require_(typeof t.note === 'string' && t.note.length <= 5000);
  require_(typeof t.milestone === 'boolean');
  require_(Number.isInteger(t.progress) && t.progress >= 0 && t.progress <= 100);
  for (const date of [t.startDate,t.endDate]) {
    if (date === '') continue;
    require_(typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date)
      && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10) === date);
  }
  require_(!t.startDate || !t.endDate || t.startDate <= t.endDate);
  if (t.status === 'done') t.progress = 100;
  return t;
}

function write_(sheet, row, tasks) {
  // Text format preserves ISO dates. Escape formula and quote prefixes.
  const rows = tasks.map(t => FIELDS.map(k => {
    const s = String(t[k]);
    return /^[=']/.test(s) ? "'" + s : s;
  }));
  sheet.getRange(row,1,rows.length,FIELDS.length).setNumberFormat('@').setValues(rows);
}

function read_(sheet) {
  const [header,...rows] = sheet.getDataRange().getDisplayValues();
  require_(FIELDS.every((k,i) => header[i] === k));
  return rows.map(row => {
    const task = {};
    FIELDS.forEach((k,i) => task[k] = row[i]);
    task.progress = Number(task.progress);
    require_(/^(true|false)$/i.test(task.milestone));
    task.milestone = task.milestone.toLowerCase() === 'true';
    return validate_(task);
  });
}

function reply_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

// Only the server exchanges authorization codes. Never accept a browser-supplied
// email address or access token as proof of identity.
const PAGE_ORIGIN = 'https://u-tur-n.github.io';
const SESSION_SECONDS = 3600;

function members_(props) {
  const all = props.getProperties();
  return Object.keys(all).filter(k => k.startsWith('member:')).map(k => {
    const entry = JSON.parse(all[k]);
    return {subject:k.slice(7), email:entry.email, status:entry.status, revision:entry.revision, requested:entry.requested};
  });
}

// The caller holds the script lock. Each application has a distinct revision.
// Revoking a membership invalidates every session created under that revision.
function register_(props, user) {
  const email = user.email.trim().toLowerCase();
  const subject = user.sub;
  require_(typeof subject === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(subject));
  const owner = email === props.getProperty('ADMIN_EMAIL');
  let revision;
  if (owner) {
    const admin = props.getProperty('ADMIN_SUB');
    if (admin && admin !== subject) return reply_({error:'forbidden'});
    if (!admin) props.setProperty('ADMIN_SUB',subject);
    revision = 'owner';
  } else {
    const key = 'member:' + subject;
    const current = JSON.parse(props.getProperty(key) || 'null');
    if (!current || current.email !== email) {
      const members = members_(props);
      if (members.length >= 300 || members.filter(m=>m.status==='pending').length >= 100) {
        return reply_({error:'capacity'});
      }
      revision = Utilities.getUuid();
      props.setProperty(key, JSON.stringify({email,revision,status:'pending',requested:Date.now()}));
    } else {
      revision = current.revision;
    }
  }
  const session = Utilities.getUuid() + Utilities.getUuid();
  CacheService.getScriptCache().put('login:' + session, JSON.stringify({subject,email,revision}), SESSION_SECONDS);
  return reply_({session,email});
}

function decide_(props, req) {
  require_(typeof req.subject === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(req.subject));
  const key = 'member:' + req.subject;
  const member = JSON.parse(props.getProperty(key) || 'null');
  const expected = req.action === 'revoke' ? 'approved' : 'pending';
  if (!member || member.revision !== req.revision || member.status !== expected) return false;
  if (req.action === 'approve') {
    member.status = 'approved';
    props.setProperty(key, JSON.stringify(member));
  } else {
    props.deleteProperty(key);
  }
  return true;
}

function configured_(props) {
  return !!(props.getProperty('GOOGLE_CLIENT_ID') && props.getProperty('GOOGLE_CLIENT_SECRET')
    && props.getProperty('SHEET_ID') && props.getProperty('ADMIN_EMAIL'));
}

function doGet() {
  const props = PropertiesService.getScriptProperties();
  if (!configured_(props)) return reply_({error:'setup'});
  return reply_({clientId:props.getProperty('GOOGLE_CLIENT_ID')});
}

function login_(props, code, lock) {
  if (typeof code !== 'string' || !code || code.length > 4096) return reply_({error:'auth'});
  const exchange = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method:'post', followRedirects:false, muteHttpExceptions:true,
    payload:{
      code, client_id:props.getProperty('GOOGLE_CLIENT_ID'),
      client_secret:props.getProperty('GOOGLE_CLIENT_SECRET'),
      redirect_uri:PAGE_ORIGIN, grant_type:'authorization_code'
    }
  });
  if (exchange.getResponseCode() !== 200) return reply_({error:'oauth'});
  const token = JSON.parse(exchange.getContentText()).access_token;
  if (!token) return reply_({error:'auth'});
  const profile = UrlFetchApp.fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers:{Authorization:'Bearer ' + token}, followRedirects:false, muteHttpExceptions:true
  });
  if (profile.getResponseCode() !== 200) return reply_({error:'auth'});
  const user = JSON.parse(profile.getContentText());
  if (!user.sub || user.email_verified !== true || typeof user.email !== 'string') {
    return reply_({error:'auth'});
  }
  if (!lock.tryLock(10000)) return reply_({error:'busy'});
  return register_(props, user);
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    require_(e.postData.contents.length < 60000);
    const req = JSON.parse(e.postData.contents);
    const props = PropertiesService.getScriptProperties();
    if (!configured_(props)) return reply_({error:'setup'});
    if (req.action === 'login') return login_(props, req.code, lock);
    if (typeof req.session !== 'string' || !/^[a-f0-9-]{72}$/.test(req.session)) {
      return reply_({error:'auth'});
    }
    const cache = CacheService.getScriptCache();
    const cacheKey = 'login:' + req.session;
    if (req.action === 'logout') {
      cache.remove(cacheKey);
      return reply_({ok:true});
    }
    if (!lock.tryLock(10000)) return reply_({error:'busy'});
    const identity = JSON.parse(cache.get(cacheKey) || 'null');
    if (!identity) return reply_({error:'auth'});
    const {subject,email,revision} = identity;
    const admin = revision === 'owner' && subject === props.getProperty('ADMIN_SUB')
      && email === props.getProperty('ADMIN_EMAIL');
    if (!admin) {
      const member = JSON.parse(props.getProperty('member:' + subject) || 'null');
      if (!member || member.email !== email || member.revision !== revision) {
        cache.remove(cacheKey);
        return reply_({error:'forbidden'});
      }
      if (member.status !== 'approved') return reply_({error:'pending'});
    }
    if (['approve','reject','revoke'].includes(req.action)) {
      if (!admin) return reply_({error:'forbidden'});
      const changed = decide_(props,req);
      return reply_({members:members_(props), changed});
    }
    const book = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
    const sheet = book.getSheetByName('Tasks');
    let tasks = read_(sheet);
    const categories = catalog_(book,tasks);
    if (req.action !== 'list') {
      const index = tasks.findIndex(t => t.id === req.id);
      // Compare only the row being edited, allowing independent edits elsewhere.
      if (req.action === 'add') {
        if (index !== -1) return reply_({error:'conflict',tasks,categories});
      } else {
        require_(['update','delete'].includes(req.action));
        if (index < 0 || !req.before || FIELDS.some(k => tasks[index][k] !== req.before[k])) {
          return reply_({error:'conflict',tasks,categories});
        }
      }
      if (req.action === 'delete') {
        sheet.deleteRow(index + 2);
      } else {
        const task = validate_(req.task);
        require_(req.id === task.id);
        task.category = resolveCategory_(book,categories,task.category);
        write_(sheet, (index < 0 ? tasks.length : index) + 2, [task]);
      }
      SpreadsheetApp.flush();
      tasks = read_(sheet);
    }
    return reply_(admin ? {tasks,categories,members:members_(props)} : {tasks,categories});
  } catch (err) {
    return reply_({error:err.message === 'invalid' ? 'invalid' : 'server'});
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}
