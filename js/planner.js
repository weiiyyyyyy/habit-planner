// 排程演算法：把固定行程（打工、上課、午餐）放好，再依序排打球、健身、實驗室、讀書。
// 時間以「半小時一格」表示：格子 i 代表 S + i/2 點，一天從 07:00 到 24:00 共 N 格。

export const DAYS = ['一', '二', '三', '四', '五', '六', '日'];
export const S = 7;
export const N = 34;

// 會被打卡的「習慣」類別；打工、上課、午餐等屬於固定行程，不打卡。
export const HABITS = ['lab', 'study', 'gym', 'ball'];

export const TYPES = {
  lab: { name: '實驗室', color: 'var(--lab)' },
  study: { name: '讀書', color: 'var(--study)' },
  gym: { name: '健身', color: 'var(--gym)' },
  ball: { name: '打球', color: 'var(--ball)' },
  cls: { name: '上課', color: 'var(--cls)' },
  work: { name: '打工', color: 'var(--work)' },
};

export const DEFAULT_SETTINGS = {
  sh: [0, 1, 2, 3, 4, 5, 6].map((i) => ({ on: i < 5, a: '17:00', b: '23:00' })),
  buf: 30,
  wake: '09:00',
  rest: 10, // 下班後至少隔幾小時才排隔天的行程（含回家、洗澡、睡覺），0 = 不用
  prep: 30, // 起床到開始第一件事要幾分鐘
  sleep: 8, // 想睡幾小時，用來算建議睡覺時間
  // 匯出到日曆：提前幾分鐘提醒、加入睡前提醒、加入上課和打工、上次匯出的內容
  calMin: 10,
  calBed: true,
  calFixed: false,
  calSig: '', // { [週一日期]: 內容, rest: 之後每週 }；舊版是一個字串，代表每週都一樣
  lunch: true,
  lab: 20,
  study: 6,
  gymN: 3,
  gymL: 1.5,
  ballN: 2,
  ballL: 2,
  // 手動調整，每週都套用。old = 排程器原本排的位置，改走之後那裡會留空
  pins: [], // 鎖住的區塊 { ty, d, a, b, old: { d, a, b } }
  cuts: [], // 刪掉的區塊，格式同上；目標會跟著減少
  cls: [
    { d: 1, a: '09:10', b: '12:00', n: '課程 A' },
    { d: 3, a: '13:20', b: '16:10', n: '課程 B' },
  ],
};

export const hrs = (t) => {
  const [h, m] = (t || '0:0').split(':').map(Number);
  return h + (m || 0) / 60;
};

export const fmt = (i) => {
  const t = S + i / 2;
  const h = Math.floor(t);
  return String(h).padStart(2, '0') + ':' + (t % 1 ? '30' : '00');
};

