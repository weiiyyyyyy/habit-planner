import { DAYS, S, N, HABITS, TYPES, DEFAULT_SETTINGS, fmt, plan } from './planner.js';
import {
  loadSettings, saveSettings, getDay, refreshToday, moveToday, setStatus, streak, weekReview, setUp, upStreak,
  today, addDays, wd, mondayOf, dateKey, exportData, importData,
  loadWeeks, saveWeeks, keepWeek, parseKey,
} from './store.js';
import { GRACE, clock, span, riseGoals, onTime, riseState } from './rise.js';
import { makeIcs, calSign } from './ics.js';
import { AHEAD, pick, same, templateFor, applyTo, ahead } from './weeks.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const RH = 22; // 週曆每半小時的高度（px）

let st = loadSettings();
let res = plan(st);
let tp = loadWeeks();
let dayOffset = 0;   // 今天分頁：0 今天、-1 昨天、-2 前天
let weekOffset = 0;  // 回顧分頁：0 本週

// 到了新的一週：先把過去的日子存好，再套用那一週的模板。有換週就回傳 true
function rollWeek() {
  const now = mondayOf(today());
  if (!tp.at) { tp.at = dateKey(now); saveWeeks(tp); }
  let w = parseKey(tp.at);
  if (w >= now) return false;
  while (w < now) {
    keepWeek(w, res);
    w = addDays(w, 7);
    st = applyTo(st, templateFor(tp, dateKey(w)));
    res = plan(st);
  }
  tp.at = dateKey(now);
  for (const k of Object.keys(tp.weeks)) if (k <= tp.at) delete tp.weeks[k];
  saveWeeks(tp);
  saveSettings(st);
  refreshToday(res);
  return true;
}
// 這週起算第 i 週的週一日期
const weekKey = (i) => dateKey(addDays(mondayOf(today()), i * 7));
const comingWeeks = (n) => ahead(tp, st, Array.from({ length: n }, (_, i) => weekKey(i)));

rollWeek();
getDay(today(), res, true); // 今天第一次打開就存下快照

