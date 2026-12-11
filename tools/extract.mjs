// 論ナビ md から「論証」ブロックを抽出する。
// 単体実行: node tools/extract.mjs minso [--debug]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIXES } from './fixes.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const SUBJECTS = {
  minso: { label: '民訴法', prefix: '民訴', file: '論ナビ_民訴法.md' },
};

const norm = (s) =>
  s
    .replace(/·/g, '・')
    .replace(/\u3000/g, ' ')
    .replace(/ロ頭/g, '口頭')
    .replace(/([一-龥])ー/g, '$1一')
    .replace(/\.$/, '。')
    .trim();

const isFooter = (s) => /^-\s?\d+\s?-$/.test(s);
const isRunningHead = (s) => /^(第\d+章|〈[^〉]+〉\s*第\d+章)/.test(s) && !/。$/.test(s);
// 論証本文ではない行の書き出し
const isTerminator = (s) =>
  /^#/.test(s) ||
  /^[(（][a-zA-Z0-9０-９ア-ン一-龥ａ-ｚ]{1,3}[)）]/.test(s) ||
  /^[・*＊※→⇒【〈《①-⑳❶-❿ⅰ-ⅹ✓★]/.test(s) ||
  /^[ivx]{1,4}\s/.test(s) ||
  /^\d+\s/.test(s);

// OCR で段落がつながった行を、典型的な接続語の位置で分ける
const SPLIT_BEFORE = [
  'この点', 'そもそも', '確かに', 'しかし', 'そこで', 'そして', 'もっとも',
  'したがって', 'そうだとすれば', 'そうすると', 'よって', 'ただし', '具体的には',
];
const splitRe = new RegExp(`(?<=。)(?=(?:${SPLIT_BEFORE.join('|')})(?:について)?、)`, 'g');

// 問題提起の後、本文の書き出しとなる語
const BODY_START = /^(この点|そもそも|確かに|たしかに|思うに|まず)/;

function titleFromToc(lines, prefix) {
  const map = new Map();
  const re = new RegExp(`^${prefix}\\s*(\\d+)\\s*(.+?)\\s*\\d*$`);
  for (const raw of lines.slice(0, 600)) {
    const m = norm(raw).match(re);
    if (m && !map.has(Number(m[1]))) map.set(Number(m[1]), m[2]);
  }
  return map;
}

export function extract(key) {
  const subj = SUBJECTS[key];
  if (!subj) throw new Error(`unknown subject: ${key}`);
  const src = path.join(ROOT, 'source', '論文ナビゲートテキスト', subj.file);
  const lines = fs.readFileSync(src, 'utf8').split(/\r?\n/);
  const toc = titleFromToc(lines, subj.prefix);

  const headRe = new RegExp(`^#{1,6}\\s*${subj.prefix}\\s*(\\d+)\\s*(.*)$`);
  const pageRe = /^## .*p\.(\d+)（(\d+)\.png）/;
  let chapter = '';
  let section = '';
  let page = 0;
  const items = [];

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

    const no = Number(hm[1]);
    let title = hm[2].trim();
    const tocTitle = toc.get(no);
    // 目次側の方が区切りの空白が残っていることが多い
    if (tocTitle && tocTitle.replace(/\s/g, '') === title.replace(/\s/g, '')) title = tocTitle;

    const paras = [];
    let crossed = false;
    for (let j = i + 1; j < lines.length; j++) {
      let t = norm(lines[j]);
      if (t === '') continue;
      if (isFooter(t) || t === '---' || pageRe.test(lines[j])) {
        crossed = true;
        continue;
      }
      if (crossed && isRunningHead(t)) continue;
      // 見出し扱いされた問題文 (例: "### 自白の対象となる事実とは何か。")
      if (/^#+\s*[^#・(（★✓*]/.test(t) && /。$/.test(t) && !headRe.test(t)) t = t.replace(/^#+\s*/, '');
      if (isTerminator(t)) break;
      // ページをまたいで文が切れている場合は前の段落につなぐ
      if (paras.length && !/[。」)]$/.test(paras[paras.length - 1])) paras[paras.length - 1] += t;
      else paras.push(t);
    }

    // OCR で同じ文が二重に読まれたもの (民訴29など) を除く
    let all = paras.flatMap((p) => p.split(splitRe)).filter((p, k, arr) => p && p !== arr[k - 1]);
    const fix = FIXES[`${key}-${no}`];
    if (fix) all = fix(all);

    let qEnd = all.findIndex((p, idx) => idx > 0 && BODY_START.test(p));
    if (qEnd < 0) qEnd = 1;
    items.push({
      id: `${key}-${no}`,
      no,
      title,
      chapter,
      section,
      page,
      q: all.slice(0, qEnd),
      a: all.slice(qEnd),
    });
  }
  return { key, label: subj.label, prefix: subj.prefix, items };
}

if (process.argv[1]?.endsWith('extract.mjs')) {
  const key = process.argv[2] || 'minso';
  const data = extract(key);
  if (process.argv.includes('--debug')) {
    for (const it of data.items) {
      console.log(`\n=== ${data.prefix}${it.no} ${it.title} [p${it.page}] ${it.chapter} / ${it.section}`);
      it.q.forEach((b) => console.log('  Q| ' + b));
      it.a.forEach((b) => console.log('  A| ' + b));
    }
  } else {
    console.log(JSON.stringify(data, null, 1));
  }
}
