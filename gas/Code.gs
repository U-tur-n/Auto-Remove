// Standalone Google Apps Script (V8). Run setup once as the owner.
// Paste the ID between /s/ and /exec from the Web App URL before running setup.
const DEPLOYMENT_ID = '';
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
    if (!/^[\w-]+$/.test(DEPLOYMENT_ID)) throw new Error('ウェブアプリの DEPLOYMENT_ID を設定してください。');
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
    const prefix = DEPLOYMENT_ID + '.';
    const current = props.getProperty('TEAM_KEY') || '';
    if (!current.startsWith(prefix) || current.length <= prefix.length) {
      props.setProperty('TEAM_KEY', prefix + Utilities.getUuid());
    }
    console.log('https://docs.google.com/spreadsheets/d/' + id + '/edit');
    console.log('共有キーは「プロジェクトの設定」→「スクリプト プロパティ」の TEAM_KEY です。');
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

// Public health checks must never return task data.
function doGet() {
  return reply_({error:'auth'});
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    require_(e.postData.contents.length < 60000);
    const req = JSON.parse(e.postData.contents);
    const props = PropertiesService.getScriptProperties();
    const key = props.getProperty('TEAM_KEY');
    if (!DEPLOYMENT_ID || !key || !key.startsWith(DEPLOYMENT_ID + '.') || key !== req.key) return reply_({error:'auth'});
    if (!lock.tryLock(10000)) return reply_({error:'busy'});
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
