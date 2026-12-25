// 資料存在手機瀏覽器的 localStorage。
// hp-settings：排程設定
// hp-days：每天一筆 { blocks: 當天排定的習慣區塊快照, log: { [key]: 'done' | 'skip' }, up?: { at 起床, goal 當時的目標 } }（up 是當天第幾分鐘）
import { DEFAULT_SETTINGS, HABITS, plan } from './planner.js';
import { onTime } from './rise.js';

const K_SET = 'hp-settings';
const K_DAYS = 'hp-days';
const K_WEEKS = 'hp-weeks'; // 每週模板，格式見 weeks.js

const read = (k) => {
  try { return JSON.parse(localStorage.getItem(k)); } catch { return null; }
};
const write = (k, v) => {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 空間不足或被停用 */ }
};

export const clone = (o) => JSON.parse(JSON.stringify(o));

export function loadSettings() {
  const v = read(K_SET);
  return v && v.sh ? { ...clone(DEFAULT_SETTINGS), ...v } : clone(DEFAULT_SETTINGS);
}
export const saveSettings = (s) => write(K_SET, s);

export const loadWeeks = () => ({ list: [], def: '', weeks: {}, at: '', ...read(K_WEEKS) });
export const saveWeeks = (v) => write(K_WEEKS, v);

let days = read(K_DAYS) || {};
const saveDays = () => write(K_DAYS, days);

// ---- 日期工具（一律用本地時間，不用 toISOString）----
export const dateKey = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const parseKey = (k) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const wd = (d) => (d.getDay() + 6) % 7; // 週一 = 0
export const mondayOf = (d) => addDays(d, -wd(d));
export const today = () => {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate());
};

const habitBlocks = (planRes, d) =>
  planRes.bl
    .filter((b) => b.d === wd(d) && HABITS.includes(b.ty))
    .map(({ key, ty, a, b, lb }) => ({ key, ty, a, b, lb }));

// 取得某天的紀錄。今天第一次打開時，把當下的排程存成快照，之後改設定也不會改到已經過去的日子。
export function getDay(d, planRes, create = false) {
  const k = dateKey(d);
  if (days[k]) return days[k];
  const v = { blocks: habitBlocks(planRes, d), log: {} };
  if (create) { days[k] = v; saveDays(); }
  return v;
}

// 改了設定之後，今天還沒打卡的區塊跟著新排程更新；已經打卡的保留原樣
export function refreshToday(planRes) {
  const d = today();
  const k = dateKey(d);
  const old = days[k];
  const kept = old ? old.blocks.filter((b) => old.log[b.key]) : [];
  const fresh = habitBlocks(planRes, d).filter((b) => !kept.some((x) =>
    (b.a < x.b && x.a < b.b) || (b.ty === x.ty && (b.ty === 'gym' || b.ty === 'ball'))));
  days[k] = {
    ...old, // 起床時間等其他紀錄照留
    blocks: [...kept, ...fresh].sort((x, y) => x.a - y.a),
    log: Object.fromEntries(kept.map((b) => [b.key, old.log[b.key]])),
  };
  saveDays();
}

// 手動改了今天的某個區塊：打卡狀態跟著搬；to 為 null 代表刪掉或移到別天
export function moveToday(key, to) {
  const day = days[dateKey(today())];
  const b = day && day.blocks.find((x) => x.key === key);
  if (!b || !day.log[key]) return;
  const status = day.log[key];
  delete day.log[key];
  if (to) {
    Object.assign(b, { a: to.a, b: to.b, key: `${b.ty}-${to.a}` });
    day.log[b.key] = status;
  }
  saveDays();
}

export function setStatus(d, key, status, planRes) {
  const day = getDay(d, planRes, true);
  if (day.log[key] === status) delete day.log[key];
  else day.log[key] = status;
  saveDays();
}

// 起床打卡；up 為 null 代表取消
export function setUp(d, up, planRes) {
  const day = getDay(d, planRes, true);
  if (up) day.up = up; else delete day.up;
  saveDays();
}

// 連續準時起床天數：今天還沒打卡不算斷，過去沒打卡或太晚就斷
export function upStreak() {
  let d = today();
  let n = 0;
  if (!days[dateKey(d)]?.up) d = addDays(d, -1);
  for (;; d = addDays(d, -1)) {
    const up = days[dateKey(d)]?.up;
    if (!up || !onTime(up)) return n;
    n++;
  }
}

const firstDay = () => {
  const ks = Object.keys(days).sort();
  return ks.length ? parseKey(ks[0]) : today();
};

const dayDone = (day, type) => {
  const bs = day.blocks.filter((b) => !type || b.ty === type);
  if (!bs.length) return null; // 這天沒排，不算斷也不算加
  const done = bs.filter((b) => day.log[b.key] === 'done').length;
  return type ? done === bs.length : done / bs.length >= 0.8;
};

// 連續天數：type 為空時算整體（當天完成 80% 以上）
export function streak(planRes, type) {
  const start = firstDay();
  let d = today();
  let n = 0;
  const t0 = dayDone(getDay(d, planRes), type);
  if (t0 === true) n++;
  d = addDays(d, -1);
  while (d >= start) {
    const r = dayDone(getDay(d, planRes), type);
    if (r === false) break;
    if (r === true) n++;
    d = addDays(d, -1);
  }
  return n;
}

// 換週之前，把那一週沒打開 APP 的日子也存成快照，之後換了班表才不會改到過去
export function keepWeek(monday, planRes) {
  const start = firstDay();
  for (let i = 0; i < 7; i++) {
    const d = addDays(monday, i);
    if (d >= start && d < today()) getDay(d, planRes, true);
  }
}

// 每週回顧：某週一開始的七天，計畫 vs 實際
export function weekReview(monday, planRes) {
  const t = today();
  const start = firstDay(); // 開始用 APP 之前的日子不算
  const rows = Object.fromEntries(HABITS.map((h) => [h, { plan: 0, done: 0, skip: 0 }]));
  const perDay = [];
  const up = { ok: 0, n: 0 }; // 起床：準時天數、有打卡的天數
  for (let i = 0; i < 7; i++) {
    const d = addDays(monday, i);
    if (d > t || d < start) { perDay.push(null); continue; }
    const day = getDay(d, planRes);
    if (day.up) { up.n++; if (onTime(day.up)) up.ok++; }
    let p = 0, dn = 0;
    for (const b of day.blocks) {
      const h = (b.b - b.a) / 2;
      rows[b.ty].plan += h;
      p += h;
      if (day.log[b.key] === 'done') { rows[b.ty].done += h; dn += h; }
      if (day.log[b.key] === 'skip') rows[b.ty].skip++;
    }
    perDay.push(p ? dn / p : null);
  }
  return { rows, perDay, up };
}

export const exportData = () => JSON.stringify({ settings: loadSettings(), days, weeks: loadWeeks() }, null, 1);
export function importData(text) {
  const v = JSON.parse(text);
  if (!v || !v.settings || !v.days) throw new Error('格式不對');
  saveSettings(v.settings);
  if (v.weeks) saveWeeks(v.weeks); // 舊備份沒有模板，保留現在的
  days = v.days;
  saveDays();
}
