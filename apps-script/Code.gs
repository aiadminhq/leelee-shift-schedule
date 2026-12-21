/**
 * 李李班表與業績助手 × Google 試算表 同步後端（Google Apps Script）
 *
 * 安裝步驟請見 apps-script/README.md。簡述：
 *   1. 建立一份新的 Google 試算表 →「擴充功能 → Apps Script」→ 貼上本檔全部內容並儲存
 *   2. 在編輯器上方選擇函式 setup → 執行（第一次需授權），執行紀錄會顯示「同步密碼」
 *   3.「部署 → 新增部署作業 → 網頁應用程式」：執行身分＝我，存取權＝所有人 → 複製網址
 *   4. 在 App「設定 → 雲端同步」貼上網址與同步密碼
 *
 * 資料規則：
 *   - 「每日紀錄」一天一列；以「更新時間」決定新舊（較新者勝）。
 *   - 在試算表直接修改 B–F 欄（班別、業績、VIP 數、備註），會自動更新該列「更新時間」，下次 App 同步時會帶回手機。
 *   - H（VIP 獎金）、I（當日總計）、J（月份）為整欄公式，請勿手動輸入。
 *   - 「設定」B2 為 VIP 單筆獎金，修改後全表重算並同步回 App。
 */

const SHEET_DAYS = '每日紀錄';
const SHEET_CFG = '設定';
const SHEET_MONTH = '月統計';
const SHEET_APP = '_app';
const HEAD = ['日期', '班別代號', '班別名稱', '當日業績', '成交 VIP 數', '備註', '更新時間', 'VIP 獎金', '當日總計', '月份'];
// A–G 為資料欄（App 寫入），H–J 為整欄公式
const COL = { date: 1, shift: 2, shiftName: 3, amount: 4, vip: 5, note: 6, at: 7 };

/* ---------- 一次性安裝 ---------- */
function setup() {
  const ss = SpreadsheetApp.getActive();
  ensureSheets_(ss);
  const props = PropertiesService.getScriptProperties();
  let token = props.getProperty('TOKEN');
  if (!token) {
    token = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
    props.setProperty('TOKEN', token);
  }
  Logger.log('同步密碼（貼到 App 設定）：' + token);
  return token;
}

/** 需要更換同步密碼時執行（舊密碼立即失效） */
function resetToken() {
  PropertiesService.getScriptProperties().deleteProperty('TOKEN');
  return setup();
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('李李助手')
    .addItem('顯示同步密碼', 'showToken_')
    .addItem('重建工作表與公式', 'setup')
    .addToUi();
}

function showToken_() {
  const t = PropertiesService.getScriptProperties().getProperty('TOKEN') || setup();
  SpreadsheetApp.getUi().alert('同步密碼：' + t + '\n\n請只貼到李李助手 App 的「設定 → 雲端同步」，勿外流。');
}

