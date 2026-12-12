// 間隔反復 (Leitner 方式) と進捗の保存
const STORE_KEY = 'ronsho:progress:v1';
const DAY = 24 * 60 * 60 * 1000;
// box ごとの次回までの日数
export const INTERVALS = [0, 1, 3, 7, 14, 30, 60];
export const MASTERED_BOX = 3;

export const MODES = {
  title: { label: '題名 → 全文', short: '題名' },
  question: { label: '問題提起 → 本文', short: '問題提起' },
};

let progress = load();

function load() {
  let p;
  try {
    p = JSON.parse(localStorage.getItem(STORE_KEY)) || {};
  } catch {
    return {};
  }
  return migrate(p);
}

// 試作版の ID ("minso-12") を現在の形式 ("minso-民訴12") に直す
function migrate(p) {
  let changed = false;
  for (const k of Object.keys(p)) {
    const m = k.match(/^minso-(\d+)\|(.+)$/);
    if (!m) continue;
    const nk = `minso-民訴${m[1]}|${m[2]}`;
    if (!p[nk] || (p[k].last || 0) > (p[nk].last || 0)) p[nk] = p[k];
    delete p[k];
    changed = true;
  }
  if (changed) localStorage.setItem(STORE_KEY, JSON.stringify(p));
  return p;
}

function save() {
  localStorage.setItem(STORE_KEY, JSON.stringify(progress));
}

const keyOf = (id, mode) => `${id}|${mode}`;

export function getCard(id, mode) {
  return progress[keyOf(id, mode)] || null;
}

export function startOfToday(now = Date.now()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// 期限: 当日の終わりまでに来るものは「今日の復習」に含める
export function isDue(card, now = Date.now()) {
  return !!card && card.due < startOfToday(now) + DAY;
}

export function status(id, mode) {
  const c = getCard(id, mode);
  if (!c) return 'new';
  if (c.box >= MASTERED_BOX) return 'mastered';
  return 'learning';
}

// 評価ごとの次回間隔の表示用
export function preview(id, mode) {
  const c = getCard(id, mode);
  const box = c ? c.box : 0;
  return {
    again: 'もう一度',
    hard: '明日',
    good: `${INTERVALS[Math.min(box + 1, INTERVALS.length - 1)]}日後`,
  };
}

// rating: 'again' | 'hard' | 'good'
export function grade(id, mode, rating, now = Date.now()) {
  const prev = getCard(id, mode) || { box: 0, reps: 0, lapses: 0 };
  let box = prev.box;
  let due;
  if (rating === 'good') {
    box = Math.min(box + 1, INTERVALS.length - 1);
    due = startOfToday(now) + INTERVALS[box] * DAY;
  } else if (rating === 'hard') {
    box = Math.max(1, box - 1);
    due = startOfToday(now) + DAY;
  } else {
    box = 0;
    due = now;
  }
  progress[keyOf(id, mode)] = {
    box,
    due,
    last: now,
    reps: prev.reps + 1,
    lapses: prev.lapses + (rating === 'again' ? 1 : 0),
  };
  save();
}

export function exportProgress() {
  return JSON.stringify({ app: 'ronsho', version: 1, exportedAt: new Date().toISOString(), progress });
}

export function importProgress(text) {
  const obj = JSON.parse(text);
  if (obj.app !== 'ronsho' || typeof obj.progress !== 'object') throw new Error('このファイルは読み込めません');
  // 新しい方の記録を残してマージする
  for (const [k, v] of Object.entries(migrate({ ...obj.progress }))) {
    if (!progress[k] || (v.last || 0) > (progress[k].last || 0)) progress[k] = v;
  }
  save();
}

export function resetProgress() {
  progress = {};
  save();
}
