// 論証データを抽出し、パスワードで暗号化して docs/data.bin に書き出す。
// 使い方: node tools/build.mjs            (パスワードを対話入力)
//        RONSHO_PASSWORD=xxx node tools/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { extract, SUBJECTS, ROOT } from './extract.mjs';
import { encrypt, parseBlob, deriveKey, decryptWithKey } from '../docs/js/crypto.js';

function ask(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => {
      if (s.startsWith(question)) rl.output.write(s);
      else rl.output.write('*');
    };
    rl.question(question, (ans) => {
      rl.close();
      process.stdout.write('\n');
      resolve(ans);
    });
  });
}

let password = process.env.RONSHO_PASSWORD;
if (!password) {
  password = await ask('パスワード: ');
  const again = await ask('もう一度: ');
  if (password !== again) {
    console.error('パスワードが一致しません');
    process.exit(1);
  }
}
if (!password || password.length < 8) {
  console.error('パスワードは8文字以上にしてください');
  process.exit(1);
}

const subjects = Object.keys(SUBJECTS).map(extract);
const payload = { version: Date.now(), subjects };

// 確認用の平文 (Git には入れない)
fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'data', 'ronsho.json'), JSON.stringify(payload, null, 1));

const binPath = path.join(ROOT, 'docs', 'data.bin');
const prevSalt = fs.existsSync(binPath) && !process.argv.includes('--new-salt')
  ? parseBlob(fs.readFileSync(binPath)).salt
  : undefined;
const bin = await encrypt(payload, password, prevSalt);
fs.writeFileSync(binPath, bin);

// 復号できることを確かめる
const { salt } = parseBlob(bin);
const back = await decryptWithKey(bin, await deriveKey(password, salt));
const count = back.subjects.reduce((n, s) => n + s.items.length, 0);
console.log(`docs/data.bin を書き出しました (${(bin.length / 1024).toFixed(1)} KB, 論証 ${count} 件)`);
for (const s of back.subjects) console.log(`  ${s.label}: ${s.items.length} 件`);
