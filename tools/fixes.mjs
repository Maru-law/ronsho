// OCR の誤りを論証ごとに手で直す。ページ画像と照合して追加する。
// キー: "<科目キー>-<番号>"、値: 段落配列を受け取り、直した配列を返す関数
const replaceAll = (pairs) => (paras) =>
  paras.map((p) => pairs.reduce((s, [a, b]) => s.split(a).join(b), p));

export const FIXES = {
  // ⓐⓑ が ⑧⑥ と読まれている (p.115 で確認)
  'minso-民訴70': replaceAll([
    ['⑧主観的', 'ⓐ主観的'],
    ['⑥訴えの', 'ⓑ訴えの'],
  ]),
  // ⓐⓑ が ⑧ と b に読まれている
  'keiso-刑訴94': replaceAll([
    ['⑧鑑定書が', 'ⓐ鑑定書が'],
    ['こと、b鑑定の', 'こと、ⓑ鑑定の'],
  ]),
};