function ensureSheets_(ss) {
  let d = ss.getSheetByName(SHEET_DAYS);
  if (!d) d = ss.insertSheet(SHEET_DAYS, 0);
  d.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold').setBackground('#20212A').setFontColor('#ECEDF3');
  d.setFrozenRows(1);
  d.getRange('A:A').setNumberFormat('@');
  d.getRange('D:E').setNumberFormat('#,##0');
  d.getRange('H:I').setNumberFormat('#,##0');
  d.getRange('G:G').setNumberFormat('0');
  // 範本（.xlsx 匯入）已在 H–J 每列放公式；沒有時才改用整欄 ARRAYFORMULA
  if (!d.getRange('H2').getFormula()) {
    d.getRange('H1').setFormula('={"VIP 獎金";ARRAYFORMULA(IF(A2:A="",,N(E2:E)*\'' + SHEET_CFG + '\'!$B$2))}');
    d.getRange('I1').setFormula('={"當日總計";ARRAYFORMULA(IF(A2:A="",,N(D2:D)+N(H2:H)))}');
    d.getRange('J1').setFormula('={"月份";ARRAYFORMULA(IF(A2:A="",,LEFT(A2:A,7)))}');
  }
  d.getRange('B1:F1').setBackground('#F4C350').setFontColor('#101116');
  d.hideColumns(COL.at);
  d.setColumnWidths(1, 10, 110);
  d.setColumnWidth(COL.note, 180);

  let c = ss.getSheetByName(SHEET_CFG);
  if (!c) {
    c = ss.insertSheet(SHEET_CFG);
    c.getRange('A1:B3').setValues([['項目', '值'], ['VIP 單筆獎金（元）', 700], ['暱稱', '李李']]);
    c.getRange('A1:B1').setFontWeight('bold');
    c.getRange('B2').setNumberFormat('#,##0').setBackground('#F4C350');
    c.getRange('A5').setValue('修改 B2 後「每日紀錄」的 VIP 獎金與總計會即時重算，並同步回 App。');
  }

  let m = ss.getSheetByName(SHEET_MONTH);
  if (!m) m = ss.insertSheet(SHEET_MONTH);
  // 用 UNIQUE＋SUMIF（QUERY 在業績欄全空白時會把欄位判成文字而無法加總）
  if (!m.getRange('B2').getFormula()) {
    const D = "'" + SHEET_DAYS + "'!";
    m.getRange('A1:F1').setValues([['月份', '業績總額', 'VIP 數', 'VIP 獎金', '本月總計', '有業績天數']]);
    m.getRange('A2:F2').setFormulas([[
      '=SORT(UNIQUE(FILTER(' + D + 'J2:J,' + D + 'J2:J<>"")),1,FALSE)',
      '=ARRAYFORMULA(IF(A2:A="",,SUMIF(' + D + 'J2:J,A2:A,' + D + 'D2:D)))',
      '=ARRAYFORMULA(IF(A2:A="",,SUMIF(' + D + 'J2:J,A2:A,' + D + 'E2:E)))',
      '=ARRAYFORMULA(IF(A2:A="",,SUMIF(' + D + 'J2:J,A2:A,' + D + 'H2:H)))',
      '=ARRAYFORMULA(IF(A2:A="",,SUMIF(' + D + 'J2:J,A2:A,' + D + 'I2:I)))',
      '=ARRAYFORMULA(IF(A2:A="",,COUNTIFS(' + D + 'J2:J,A2:A,' + D + 'D2:D,">0")))'
    ]]);
  }
  m.getRange('B:F').setNumberFormat('#,##0');

  let a = ss.getSheetByName(SHEET_APP);
  if (!a) {
    a = ss.insertSheet(SHEET_APP);
    a.getRange('A1:B1').setValues([['{}', -1]]);
    a.hideSheet();
  }
}

/* ---------- 試算表手動修改 → 標記更新時間 ---------- */
function onEdit(e) {
  if (!e || !e.range) return;
  const sh = e.range.getSheet(), name = sh.getName(), r = e.range.getRow(), c = e.range.getColumn();
  const now = Date.now();
  if (name === SHEET_DAYS && r >= 2 && c <= COL.note) {
    const n = e.range.getNumRows();
    sh.getRange(r, COL.at, n, 1).setValues(Array(n).fill([now]));
  } else if (name === SHEET_CFG && r >= 2 && r <= 3) {
    const a = e.source.getSheetByName(SHEET_APP);
    if (a) a.getRange('B1').setValue(now);
  }
}

/* ---------- Web App API ---------- */
function doGet() {
  return json_({ ok: true, app: 'leelee-sheets', hint: '請用 App 的「雲端同步」連線（POST）' });
}

function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'bad_json' }); }
  const token = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!token || body.token !== token) return json_({ ok: false, error: 'unauthorized' });

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return json_({ ok: false, error: 'busy' });
  try {
    const ss = SpreadsheetApp.getActive();
    ensureBasic_(ss);
    const days = upsertDays_(ss, Array.isArray(body.days) ? body.days : []);
    const cfg = syncCfg_(ss, body.cfg);
    return json_({ ok: true, rows: days, cfg: cfg, serverTime: Date.now() });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function ensureBasic_(ss) {
  if (!ss.getSheetByName(SHEET_DAYS) || !ss.getSheetByName(SHEET_CFG) || !ss.getSheetByName(SHEET_APP)) ensureSheets_(ss);
}

function dateStr_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return String(v || '').trim();
}

