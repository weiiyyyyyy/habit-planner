// 起床打卡：目標時間與卡片狀態。時間一律用「當天 00:00 起算的分鐘數」。
import { S, hrs } from './planner.js';

export const GRACE = 15;  // 晚這幾分鐘內仍算準時
const OPEN = 180;         // 目標前後各 3 小時內，可以直接按「我起床了」
const EVENING = 180;      // 建議睡覺時間前 3 小時開始顯示睡前倒數

export const clock = (m) => {
  const t = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
export const span = (m) => {
  const h = Math.floor(m / 60), r = m % 60;
  return [h && `${h} 小時`, (r || !h) && `${r} 分`].filter(Boolean).join(' ');
};

// 一週七天的起床目標：當天開始時間（含睡眠保護延後）或更早的課、鎖住的區塊，再往前推準備時間
export function riseGoals(s, res) {
  return res.wakes.map((w, d) => {
    const starts = [S * 60 + w * 30];
    for (const c of s.cls) if (+c.d === d && c.a) starts.push(Math.round(hrs(c.a) * 60));
    for (const b of res.bl) if (b.d === d && b.pin !== undefined) starts.push(S * 60 + b.a * 30);
    return Math.max(0, Math.min(...starts) - (+s.prep || 0));
  });
}

export const onTime = (up) => up.at <= up.goal + GRACE;

// 今天的卡片現在該顯示什麼。goal 今天目標、next 明天目標、sleep 想睡的分鐘數
export function riseState(now, up, goal, next, sleep) {
  if (!up && now < goal - OPEN) return { kind: 'night', goal, left: goal - now, bed: goal - sleep - now };
  if (!up && now <= goal + OPEN) return { kind: 'morning' };
  const left = next + 1440 - now;
  if (left <= sleep + EVENING) return { kind: 'night', tomorrow: true, goal: next, left, bed: left - sleep };
  return { kind: up ? 'done' : 'missed' };
}