// ---------- 分頁 ----------
const VIEWS = { today: '今天', week: '本週排程', review: '每週回顧', settings: '設定' };
function route() {
  if (rollWeek()) drawSettings();
  const v = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'today';
  for (const k of Object.keys(VIEWS)) $('v-' + k).hidden = k !== v;
  document.querySelectorAll('.tabs a').forEach((a) => { if (a.dataset.v === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  $('title').textContent = VIEWS[v];
  const t = today();
  $('sub').textContent = `${t.getMonth() + 1}/${t.getDate()} 週${DAYS[wd(t)]}`;
  ({ today: renderToday, week: renderWeek, review: renderReview, settings: renderPreview })[v]();
  window.scrollTo(0, 0);
}
addEventListener('hashchange', route);

// ---------- 今天 ----------
function renderToday() {
  const labels = ['前天', '昨天', '今天'];
  $('daypick').innerHTML = labels.map((l, i) => `<button class="ghost" data-off="${i - 2}" aria-pressed="${dayOffset === i - 2}">${l}</button>`).join('');

  renderRise();
  const d = addDays(today(), dayOffset);
  const day = getDay(d, res, true);
  const total = day.blocks.length;
  const done = day.blocks.filter((b) => day.log[b.key] === 'done').length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  $('ring').style.background = `conic-gradient(var(--study) ${pct * 3.6}deg, var(--soft) 0)`;
  $('ring').innerHTML = `<span>${total ? done + '/' + total : '—'}</span>`;

  const s = streak(res);
  $('streak').textContent = s ? `已經連續 ${s} 天` : '今天開始第一天';
  $('chips').innerHTML = HABITS.map((h) => {
    const n = streak(res, h);
    return `<span class="chip"><i style="background:${TYPES[h].color}"></i>${TYPES[h].name} ${n} 天</span>`;
  }).join('');

  // 當天完整時間軸：習慣可打卡，固定行程只顯示
  const fixed = res.bl.filter((b) => b.d === wd(d) && (['cls', 'work'].includes(b.ty) || (b.ty === 'off' && b.lb))).map((b) => ({ ...b, fixed: true }));
  const items = [...day.blocks, ...fixed].sort((x, y) => x.a - y.a);
  $('tl').innerHTML = items.length ? items.map((b) => {
    const color = TYPES[b.ty]?.color || 'var(--soft)';
    const time = `${fmt(b.a)}–${fmt(b.b)}`;
    if (b.fixed) return `<li class="fixed"><i style="background:${color}"></i><div><div class="t">${time}</div><div class="n">${esc(b.lb)}</div></div><span></span></li>`;
    const stt = day.log[b.key] || '';
    return `<li class="${stt}"><i style="background:${color}"></i><div><div class="t">${time}</div><div class="n">${esc(b.lb)}</div></div>
      <div class="acts"><button class="ghost ok" data-k="${esc(b.key)}" data-s="done" aria-pressed="${stt === 'done'}">完成</button><button class="ghost no" data-k="${esc(b.key)}" data-s="skip" aria-pressed="${stt === 'skip'}">跳過</button></div></li>`;
  }).join('') : '<li class="empty fixed">這天沒有排行程，好好休息。</li>';
}
$('daypick').addEventListener('click', (e) => {
  const o = e.target.dataset.off;
  if (o === undefined) return;
  dayOffset = +o;
  upEdit = false;
  renderToday();
});
$('tl').addEventListener('click', (e) => {
  const { k, s } = e.target.dataset;
  if (!k) return;
  setStatus(addDays(today(), dayOffset), k, s, res);
  renderToday();
});

// ---------- 起床打卡 ----------
let upEdit = false; // 正在修改起床時間
const nowMin = () => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); };

// 某天的第一件事；from 之前已經結束的、打過卡的不算
function firstThing(d, from, r = res) {
  const day = getDay(d, r);
  const fixed = r.bl.filter((b) => b.d === wd(d) && ['cls', 'work'].includes(b.ty));
  const b = [...day.blocks.filter((x) => !day.log[x.key]), ...fixed].sort((x, y) => x.a - y.a).find((x) => S * 60 + x.b * 30 > from);
  return b ? `${fmt(b.a)} ${esc(b.lb)}` : '';
}

function renderRise() {
  const d = addDays(today(), dayOffset);
  const goals = riseGoals(st, res);
  const goal = goals[wd(d)];
  const now = nowMin();
  // 週日的「明天」是下週一，班表可能不一樣
  const next = !dayOffset && wd(d) === 6 ? comingWeeks(2)[1] : { s: st, res };
  const nextGoal = riseGoals(next.s, next.res)[(wd(d) + 1) % 7];
  const { up } = getDay(d, res);
  const s = dayOffset ? { kind: up ? 'done' : 'missed' } : riseState(now, up, goal, nextGoal, st.sleep * 60);
  const p = (t) => (t ? `<p>${t}</p>` : '');
  const n = upStreak();
  const run = n ? `連續 ${n} 天準時起床` : '';
  const form = (v, extra = '') => `<div class="upform"><input type="time" id="upAt" value="${v}" aria-label="起床時間"><button data-up="save">記下</button>${extra}</div><p class="err" id="upErr" role="alert"></p>`;

  let h;
  if (upEdit && up) {
    h = '<p class="big">修改起床時間</p>' + form(clock(up.at), '<button class="ghost" data-up="clear">取消這次打卡</button>');
  } else if (s.kind === 'night') {
    const first = s.tomorrow ? firstThing(addDays(d, 1), 0, next.res) : firstThing(d, 0);
    h = `<p class="big">現在睡，可以睡 ${span(s.left)}</p>`
      + p(`${s.tomorrow ? '明天' : '今天'} ${clock(s.goal)} 起床，記得設好手機鬧鐘。`)
      + p(s.bed >= 0 ? `想睡滿 ${st.sleep} 小時，${clock(now + s.bed)} 前要睡。` : `已經過了建議的睡覺時間 ${clock(now + s.bed)}，早點休息。`)
      + p(first && `起床後第一件事：${first}`);
  } else if (s.kind === 'morning') {
    const over = now - goal;
    h = `<p class="big">早安，目標 ${clock(goal)} 起床</p>`
      + p(over > GRACE ? '比目標晚了一點，現在起來就好。' : `${clock(goal + GRACE)} 前按都算準時。`)
      + `<button class="upbtn" data-up="now">我起床了</button>` + p(run);
  } else if (s.kind === 'done') {
    const diff = up.at - up.goal;
    const first = dayOffset ? '' : firstThing(d, now);
    h = `<p class="big">${clock(up.at)} 起床${onTime(up) ? '，準時' : ''}</p>`
      + p(`目標 ${clock(up.goal)}，${diff ? `${diff < 0 ? '早了' : '晚了'} ${span(Math.abs(diff))}` : '剛剛好'}。${dayOffset ? '' : run}`)
      + p(first && `<strong>接下來：${first}</strong>`)
      + '<button class="ghost" data-up="edit">修改</button>';
  } else {
    h = `<p class="big">${dayOffset ? '這天' : '今天'}還沒記起床時間</p>` + p(`目標是 ${clock(goal)}，忘了按可以在這裡補。`) + form(clock(goal));
  }
  $('rise').innerHTML = h;
}
$('rise').addEventListener('click', (e) => {
  const act = e.target.dataset.up;
  if (!act) return;
  const d = addDays(today(), dayOffset);
  const old = getDay(d, res).up;
  const goal = old ? old.goal : riseGoals(st, res)[wd(d)];
  if (act === 'now') setUp(d, { at: nowMin(), goal }, res);
  if (act === 'clear') setUp(d, null, res);
  if (act === 'save') {
    const v = $('upAt').value;
    const at = v ? +v.slice(0, 2) * 60 + +v.slice(3, 5) : -1;
    if (at < 0 || (!dayOffset && at > nowMin())) {
      $('upErr').textContent = at < 0 ? '先填起床時間。' : '這個時間還沒到。';
      return;
    }
    setUp(d, { at, goal }, res);
  }
  upEdit = act === 'edit';
  renderRise();
});

// 倒數每 30 秒更新；手機從背景回來或過了午夜，要換成新的一天
let shownDay = dateKey(today());
function tick() {
  const typing = $('v-settings').contains(document.activeElement) && document.activeElement.matches('input, select');
  if (document.hidden || $('ed').open || typing) return;
  if (dateKey(today()) !== shownDay) {
    shownDay = dateKey(today());
    dayOffset = 0;
    upEdit = false;
    route();
  } else if (!$('v-today').hidden && !$('upAt')) renderRise(); // 正在填時間時不要重畫
}
setInterval(tick, 30000);
document.addEventListener('visibilitychange', tick);

// 每個習慣的目標與實際排進的量，本週頁和設定頁預覽共用
function goalList() {
  const hour = (k, goal) => ({ k, got: res.tot[k] || 0, goal, unit: '小時' });
  const times = (k, got, goal) => ({ k, got, goal, unit: '次' });
  return [hour('lab', res.goal.lab), hour('study', res.goal.study), times('gym', res.gd.length, res.goal.gym), times('ball', res.bd.length, res.goal.ball)]
    .map((g) => ({ ...g, ok: g.got >= g.goal - 1e-9 }));
}
const goalHeadline = (goals) => (goals.every((g) => g.ok) ? '目標全部排得進去' : '有目標排不下');

// ---------- 本週排程 ----------
function renderWeek() {
  $('legend').innerHTML = Object.values(TYPES).map((t) => `<span><i style="background:${t.color}"></i>${t.name}</span>`).join('');
  const tw = wd(today());
  let h = '<div class="dh"></div>' + DAYS.map((d, i) => `<div class="dh ${i === tw ? 'now' : ''}">週${d}<small>${st.sh[i].on ? esc(st.sh[i].a) + '–' + esc(st.sh[i].b) : '沒班'}</small></div>`).join('');
  h += `<div class="times" style="height:${N * RH}px">${Array.from({ length: N / 2 }, (_, k) => `<span style="top:${k * 2 * RH}px">${S + k}</span>`).join('')}</div>`;
  for (let d = 0; d < 7; d++) {
    h += `<div class="col" style="height:${N * RH}px">` + res.bl.map((b, i) => ({ ...b, i })).filter((b) => b.d === d).map((b) => {
      const edit = HABITS.includes(b.ty) || b.ty === 'cut';
      const tag = edit ? 'button' : 'div';
      const lock = b.pin === undefined ? '' : '<span aria-label="已鎖住">🔒</span>';
      const tall = b.b - b.a >= 3;
      return `<${tag} class="b ${b.ty}" ${edit ? `data-b="${b.i}"` : ''} style="top:${b.a * RH + 1}px;height:${(b.b - b.a) * RH - 2}px">${b.lb ? `<b>${lock}${esc(b.lb)}</b>` : ''}${tall && b.lb ? fmt(b.a) + '–' + fmt(b.b) : ''}</${tag}>`;
    }).join('') + '</div>';
  }
  $('grid').innerHTML = h;

  const goals = goalList();
  $('rows').innerHTML = goals.map(({ k, got, goal, unit }) => {
    const p = goal ? Math.min(100, (got / goal) * 100) : 100;
    return `<div class="row"><span>${TYPES[k].name}</span><div class="bar"><i style="width:${p}%;background:${TYPES[k].color}"></i></div><span class="v">${got} / ${goal} ${unit}</span></div>`;
  }).join('');
  $('headline').textContent = goalHeadline(goals);
  $('free').textContent = `排完後每週還剩 ${res.free} 小時空檔。上課 ${res.tot.cls || 0} 小時、打工 ${res.tot.work || 0} 小時。`;
  const w = [];
  if (res.miss.lab > 0) w.push(`實驗室還差 ${res.miss.lab} 小時：可以把「最早開始」提早，或減少讀書時數。`);
  if (res.miss.study > 0) w.push(`課業讀書還差 ${res.miss.study} 小時。`);
  if (res.gd.length < res.goal.gym) w.push(`健身只排進 ${res.gd.length} 次。`);
  if (res.bd.length < res.goal.ball) w.push(`打球只排進 ${res.bd.length} 次。`);
  if (res.gd.some((d) => res.bd.includes(d))) w.push('有一天同時排了健身和打球，可能太累。');
  for (const x of res.late) if (x.cls.length) w.push(`週${DAYS[(x.d + 6) % 7]} ${x.end} 才下班，週${DAYS[x.d]} ${x.cls.map((c) => c.a).sort()[0]} 就有課，會睡不夠。`);
  for (const p of res.clash) w.push(`鎖住的${TYPES[p.ty].name}（週${DAYS[p.d]} ${fmt(p.a)}）和固定行程撞到，先改成自動排。`);
  if (st.cuts.length) w.push(`你刪掉了 ${st.cuts.length} 段，每週目標已跟著減少。`);
  $('warn').textContent = w.join(' ');
  $('resetEdits').hidden = !st.pins.length && !st.cuts.length;
}

// ---------- 手動調整 ----------
let ed = null; // 正在編輯的區塊
const options = (from, to, f) => Array.from({ length: to - from + 1 }, (_, i) => `<option value="${from + i}">${f(from + i)}</option>`).join('');
$('edD').innerHTML = options(0, 6, (d) => '週' + DAYS[d]);
$('edA').innerHTML = options(0, N - 1, fmt);
const drawEnd = (b) => { $('edB').innerHTML = options(+$('edA').value + 1, N, fmt); $('edB').value = b; };

$('grid').addEventListener('click', (e) => {
  const el = e.target.closest('[data-b]');
  if (!el) return;
  ed = res.bl[+el.dataset.b];
  const isCut = ed.cut !== undefined;
  const isPin = ed.pin !== undefined;
  $('edTitle').textContent = isCut ? `已刪掉的${TYPES[st.cuts[ed.cut].ty].name}` : TYPES[ed.ty].name;
  $('edNote').textContent = isCut ? '恢復後會重新自動排進這段的時數。' : (templateFor(tp, weekKey(1)) ? '儲存後會鎖住，只影響這週。要每週都用，到設定更新模板。' : '儲存後會鎖住，每週都套用，重排時不會被動到。');
  $('edForm').hidden = $('edSave').hidden = $('edDel').hidden = isCut;
  $('edFree').hidden = !isCut && !isPin;
  $('edFree').textContent = isCut ? '恢復這段' : '解除鎖定，改回自動';
  $('edErr').textContent = '';
  $('edD').value = ed.d;
  $('edA').value = ed.a;
  drawEnd(ed.b);
  ed.len = ed.b - ed.a;
  $('ed').showModal();
});
// 改開始時間時，長度不變
$('edA').addEventListener('change', () => drawEnd(Math.min(N, +$('edA').value + ed.len)));
$('edB').addEventListener('change', () => { ed.len = +$('edB').value - +$('edA').value; });

function editDone() {
  $('ed').close();
  settingsChanged();
  renderWeek();
}
const origin = () => (ed.pin !== undefined ? st.pins[ed.pin].old : { d: ed.d, a: ed.a, b: ed.b });

$('edSave').addEventListener('click', () => {
  const p = { ty: ed.ty, d: +$('edD').value, a: +$('edA').value, b: +$('edB').value, old: origin() };
  const hit = res.bl.find((x) => x.d === p.d && x.a < p.b && p.a < x.b
    && (['cls', 'work', 'buf'].includes(x.ty) || (x.pin !== undefined && x.pin !== ed.pin)));
  if (hit) {
    $('edErr').textContent = `和「${hit.lb}」（${fmt(hit.a)}–${fmt(hit.b)}）撞到了，換個時間。`;
    return;
  }
  if (ed.d === wd(today())) moveToday(ed.key, p.d === ed.d ? p : null);
  if (ed.pin !== undefined) st.pins[ed.pin] = p; else st.pins.push(p);
  editDone();
});
$('edDel').addEventListener('click', () => {
  if (ed.d === wd(today())) moveToday(ed.key, null);
  st.cuts.push({ ty: ed.ty, d: ed.d, a: ed.a, b: ed.b, old: origin() });
  if (ed.pin !== undefined) st.pins.splice(ed.pin, 1);
  editDone();
});
$('edFree').addEventListener('click', () => {
  if (ed.cut !== undefined) st.cuts.splice(ed.cut, 1); else st.pins.splice(ed.pin, 1);
  editDone();
});
$('edClose').addEventListener('click', () => $('ed').close());
$('ed').addEventListener('click', (e) => { if (e.target === $('ed')) $('ed').close(); }); // 點面板外面關閉
$('resetEdits').addEventListener('click', () => {
  if (!confirm('要清除所有鎖住和刪掉的區塊，全部改回自動排嗎？')) return;
  st.pins = [];
  st.cuts = [];
  settingsChanged();
  renderWeek();
});

// ---------- 每週回顧 ----------
function renderReview() {
  const mon = addDays(mondayOf(today()), weekOffset * 7);
  const sun = addDays(mon, 6);
  $('wlabel').textContent = `${mon.getMonth() + 1}/${mon.getDate()} – ${sun.getMonth() + 1}/${sun.getDate()}${weekOffset === 0 ? '（本週）' : ''}`;
  $('nextW').disabled = weekOffset >= 0;

  const r = weekReview(mon, res);
  let P = 0, D = 0;
  $('rvRows').innerHTML = HABITS.map((h) => {
    const x = r.rows[h];
    P += x.plan; D += x.done;
    const p = x.plan ? Math.min(100, (x.done / x.plan) * 100) : 0;
    return `<div class="row"><span>${TYPES[h].name}</span><div class="bar"><i style="width:${p}%;background:${TYPES[h].color}"></i></div><span class="v">${x.done} / ${x.plan} 小時</span></div>`;
  }).join('');
  $('rvHead').textContent = P ? `完成了計畫的 ${Math.round((D / P) * 100)}%` : '這週還沒有紀錄';

  $('rvUp').textContent = r.up.n ? `起床打卡 ${r.up.n} 天，準時 ${r.up.ok} 天。` : '';

  $('rvDays').innerHTML = r.perDay.map((v, i) =>
    v === null ? `<div class="na"><i></i>${DAYS[i]}</div>`
      : `<div><span>${Math.round(v * 100)}%</span><i style="height:${Math.max(4, v * 90)}px"></i>${DAYS[i]}</div>`).join('');

  // 一句話的觀察：最常跳過的、完成率最低的
  const tips = [];
  const low = HABITS.filter((h) => r.rows[h].plan > 0).sort((a, b) => r.rows[a].done / r.rows[a].plan - r.rows[b].done / r.rows[b].plan)[0];
  if (low && r.rows[low].done < r.rows[low].plan) tips.push(`${TYPES[low].name}完成率最低（${r.rows[low].done}/${r.rows[low].plan} 小時）。如果常常排不到，可以到設定把目標調小一點，先求穩定再加量。`);
  const skipMost = HABITS.slice().sort((a, b) => r.rows[b].skip - r.rows[a].skip)[0];
  if (r.rows[skipMost].skip >= 2) tips.push(`這週跳過了 ${r.rows[skipMost].skip} 次${TYPES[skipMost].name}，看看是不是排的時段不適合。`);
  if (P && D / P >= 0.8) tips.push('這週完成率很高，維持這個節奏就好。');
  $('rvInsight').textContent = tips.join(' ');
}
$('prevW').addEventListener('click', () => { weekOffset--; renderReview(); });
$('nextW').addEventListener('click', () => { if (weekOffset < 0) { weekOffset++; renderReview(); } });

// ---------- 設定 ----------
// 上方的一週縮圖：位置用百分比，高度交給 CSS 決定
function renderPreview() {
  const pct = (i) => (i / N) * 100 + '%';
  const hours = [9, 12, 15, 18, 21];
  const cols = DAYS.map((_, d) => '<div class="pvcol">' + res.bl.filter((b) => b.d === d).map((b) =>
    `<div class="b ${b.ty}" style="top:${pct(b.a)};height:${pct(b.b - b.a)}">${b.b - b.a >= 3 ? TYPES[b.ty]?.name || (b.ty === 'off' ? b.lb : '') : ''}</div>`).join('') + '</div>').join('');
  $('pvGrid').innerHTML = '<span></span>' + DAYS.map((d) => `<span class="pvday">${d}</span>`).join('')
    + `<div class="pvtimes">${hours.map((t) => `<span style="top:${pct((t - S) * 2)}">${t}</span>`).join('')}</div>` + cols;

  $('late').textContent = res.late.map((x) =>
    `週${DAYS[(x.d + 6) % 7]} ${x.end} 下班 → 週${DAYS[x.d]} ${fmt(x.a)} 開始${x.cls.length ? '（但有更早的課）' : ''}`).join('\n');

  // 起床目標：時間相同的日子併在一起
  const byTime = {};
  riseGoals(st, res).forEach((g, d) => { (byTime[clock(g)] ||= []).push(DAYS[d]); });
  $('upGoals').textContent = Object.entries(byTime).map(([t, ds]) => `${ds.length === 7 ? '每天' : '週' + ds.join('、')} ${t} 起床`).join('\n');

  calNote();
  renderTpl();

  const goals = goalList();
  $('pvHead').textContent = goalHeadline(goals);
  $('pv').classList.toggle('short', goals.some((g) => !g.ok));
  $('pvGoals').innerHTML = goals.map((g) =>
    `<span class="${g.ok ? '' : 'short'}"><i style="background:${TYPES[g.k].color}"></i>${TYPES[g.k].name} ${g.got}/${g.goal} ${g.unit}</span>`).join('');
}
function drawSettings() {
  $('sh').innerHTML = st.sh.map((x, i) => `<div class="sr"><label class="chk"><input type="checkbox" id="sh${i}on" ${x.on ? 'checked' : ''}>週${DAYS[i]}</label><input type="time" id="sh${i}a" step="1800" value="${esc(x.a)}" aria-label="週${DAYS[i]}上班" ${x.on ? '' : 'disabled'}><input type="time" id="sh${i}b" step="1800" value="${esc(x.b)}" aria-label="週${DAYS[i]}下班" ${x.on ? '' : 'disabled'}></div>`).join('');
  for (const k of ['wake', 'lab', 'study', 'gymN', 'ballN']) $(k).value = st[k];
  $('buf').value = String(st.buf);
  $('rest').value = String(st.rest);
  $('prep').value = String(st.prep);
  $('sleep').value = String(st.sleep);
  $('calMin').value = String(st.calMin);
  $('calBed').checked = st.calBed;
  $('calFixed').checked = st.calFixed;
  $('gymL').value = String(st.gymL);
  $('ballL').value = String(st.ballL);
  $('lunch').checked = st.lunch;
  drawCls();
}
function drawCls() {
  $('cls').innerHTML = st.cls.map((c, i) => `<div class="cl">
    <select data-i="${i}" data-k="d" aria-label="星期">${DAYS.map((d, j) => `<option value="${j}" ${+c.d === j ? 'selected' : ''}>週${d}</option>`).join('')}</select>
    <input type="time" data-i="${i}" data-k="a" value="${esc(c.a)}" aria-label="開始">
    <input type="time" data-i="${i}" data-k="b" value="${esc(c.b)}" aria-label="結束">
    <input class="nm" data-i="${i}" data-k="n" value="${esc(c.n)}" aria-label="課名" placeholder="課名">
    <button class="ghost" data-del="${i}">刪除</button></div>`).join('');
}
function readSettings() {
  st.sh = DAYS.map((_, i) => ({ on: $('sh' + i + 'on').checked, a: $('sh' + i + 'a').value || '17:00', b: $('sh' + i + 'b').value || '23:00' }));
  DAYS.forEach((_, i) => { $('sh' + i + 'a').disabled = $('sh' + i + 'b').disabled = !st.sh[i].on; });
  st.wake = $('wake').value || DEFAULT_SETTINGS.wake;
  for (const k of ['lab', 'study', 'gymN', 'ballN']) st[k] = Math.max(0, +$(k).value || 0);
  st.buf = +$('buf').value;
  st.rest = +$('rest').value;
  st.prep = +$('prep').value;
  st.sleep = +$('sleep').value;
  st.calMin = +$('calMin').value;
  st.calBed = $('calBed').checked;
  st.calFixed = $('calFixed').checked;
  st.gymL = +$('gymL').value;
  st.ballL = +$('ballL').value;
  st.lunch = $('lunch').checked;
}
function settingsChanged() {
  saveSettings(st);
  res = plan(st);
  refreshToday(res);
  renderPreview();
}
$('v-settings').addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'imp' || t.closest('#tplCard')) return;
  if (t.dataset.i !== undefined) {
    const c = st.cls[+t.dataset.i];
    c[t.dataset.k] = t.dataset.k === 'd' ? +t.value : t.value;
  } else readSettings();
  settingsChanged();
});
$('cls').addEventListener('click', (e) => {
  const i = e.target.dataset.del;
  if (i === undefined) return;
  st.cls.splice(+i, 1);
  drawCls();
  settingsChanged();
});
$('addc').addEventListener('click', () => { st.cls.push({ d: 0, a: '10:10', b: '12:00', n: '新課程' }); drawCls(); settingsChanged(); });
$('shall').addEventListener('click', () => {
  const f = st.sh.find((x) => x.on);
  if (!f) return;
  st.sh.forEach((x) => { if (x.on) { x.a = f.a; x.b = f.b; } });
  drawSettings();
  settingsChanged();
});

