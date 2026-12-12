// 論ナビ md から「論証」ブロックを抽出する。
// 単体実行: node tools/extract.mjs <科目キー> [--debug]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIXES } from './fixes.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 並びは司法試験の科目順。part は1冊に複数の法律が入っている場合の区分名
export const SUBJECTS = {
  kenpo: { label: '憲法', file: '論ナビ_憲法.md', prefixes: [{ p: '憲' }] },
  gyosei: { label: '行政法', file: '論ナビ_行政法.md', prefixes: [{ p: '行' }] },
  minpo: { label: '民法', file: '論ナビ_民法.md', prefixes: [{ p: '民' }] },
  shoho: {
    label: '商法',
    file: '論ナビ_会社法.md',
    prefixes: [{ p: '会', part: '会社法' }, { p: '商', part: '商法総則・商行為' }, { p: '手', part: '手形・小切手法' }],
  },
  minso: { label: '民訴法', file: '論ナビ_民訴法.md', prefixes: [{ p: '民訴' }] },
  keiho: { label: '刑法', file: '論ナビ_刑法.md', prefixes: [{ p: '刑' }] },
  keiso: { label: '刑訴法', file: '論ナビ_刑訴法.md', prefixes: [{ p: '刑訴' }] },
};

const norm = (s) =>
  s
    .replace(/·/g, '・')
    .replace(/\u3000/g, ' ')
    .replace(/ロ頭/g, '口頭')
    .replace(/([一-龥])ー(?=[一-龥])/g, '$1一')
    .replace(/\.$/, '。')
    .trim();

const isFooter = (s) => /^-\s?\d+\s?[-\d]?$/.test(s);
const isRunningHead = (s) => /^(第\d+章|〈[^〉]+〉\s*第\d+章)/.test(s) && !/。$/.test(s);
// 論証本文ではない行の書き出し
const isTerminator = (s) =>
  /^#/.test(s) ||
  /^[(（][a-zA-Z0-9０-９ア-ン一-龥ａ-ｚ]{1,3}[)）]/.test(s) ||
  /^[・*＊※→⇒【〈《①-⑳❶-❿ⅰ-ⅹ✓★☆■□◆◇▼▽●○]/.test(s) ||
  /^[ivxⅰ-ⅻ]{1,4}\s/.test(s) ||
  /^e\.?\s?g\./i.test(s) ||
  /^\d+\s/.test(s);

