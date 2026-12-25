// 匯出到 Google 日曆：把一週排程做成每週重複的行程檔（.ics）。
import { S, HABITS, TYPES, hrs } from './planner.js';
import { riseGoals } from './rise.js';

const two = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}T${two(d.getHours())}${two(d.getMinutes())}00`;
const text = (s) => String(s).replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
// 規格要求一行最多 75 bytes（中文一個字 3 bytes），超過就折行，下一行用空白開頭
const enc = new TextEncoder();
const fold = (l) => {
  let out = '';
  let n = 0;
  for (const ch of l) {
    const size = enc.encode(ch).length;
    if (n + size > 75) { out += '\r\n '; n = 1; }
    out += ch;
    n += size;
  }
  return out;
};

// 要放進日曆的行程：{ id, name, d 星期, from, to }，時間是當天第幾分鐘（可超過 1440 或小於 0）
export function calEvents(s, res) {
  const out = res.bl.filter((b) => HABITS.includes(b.ty))
    .map((b) => ({ id: b.key, name: b.lb, d: b.d, from: S * 60 + b.a * 30, to: S * 60 + b.b * 30 }));
  if (s.calFixed) {
    const add = (id, name, d, a, b) => {
      if (!a || !b) return;
      const from = Math.round(hrs(a) * 60);
      const to = Math.round(hrs(b) * 60);
      out.push({ id, name, d: +d, from, to: to > from ? to : to + 1440 }); // 過午夜才下班
    };
    s.cls.forEach((c, i) => add('cls-' + i, c.n || TYPES.cls.name, c.d, c.a, c.b));
    s.sh.forEach((x, d) => { if (x.on) add('work', TYPES.work.name, d, x.a, x.b); });
  }
  if (s.calBed) {
    // 依隔天的起床目標倒推；算出來的時間在午夜前就是當天，午夜後就是隔天凌晨
    riseGoals(s, res).forEach((g, d) => {
      const at = g - s.sleep * 60;
      out.push({ id: 'bed', name: '準備睡覺', d, from: at, to: at + 15 });
    });
  }
  return out;
}

// 排程有沒有變：匯出時記下來，之後拿來比對
export const calSign = (s, res) => JSON.stringify([+s.calMin, calEvents(s, res).map((e) => [e.name, e.d, e.from, e.to])]);

// segs：[{ s, res, start, end }]，每段是連續幾週同樣的排程；end 是下一段的週一，最後一段沒有 end 就一直重複。
// from：從哪天開始（通常是今天）；now：匯出的時刻
export function makeIcs(segs, from, now = new Date()) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const off = -from.getTimezoneOffset();
  const offs = (off < 0 ? '-' : '+') + two(Math.floor(Math.abs(off) / 60)) + two(Math.abs(off) % 60);
  const utc = now.toISOString().replace(/[-:]|\.\d+/g, ''); // 規格規定 DTSTAMP 用 UTC
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//habit-planner//ZH', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:規律',
    'BEGIN:VTIMEZONE', `TZID:${tz}`, 'BEGIN:STANDARD', 'DTSTART:19700101T000000', `TZOFFSETFROM:${offs}`, `TZOFFSETTO:${offs}`, 'END:STANDARD', 'END:VTIMEZONE'];
  segs.forEach(({ s, res, start, end }, i) => {
    const base = i ? start : from;
    const at = (day, min) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + day, 0, min);
    for (const e of calEvents(s, res)) {
      let day = (e.d - ((base.getDay() + 6) % 7) + 7) % 7;
      if (!i && at(day, e.from) < from) day += 7; // 週一的睡前提醒可能落在前一天，後面幾段要保留
      const left = end ? Math.round((end - at(day, 0)) / 864e5) : 0;
      if (end && left <= 0) continue;
      lines.push('BEGIN:VEVENT', `UID:${e.id}-${e.d}-${i}-${now.getTime()}@habit-planner`, `DTSTAMP:${utc}`,
        `DTSTART;TZID=${tz}:${stamp(at(day, e.from))}`, `DTEND;TZID=${tz}:${stamp(at(day, e.to))}`,
        `RRULE:FREQ=WEEKLY${end ? `;COUNT=${Math.ceil(left / 7)}` : ''}`, `SUMMARY:${text(e.name)}`,
        'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${text(e.name)}`, `TRIGGER:-PT${+s.calMin}M`, 'END:VALARM', 'END:VEVENT');
    }
  });
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
