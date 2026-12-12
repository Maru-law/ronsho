// 抽出結果の品質チェック: node tools/check.mjs [科目キー]
import fs from 'node:fs';
import path from 'node:path';
import { extract, SUBJECTS, ROOT } from './extract.mjs';

const keys = process.argv[2] ? [process.argv[2]] : Object.keys(SUBJECTS);
const out = [];
for (const key of keys) {
  const d = extract(key);
  const byPrefix = {};
  for (const it of d.items) (byPrefix[it.prefix] ||= []).push(it.no);
  out.push(`##### ${d.label}: ${d.items.length}件`);
  for (const [p, nums] of Object.entries(byPrefix)) {
    const max = Math.max(...nums);
    const missing = [];
    for (let n = 1; n <= max; n++) if (!nums.includes(n)) missing.push(n);
    out.push(`  ${p}: ${nums.length}件 (1-${max}) 欠番: ${missing.join(',') || 'なし'}`);
  }
  for (const it of d.items) {
    const probs = [];
    if (!it.a.length) probs.push('本文なし');
    if (!it.q.length) probs.push('問題提起なし');
    if (it.a.length + it.q.length < 2) probs.push('文が少ない');
    if (it.q.join('').length > 250) probs.push(`問題提起が長い(${it.q.length}段落)`);
    if (!it.q.some((x) => /[かか。]$/.test(x) && /(か|問題となる|問題となろう)。$/.test(x))) probs.push('問いの形でない');
    const bad = [...it.q, ...it.a].filter((x) => !/[。」)）]$/.test(x));
    if (bad.length) probs.push(`句点で終わらない: 「${bad[0].slice(-15)}」`);
    const odd = [...it.q, ...it.a].join('').match(/[A-Za-z]{2,}|[⑥-⑳]|[|]|\.\s|,/g);
    if (odd) probs.push(`怪しい文字: ${[...new Set(odd)].join(' ')}`);
    if (!it.title) probs.push('題名なし');
    if (probs.length) out.push(`  ${it.prefix}${it.no} ${it.title.slice(0, 20)} p${it.page}: ${probs.join(' / ')}`);
  }
}
const f = path.join(ROOT, 'tools', '_check.txt');
fs.writeFileSync(f, out.join('\n'));
console.log(out.join('\n'));