// 補足 (例: "(*この場合の責任について、判例は…)")。暗記の対象からは外す
const isSupplement = (s) => /^[(（]\s*[*＊※]/.test(s);

// OCR で段落がつながった行を、典型的な接続語の位置で分ける
const SPLIT_BEFORE = [
  'この点', 'そもそも', '確かに', 'しかし', 'そこで', 'そして', 'もっとも',
  'したがって', 'そうだとすれば', 'そうすると', 'よって', 'ただし', '具体的には',
];
const splitRe = new RegExp(`(?<=。)(?=(?:${SPLIT_BEFORE.join('|')})(?:について)?、)`, 'g');

// 問題提起の後、本文の書き出しとなる語
const BODY_START = /^(この点|そもそも|確かに|たしかに|思うに|まず)/;

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function extract(key) {
  const subj = SUBJECTS[key];
  if (!subj) throw new Error(`unknown subject: ${key}`);
  const src = path.join(ROOT, 'source', '論文ナビゲートテキスト', subj.file);
  const lines = fs.readFileSync(src, 'utf8').split(/\r?\n/);

  // 「刑」が「刑訴」に当たらないよう、長い接頭辞を先に、かつ直後が数字のものだけ
  const prefixes = [...subj.prefixes].sort((a, b) => b.p.length - a.p.length);
  const alt = prefixes.map((x) => esc(x.p)).join('|');
  const headRe = new RegExp(`^#{1,6}\\s*(${alt})\\s*(\\d+)(?!\\d)\\s*(.*)$`);
  const tocRe = new RegExp(`^(${alt})\\s*(\\d+)(?!\\d)\\s*(.+?)\\s*\\d*$`);
  const pageRe = /^## .*p\.(\d+)（(\d+)\.png）/;

  // 目次の題名 (区切りの空白が残っていることが多い)
  const toc = new Map();
  for (const raw of lines) {
    const m = norm(raw).match(tocRe);
    const k = m && `${m[1]}${m[2]}`;
    if (m && !toc.has(k)) toc.set(k, m[3]);
  }

  let chapter = '';
  let section = '';
  let page = 0;
  const best = new Map();

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const s = norm(raw);
    const pm = raw.match(pageRe);
    if (pm) {
      page = Number(pm[2]);
      continue;
    }
    const cm = s.match(/^(第\d+章)\s*([^〈]*)(?:〈(.*)〉)?$/);
    if (cm) {
      chapter = `${cm[1]} ${cm[2].trim()}`.trim();
      if (cm[3]) section = cm[3].trim();
    }
    const hm = s.match(headRe);
    if (!hm) continue;

    const prefix = hm[1];
    const no = Number(hm[2]);
    let title = hm[3].trim();
    const tocTitle = toc.get(`${prefix}${no}`);
    if (tocTitle && tocTitle.replace(/\s/g, '') === title.replace(/\s/g, '')) title = tocTitle;

    const paras = [];
    let crossed = false;
    // 見出し直後の前提の注記 (例: "### (憲2の論証を展開)")
    let note = '';
    let j0 = i + 1;
    while (j0 < lines.length && norm(lines[j0]) === '') j0++;
    const nm = norm(lines[j0] || '').match(/^#*\s*([(（][^()（）]*(?:[(（][^()（）]*[)）][^()（）]*)*[)）])$/);
    if (nm) {
      note = nm[1];
      j0++;
    }
    for (let j = j0; j < lines.length; j++) {
      let t = norm(lines[j]);
      if (t === '') continue;
      if (isFooter(t) || t === '---' || pageRe.test(lines[j])) {
        crossed = true;
        continue;
      }
      if (crossed && isRunningHead(t)) continue;
      // 見出し扱いされた問題文 (例: "### 自白の対象となる事実とは何か。")
      if (/^#+\s*[^#・(（★✓*]/.test(t) && /。$/.test(t) && !headRe.test(t)) t = t.replace(/^#+\s*/, '');
      if (isTerminator(t) || tocRe.test(t)) break;
      // 句点のない短い行は囲みの外の小見出し (例: "解除する場合")
      const last = paras[paras.length - 1];
      if (last && /[。」)）]$/.test(last) && !/。/.test(t) && t.length <= 20) break;
      // ページをまたいで文が切れている場合は前の段落につなぐ
      if (paras.length && !/[。」)）]$/.test(paras[paras.length - 1])) paras[paras.length - 1] += t;
      else paras.push(t);
    }

    // OCR で同じ文が二重に読まれたものを除く
    let all = paras.flatMap((p) => p.split(splitRe)).filter((p, k, arr) => p && p !== arr[k - 1]);
    const id = `${key}-${prefix}${no}`;
    const fix = FIXES[id];
    if (fix) all = fix(all);
    // 本文の頭に付いた前提の注記 (例: "(…の要件を検討)債務の履行を…")
    if (all[0]) {
      const im = all[0].match(/^([(（][^()（）]*(?:[(（][^()（）]*[)）][^()（）]*)*[)）])(.*)$/);
      if (im && !/^[(（]\s*[*＊※]/.test(im[1])) {
        note = note ? `${note}${im[1]}` : im[1];
        if (im[2]) all[0] = im[2];
        else all.shift();
      }
    }
    // 補足 "(*…)" は複数段落にわたることがあるので、括弧の対応で切り出す
    all = all.flatMap((p) => p.split(/(?<=。)(?=[(（]\s*[*＊※])/));
    const extra = [];
    const body = [];
    let depth = 0;
    for (const p of all) {
      if (depth > 0 || isSupplement(p)) {
        extra.push(p);
        for (const c of p) depth += /[(（]/.test(c) ? 1 : /[)）]/.test(c) ? -1 : 0;
        if (depth < 0) depth = 0;
      } else body.push(p);
    }
    all = body;

    let qEnd = all.findIndex((p, idx) => idx > 0 && BODY_START.test(p));
    if (qEnd < 0) qEnd = 1;
    const part = prefixes.find((x) => x.p === prefix).part;
    const item = {
      id,
      prefix,
      no,
      title,
      chapter: part ? `${part}　${chapter}` : chapter,
      section,
      page,
      ...(note ? { note } : {}),
      q: all.slice(0, qEnd),
      a: all.slice(qEnd),
      ...(extra.length ? { extra } : {}),
    };
    // 目次などに同じ見出しがある場合は、本文が一番しっかりあるものを採る
    const score = all.filter((p) => /。$/.test(p)).length;
    const prev = best.get(id);
    if (!prev || score > prev.score) best.set(id, { score, item });
  }

  const order = (it) => prefixes.length > 1 ? subj.prefixes.findIndex((x) => x.p === it.prefix) : 0;
  const items = [...best.values()]
    .map((b) => b.item)
    .sort((a, b) => order(a) - order(b) || a.no - b.no);
  return { key, label: subj.label, items };
}

if (process.argv[1]?.endsWith('extract.mjs')) {
  const keys = process.argv[2] && !process.argv[2].startsWith('--') ? [process.argv[2]] : Object.keys(SUBJECTS);
  for (const key of keys) {
    const data = extract(key);
    if (process.argv.includes('--debug')) {
      for (const it of data.items) {
        console.log(`\n=== ${it.prefix}${it.no} ${it.title} [p${it.page}] ${it.chapter} / ${it.section}`);
        it.q.forEach((b) => console.log('  Q| ' + b));
        it.a.forEach((b) => console.log('  A| ' + b));
      }
    } else {
      console.log(JSON.stringify(data, null, 1));
    }
  }
}