// ---------- 每週模板 ----------
const weekLabel = (i) => {
  const a = parseKey(weekKey(i));
  const b = addDays(a, 6);
  return `${a.getMonth() + 1}/${a.getDate()}–${b.getMonth() + 1}/${b.getDate()}`;
};
function renderTpl() {
  const has = tp.list.length > 0;
  const cur = tp.list.find((t) => same(applyTo(st, t), st));
  const next = templateFor(tp, weekKey(1));
  const lines = [];
  if (has) lines.push(cur ? `這週的設定和「${cur.name}」一樣。` : '這週的設定還沒存成模板。');
  if (next && next !== cur) lines.push(`下週一會換成「${next.name}」${cur ? '' : '，這週另外改的不會保留'}。`);
  $('tpNow').textContent = lines.join('\n');
  $('tpList').innerHTML = tp.list.map((t) => `<div class="tp"><strong>${esc(t.name)}</strong><div class="btns">
    <button class="ghost" data-tp="use" data-id="${t.id}">套用到這週</button><button class="ghost" data-tp="save" data-id="${t.id}">更新</button><button class="ghost" data-tp="del" data-id="${t.id}">刪除</button></div></div>`).join('');
  const opts = (sel, none) => `<option value="">${esc(none)}</option>` + tp.list.map((t) => `<option value="${t.id}" ${t.id === sel ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
  $('tpPlan').hidden = !has;
  $('tpDef').innerHTML = opts(tp.def, '不自動套用');
  $('tpWeeks').innerHTML = Array.from({ length: AHEAD }, (_, i) => i + 1).map((i) =>
    `<div class="f"><label for="tpw${i}">${weekLabel(i)}</label><select id="tpw${i}" data-week="${weekKey(i)}">${opts(tp.weeks[weekKey(i)], '照每週一的設定')}</select></div>`).join('');
}
function tplChanged() {
  saveWeeks(tp);
  renderTpl();
  calNote();
}
$('tpAdd').addEventListener('click', () => {
  const name = $('tpName').value.trim();
  const dup = tp.list.some((t) => t.name === name);
  $('tpErr').textContent = !name ? '先幫模板取個名字。' : dup ? '已經有同名的模板，要覆蓋請按它的「更新」。' : '';
  if (!name || dup) return;
  let id = Date.now();
  while (tp.list.some((t) => t.id === 't' + id)) id++;
  tp.list.push({ id: 't' + id, name, set: pick(st) });
  $('tpName').value = '';
  tplChanged();
});
$('tpList').addEventListener('click', (e) => {
  const { tp: act, id } = e.target.dataset;
  const t = tp.list.find((x) => x.id === id);
  if (!t) return;
  if (act === 'use') {
    const saved = tp.list.some((x) => same(applyTo(st, x), st));
    if (!saved && !confirm(`這週的設定還沒存成模板，換成「${t.name}」後會不見。要繼續嗎？`)) return;
    st = applyTo(st, t);
    drawSettings();
    settingsChanged();
  }
  if (act === 'save') {
    if (!confirm(`要用這週的設定覆蓋「${t.name}」嗎？`)) return;
    t.set = pick(st);
    tplChanged();
  }
  if (act === 'del') {
    if (!confirm(`要刪除模板「${t.name}」嗎？這週的設定不會變。`)) return;
    tp.list = tp.list.filter((x) => x !== t);
    if (tp.def === id) tp.def = '';
    for (const k of Object.keys(tp.weeks)) if (tp.weeks[k] === id) delete tp.weeks[k];
    tplChanged();
  }
});
$('tpPlan').addEventListener('change', (e) => {
  const { week } = e.target.dataset;
  if (!week) tp.def = e.target.value;
  else if (e.target.value) tp.weeks[week] = e.target.value;
  else delete tp.weeks[week];
  tplChanged();
});

// 匯出到 Google 日曆
// 這週、接下來四週、再之後（一直重複），各自的內容
const calWeeks = () => comingWeeks(AHEAD + 2).map((w) => ({ ...w, sign: calSign(w.s, w.res) }));
function calStale() {
  const old = typeof st.calSig === 'string' ? { rest: st.calSig } : st.calSig;
  return !!old.rest && calWeeks().some((w) => w.sign !== (old[w.key] || old.rest));
}
// 連續幾週一樣的併成一段
function calSegs(weeks) {
  const segs = [];
  for (const w of weeks) {
    const last = segs.at(-1);
    if (last && last.sign === w.sign) continue;
    if (last) last.end = parseKey(w.key);
    segs.push({ ...w, start: parseKey(w.key) });
  }
  return segs;
}
function calNote() {
  $('calOld').textContent = calStale() ? '排程改過了，日曆裡還是舊的，要重新匯出。' : '';
}
$('cal').addEventListener('click', async () => {
  const name = `habit-planner-${dateKey(today())}.ics`;
  const weeks = calWeeks();
  const file = new File([makeIcs(calSegs(weeks), today())], name, { type: 'text/calendar' });
  $('calMsg').textContent = '';
  // 手機用分享選單（傳到雲端硬碟或寄給自己），不能分享就直接下載
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      $('calMsg').textContent = '已匯出行程檔。';
    } catch (err) {
      if (err.name === 'AbortError') return; // 使用者自己取消
      download(file, name);
      $('calMsg').textContent = '沒辦法分享，已改成下載行程檔。';
    }
  } else {
    download(file, name);
    $('calMsg').textContent = '已下載行程檔。';
  }
  st.calSig = Object.fromEntries(weeks.map((w, i) => [i > AHEAD ? 'rest' : w.key, w.sign]));
  saveSettings(st);
  calNote();
});
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// 備份
$('exp').addEventListener('click', () => {
  const blob = new Blob([exportData()], { type: 'application/json' });
  download(blob, `habit-planner-${dateKey(today())}.json`);
  $('bkMsg').textContent = '已下載備份檔。';
});
$('imp').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    importData(await f.text());
    st = loadSettings();
    res = plan(st);
    tp = loadWeeks();
    rollWeek();
    drawSettings();
    renderPreview();
    $('bkMsg').textContent = '匯入完成。';
  } catch (err) {
    $('bkMsg').textContent = '匯入失敗：' + err.message;
  }
  e.target.value = '';
});

// ---------- 啟動 ----------
drawSettings();
route();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
