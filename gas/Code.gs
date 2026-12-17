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
    if (props.getProperty('EDITOR_EMAILS') === null) {
      const owner = SpreadsheetApp.openById(id).getOwner();
      if (!owner || !owner.getEmail()) throw new Error('EDITOR_EMAILS を設定してください。');
      props.setProperty('EDITOR_EMAILS', owner.getEmail().toLowerCase());
    }
    props.deleteProperty('TEAM_KEY');
    console.log(configured_(props) ? '認証設定を確認しました。' : 'Google OAuth と EDITOR_EMAILS の設定を確認してください。');
  } finally {
    lock.releaseLock();
  }
}

function require_(ok) {
  if (!ok) throw new Error('invalid');
}

function validate_(t) {
  require_(t && typeof t.id === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(t.id));
  require_(CATEGORIES.includes(t.category) && STATES.includes(t.status));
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

function editors_(props) {
  return (props.getProperty('EDITOR_EMAILS') || '').toLowerCase().split(/[,;\s]+/).filter(Boolean);
}

function configured_(props) {
  return !!(props.getProperty('GOOGLE_CLIENT_ID') && props.getProperty('GOOGLE_CLIENT_SECRET')
    && props.getProperty('SHEET_ID') && editors_(props).length);
}

function doGet() {
  const props = PropertiesService.getScriptProperties();
  if (!configured_(props)) return reply_({error:'setup'});
  return reply_({clientId:props.getProperty('GOOGLE_CLIENT_ID')});
}

function login_(props, code) {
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
  const email = user.email.toLowerCase();
  if (!editors_(props).includes(email)) return reply_({error:'forbidden'});
  const session = Utilities.getUuid() + Utilities.getUuid();
  CacheService.getScriptCache().put('login:' + session, email, SESSION_SECONDS);
  return reply_({session, email});
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    require_(e.postData.contents.length < 60000);
    const req = JSON.parse(e.postData.contents);
    const props = PropertiesService.getScriptProperties();
    if (!configured_(props)) return reply_({error:'setup'});
    if (req.action === 'login') return login_(props, req.code);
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
    const email = cache.get(cacheKey);
    if (!email) return reply_({error:'auth'});
    if (!editors_(props).includes(email)) {
      cache.remove(cacheKey);
      return reply_({error:'forbidden'});
    }
    const sheet = SpreadsheetApp.openById(props.getProperty('SHEET_ID')).getSheetByName('Tasks');
    let tasks = read_(sheet);
    if (req.action !== 'list') {
      const index = tasks.findIndex(t => t.id === req.id);
      // Compare only the row being edited, allowing independent edits elsewhere.
      if (req.action === 'add') {
        if (index !== -1) return reply_({error:'conflict',tasks});
      } else {
        require_(['update','delete'].includes(req.action));
        if (index < 0 || !req.before || FIELDS.some(k => tasks[index][k] !== req.before[k])) {
          return reply_({error:'conflict',tasks});
        }
      }
      if (req.action === 'delete') {
        sheet.deleteRow(index + 2);
      } else {
        const task = validate_(req.task);
        require_(req.id === task.id);
        write_(sheet, (index < 0 ? tasks.length : index) + 2, [task]);
      }
      SpreadsheetApp.flush();
      tasks = read_(sheet);
    }
    return reply_({tasks});
  } catch (err) {
    return reply_({error:err.message === 'invalid' ? 'invalid' : 'server'});
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}