function upsertDays_(ss, incoming) {
  const sh = ss.getSheetByName(SHEET_DAYS);
  const last = lastDataRow_(sh);
  const vals = last >= 2 ? sh.getRange(2, 1, last - 1, COL.at).getValues() : [];
  const index = {};
  vals.forEach((row, i) => { const d = dateStr_(row[0]); if (/^\d{4}-\d{2}-\d{2}$/.test(d)) index[d] = i; });

  const appended = [];
  let changed = false;
  incoming.forEach(x => {
    const d = String(x.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    const at = Number(x.at) || 0;
    const rec = [d, String(x.shift || ''), String(x.shiftName || ''), num_(x.amount) || '', num_(x.vipCount) || '', String(x.note || '').slice(0, 200), at];
    if (d in index) {
      const i = index[d];
      if (i >= 0 && at > (Number(vals[i][COL.at - 1]) || 0)) { vals[i] = rec; changed = true; }
    } else {
      index[d] = -1;
      appended.push(rec);
    }
  });

  // 只寫 A–G 資料欄，H–J 的整欄公式不受影響
  if (changed && vals.length) sh.getRange(2, 1, vals.length, COL.at).setValues(vals);
  if (appended.length) {
    sh.getRange(lastDataRow_(sh) + 1, 1, appended.length, COL.at).setValues(appended);
    const n = lastDataRow_(sh) - 1;
    if (n > 1) sh.getRange(2, 1, n, COL.at).sort({ column: 1, ascending: true });
  }

  const n = lastDataRow_(sh) - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, COL.at).getValues()
    .map(r => ({ date: dateStr_(r[0]), shift: String(r[1] || ''), amount: num_(r[3]), vipCount: num_(r[4]), note: String(r[5] || ''), at: Number(r[6]) || 0 }))
    .filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.date));
}

function syncCfg_(ss, incoming) {
  const a = ss.getSheetByName(SHEET_APP), c = ss.getSheetByName(SHEET_CFG);
  let stored = {}; try { stored = JSON.parse(a.getRange('A1').getValue() || '{}'); } catch (err) { stored = {}; }
  let storedAt = Number(a.getRange('B1').getValue());
  if (!isFinite(storedAt)) storedAt = -1;

  if (incoming && incoming.data && typeof incoming.data === 'object' && (Number(incoming.at) || 0) > storedAt) {
    stored = incoming.data;
    storedAt = Number(incoming.at) || 0;
    a.getRange('A1:B1').setValues([[JSON.stringify(stored), storedAt]]);
    if (typeof stored.vipBonusUnit === 'number') c.getRange('B2').setValue(stored.vipBonusUnit);
    if (stored.nickname) c.getRange('B3').setValue(stored.nickname);
  }
  // 「設定」工作表為主管可見的權威值
  const unit = num_(c.getRange('B2').getValue());
  const nick = String(c.getRange('B3').getValue() || '').trim();
  const out = Object.assign({}, stored, { vipBonusUnit: unit });
  if (nick) out.nickname = nick;
  return { data: out, at: storedAt };
}

/** A 欄最後一列有日期的列號（範本在 H–J 預填公式，不能用 getLastRow） */
function lastDataRow_(sh) {
  const max = sh.getLastRow();
  if (max < 2) return 1;
  const a = sh.getRange(2, 1, max - 1, 1).getValues();
  for (let i = a.length - 1; i >= 0; i--) if (String(a[i][0]).trim() !== '') return i + 2;
  return 1;
}

function num_(v) { const n = Math.round(Number(String(v).replace(/[^\d.-]/g, ''))); return isFinite(n) && n > 0 ? n : 0; }

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
