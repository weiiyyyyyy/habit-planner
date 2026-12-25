// 每週模板：存下整套班表和目標，每週一套用；也能指定接下來某一週用哪一套。
// 資料 hp-weeks：{ list: [{ id, name, set }], def 每週一預設套用的 id, weeks: { [週一日期]: id }, at 目前設定屬於哪一週 }
import { plan } from './planner.js';

// 模板包含的設定。課表、起床準備、想睡多久、日曆設定是共用的，不跟著模板換
const KEYS = ['sh', 'buf', 'wake', 'rest', 'lunch', 'lab', 'study', 'gymN', 'gymL', 'ballN', 'ballL', 'pins', 'cuts'];
export const AHEAD = 4; // 可以預先安排幾週

export const pick = (s) => JSON.parse(JSON.stringify(Object.fromEntries(KEYS.map((k) => [k, s[k]]))));
export const same = (a, b) => JSON.stringify(pick(a)) === JSON.stringify(pick(b));

// 某一週（週一日期）要套用的模板，沒有就是 undefined
export const templateFor = (tp, key) => tp.list.find((t) => t.id === (tp.weeks[key] || tp.def));
export const applyTo = (s, t) => (t ? { ...s, ...pick({ ...s, ...t.set }) } : s);

// 這週、接下來四週，以及再之後一直重複的那一週。keys 是每週的週一日期
export function ahead(tp, st, keys) {
  let s = st;
  return keys.map((key, i) => {
    if (i) s = applyTo(s, templateFor(tp, key));
    return { key, s, res: plan(s) };
  });
}