export function plan(s) {
  const occ = Array.from({ length: 7 }, () => Array(N).fill(null));
  const bl = [];
  const ix = (t) => Math.round((hrs(t) - S) * 2);
  const put = (d, a, b, ty, lb, extra) => {
    a = Math.max(0, a);
    b = Math.min(N, b);
    if (b <= a) return;
    for (let i = a; i < b; i++) occ[d][i] = ty;
    bl.push({ d, a, b, ty, lb, ...extra });
  };
  const isFree = (d, a, b) => {
    if (a < 0 || b > N) return false;
    for (let i = a; i < b; i++) if (occ[d][i]) return false;
    return true;
  };

  const wake = Math.max(0, ix(s.wake));
  const bf = (+s.buf || 0) / 30;
  const isW = (d) => !!s.sh[d].on;
  const WS = (d) => ix(s.sh[d].a);
  const WE = (d) => {
    const e = ix(s.sh[d].b);
    return e <= WS(d) ? N : e; // 下班 00:00 視為當天結束
  };
  const preWork = (d) => (isW(d) ? Math.max(0, WS(d) - bf) : N);

  // 睡眠保護：前一天下班時間 + 休息時數，比「最早開始」晚的話，這天就往後延
  const rest = +s.rest || 0;
  const late = []; // 被延後的日子：{ d, end 前一天下班, a 開始格, cls 太早的課 }
  const wakes = [0, 1, 2, 3, 4, 5, 6].map((d) => {
    const p = (d + 6) % 7;
    if (!isW(p)) return wake;
    const over = hrs(s.sh[p].b) <= hrs(s.sh[p].a); // 下班已經過了午夜
    const start = hrs(s.sh[p].b) - (over ? 0 : 24) + rest; // 換算成這天的幾點
    const a = Math.min(N, Math.ceil((start - S) * 2));
    if (a <= wake) return wake;
    late.push({ d, end: s.sh[p].b, a, cls: s.cls.filter((c) => +c.d === d && hrs(c.a) < start) });
    return a;
  });
  const near = (arr, d) => arr.some((x) => {
    const g = Math.abs(x - d);
    return g <= 1 || g === 6;
  });
  const find = (d, len, lo, hi, late) => {
    lo = Math.max(lo, wakes[d]);
    if (late) {
      for (let i = hi - len; i >= lo; i--) if (isFree(d, i, i + len)) return i;
    } else {
      for (let i = lo; i + len <= hi; i++) if (isFree(d, i, i + len)) return i;
    }
    return -1;
  };

  // 固定行程
  for (let d = 0; d < 7; d++) if (wakes[d] > 0) put(d, 0, wakes[d], 'off', wakes[d] > wake ? '補眠' : '');
  for (const c of s.cls) {
    const a = Math.floor((hrs(c.a) - S) * 2);
    const b = Math.ceil((hrs(c.b) - S) * 2);
    if (c.d >= 0 && c.d < 7) put(+c.d, a, b, 'cls', c.n || '上課');
    const nap = bl.find((x) => x.ty === 'off' && x.lb && x.d === +c.d);
    if (nap && a > 0) nap.b = Math.min(nap.b, a); // 早上有課，補眠只到上課前
  }
  for (let d = 0; d < 7; d++) {
    if (!isW(d)) continue;
    const ws = WS(d), we = WE(d);
    if (bf && isFree(d, ws - bf, ws)) put(d, ws - bf, ws, 'buf', '通勤吃飯');
    put(d, ws, we, 'work', '打工');
  }

  // 鎖住的區塊：可以蓋過「最早開始」、補眠和午餐，但不能撞到上課、打工、通勤
  const clash = [];
  const pinned = { lab: 0, study: 0 };
  const bd = [];
  const gd = [];
  (s.pins || []).forEach((p, pin) => {
    const cells = occ[p.d].slice(p.a, p.b);
    if (cells.some((x) => x && x !== 'off')) { clash.push(p); return; }
    const nap = bl.find((x) => x.ty === 'off' && x.lb && x.d === p.d);
    if (nap && p.a > 0) nap.b = Math.min(nap.b, p.a);
    put(p.d, p.a, p.b, p.ty, TYPES[p.ty].name, { pin });
    if (p.ty === 'ball') bd.push(p.d);
    else if (p.ty === 'gym') gd.push(p.d);
    else pinned[p.ty] += p.b - p.a;
  });

  if (s.lunch) {
    for (let d = 0; d < 7; d++) {
      const a = ix('12:00');
      if (isFree(d, a, a + 2)) put(d, a, a + 2, 'meal', '午餐');
    }
  }

  // 刪掉的區塊和被移走的原位置：只佔住還空著的格子，不讓排程器又填回去
  const hold = (x, ty, lb, extra) => {
    for (let i = x.a; i < x.b; i++) {
      if (occ[x.d][i]) continue;
      let e = i;
      while (e < x.b && !occ[x.d][e]) e++;
      put(x.d, i, e, ty, lb, extra);
      i = e;
    }
  };
  const cut = { lab: 0, study: 0, gym: 0, ball: 0 }; // 讀書、實驗室是格數，健身、打球是次數
  (s.cuts || []).forEach((x, i) => {
    hold(x, 'cut', '已刪掉', { cut: i });
    cut[x.ty] += x.ty === 'lab' || x.ty === 'study' ? x.b - x.a : 1;
  });
  for (const x of [...(s.pins || []).filter((p) => !clash.includes(p)), ...(s.cuts || [])]) if (x.old) hold(x.old, 'hold', '');

  const goal = {
    lab: Math.max(0, s.lab - cut.lab / 2),
    study: Math.max(0, s.study - cut.study / 2),
    gym: Math.max(0, s.gymN - cut.gym),
    ball: Math.max(0, s.ballN - cut.ball),
  };

  // 打球：先排沒班的日子，盡量不要連續兩天
  const bLen = Math.round(s.ballL * 2);
  const bOrder = [...[5, 6, 0, 1, 2, 3, 4].filter((d) => !isW(d)), ...[2, 4, 0, 3, 1].filter(isW)];
  for (const strict of [true, false]) {
    for (const d of bOrder) {
      if (bd.length >= goal.ball) break;
      if (bd.includes(d) || (strict && near(bd, d))) continue;
      let i = isW(d) ? find(d, bLen, 0, preWork(d), true) : find(d, bLen, ix('16:00'), ix('22:00'), false);
      if (i < 0 && !isW(d)) i = find(d, bLen, 0, N, false);
      if (i >= 0) { put(d, i, i + bLen, 'ball', '打球'); bd.push(d); }
    }
  }

  // 健身：不跟打球同一天，盡量隔天；上班日排在上班前
  const gLen = Math.round(s.gymL * 2);
  for (const pass of [0, 1, 2]) {
    for (const d of [0, 2, 4, 6, 1, 3, 5]) {
      if (gd.length >= goal.gym) break;
      if (gd.includes(d)) continue;
      if (pass < 2 && bd.includes(d)) continue;
      if (pass === 0 && near(gd, d)) continue;
      const i = isW(d) ? find(d, gLen, 0, preWork(d), true) : find(d, gLen, ix('10:00'), ix('20:00'), false);
      if (i >= 0) { put(d, i, i + gLen, 'gym', '健身'); gd.push(d); }
    }
  }

  // 把剩下的長時段輪流分給各天
  const fill = (need, days, lo, hiF, maxC, minC, ty, lb) => {
    let prog = true;
    while (need > 0 && prog) {
      prog = false;
      for (const d of days) {
        if (need <= 0) break;
        const hi = Math.min(hiF(d), N);
        for (let i = Math.max(lo, wakes[d]); i < hi; i++) {
          if (occ[d][i]) continue;
          let r = 0;
          while (i + r < hi && !occ[d][i + r]) r++;
          const take = Math.min(r, maxC, need);
          if (take >= Math.min(minC, need)) {
            put(d, i, i + take, ty, lb);
            need -= take;
            prog = true;
            break;
          }
          i += r;
        }
      }
    }
    return need;
  };
  const wk = [0, 1, 2, 3, 4];
  let lab = Math.max(0, Math.round(goal.lab * 2) - pinned.lab);
  lab = fill(lab, wk, ix('09:00'), (d) => Math.min(preWork(d), ix('18:00')), 8, 2, 'lab', '實驗室');
  lab = fill(lab, [...wk, 5, 6], ix('09:00'), (d) => Math.min(preWork(d), ix('21:00')), 6, 2, 'lab', '實驗室');
  let sd = Math.max(0, Math.round(goal.study * 2) - pinned.study);
  sd = fill(sd, [5, 6, 0, 1, 2, 3, 4], ix('09:00'), (d) => Math.min(preWork(d), N), 4, 2, 'study', '讀書');

  const tot = {};
  for (const b of bl) tot[b.ty] = (tot[b.ty] || 0) + (b.b - b.a) / 2;
  let free = 0;
  for (let d = 0; d < 7; d++) for (let i = wakes[d]; i < N; i++) if (!occ[d][i] || occ[d][i] === 'cut' || occ[d][i] === 'hold') free += 0.5;

  // 每個區塊一個穩定的 key，打卡紀錄用它對應
  for (const b of bl) b.key = `${b.ty}-${b.a}`;
  bl.sort((x, y) => x.d - y.d || x.a - y.a);
  return { bl, tot, free, bd, gd, wakes, late, goal, clash, miss: { lab: lab / 2, study: sd / 2 } };
}
