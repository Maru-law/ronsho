import { parseBlob, deriveKey, decryptWithKey, exportKey, importKey } from './crypto.js';
import * as srs from './srs.js';

const KEY_STORE = 'ronsho:key:v1';
const OPT_STORE = 'ronsho:options:v1';
const app = document.getElementById('app');

// ---------- DOM helper ----------
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const ICONS = {
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
};
const icon = (name) => h('span', { html: ICONS[name], style: 'display:contents' });

function topbar({ title, left, right, sub }) {
  return h('header', { class: 'topbar' },
    h('div', { class: 'topbar-in' }, left, sub != null ? h('div', { class: 'sub' }, sub) : h('h1', {}, title), right));
}

function toast(msg) {
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 2200);
}

// ---------- state ----------
const state = {
  data: null,
  subjectKey: null,
  view: 'home',
  detailId: null,
  listQuery: '',
  session: null,
  opts: loadOpts(),
};

function loadOpts() {
  const d = { mode: 'title', chapter: '', filter: 'all', order: 'seq' };
  try { return { ...d, ...JSON.parse(localStorage.getItem(OPT_STORE)) }; } catch { return d; }
}
function saveOpts() { localStorage.setItem(OPT_STORE, JSON.stringify(state.opts)); }

const subject = () => state.data.subjects.find((s) => s.key === state.subjectKey) || state.data.subjects[0];
const itemById = (id) => subject().items.find((it) => it.id === id);
const chapters = () => [...new Set(subject().items.map((it) => it.chapter))];
const label = (it) => `${subject().prefix}${it.no}`;

// 出題される文の並び: 題名モードは問題提起を含む全文、問題提起モードは本文のみ
const answerOf = (it, mode) => (mode === 'title' ? [...it.q.map((t) => ({ t, q: true })), ...it.a.map((t) => ({ t }))] : it.a.map((t) => ({ t })));

// 書き出しヒント: 最初の読点まで (長ければ先頭数文字)
function hintOf(text) {
  const m = text.match(/^(.{1,12}?)、/);
  return m ? `${m[1]}、` : text.slice(0, 4);
}

// ---------- boot ----------
const dataPromise = fetch('data.bin').then((r) => {
  if (!r.ok) throw new Error(`データを読み込めません (${r.status})`);
  return r.arrayBuffer();
});

async function boot() {
  const saved = localStorage.getItem(KEY_STORE);
  if (saved) {
    try {
      const [bytes, key] = await Promise.all([dataPromise, importKey(saved)]);
      return start(await decryptWithKey(bytes, key));
    } catch (e) {
      // パスワードが変わった等。保存済みの鍵を捨てて入力画面へ
      localStorage.removeItem(KEY_STORE);
    }
  }
  renderLock();
}

function renderLock(error = '') {
  const input = h('input', { type: 'password', id: 'pw', autocomplete: 'current-password', placeholder: 'パスワード', 'aria-label': 'パスワード' });
  const remember = h('input', { type: 'checkbox', checked: true, id: 'remember' });
  const err = h('div', { class: 'error', role: 'alert' }, error);
  const btn = h('button', { class: 'btn primary block', type: 'submit' }, '開く');
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      if (!input.value) return;
      btn.disabled = true;
      btn.textContent = '確認中…';
      err.textContent = '';
      try {
        const bytes = await dataPromise;
        const key = await deriveKey(input.value, parseBlob(bytes).salt);
        const data = await decryptWithKey(bytes, key).catch(() => { throw new Error('パスワードが違います'); });
        if (remember.checked) localStorage.setItem(KEY_STORE, await exportKey(key));
        start(data);
      } catch (ex) {
        btn.disabled = false;
        btn.textContent = '開く';
        err.textContent = ex.message;
        input.select();
      }
    },
  }, input, h('label', { class: 'check', for: 'remember' }, remember, 'この端末で記憶する'), btn, err);
  app.replaceChildren(h('main', { class: 'lock' }, h('div', { class: 'lock-box' }, h('h1', {}, '論証暗記'), h('p', {}, 'パスワードを入力してください'), form)));
  input.focus();
}

function start(data) {
  state.data = data;
  state.subjectKey = state.opts.subject && data.subjects.some((s) => s.key === state.opts.subject) ? state.opts.subject : data.subjects[0].key;
  go('home');
}

function go(view, extra = {}) {
  Object.assign(state, { view }, extra);
  render();
  window.scrollTo(0, 0);
}

function render() {
  const views = { home: renderHome, study: renderStudy, list: renderList, detail: renderDetail, settings: renderSettings };
  app.replaceChildren(views[state.view]());
}

// ---------- home ----------
function dueCards() {
  const out = [];
  for (const it of subject().items) {
    for (const mode of Object.keys(srs.MODES)) {
      if (srs.isDue(srs.getCard(it.id, mode))) out.push({ id: it.id, mode, due: srs.getCard(it.id, mode).due });
    }
  }
  return out.sort((a, b) => a.due - b.due);
}

function selectedCards() {
  const { mode, chapter, filter, order } = state.opts;
  let items = subject().items.filter((it) => !chapter || it.chapter === chapter);
  if (filter === 'notyet') items = items.filter((it) => srs.status(it.id, mode) !== 'mastered');
  if (filter === 'new') items = items.filter((it) => srs.status(it.id, mode) === 'new');
  let cards = items.map((it) => ({ id: it.id, mode }));
  if (order === 'random') cards = shuffle(cards);
  return cards;
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function seg(options, value, onChange) {
  return h('div', { class: 'seg', role: 'radiogroup' },
    options.map(([v, text]) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(v === value), class: v === value ? 'on' : '',
      onclick: () => onChange(v),
    }, text)));
}

function setOpt(k, v) {
  state.opts[k] = v;
  saveOpts();
  render();
}

function renderHome() {
  const s = subject();
  const due = dueCards();
  const cards = selectedCards();
  const { opts } = state;

  const subjectTabs = state.data.subjects.length > 1
    ? h('div', { class: 'field' }, seg(state.data.subjects.map((x) => [x.key, x.label]), s.key, (v) => {
      state.subjectKey = v; state.opts.chapter = ''; setOpt('subject', v);
    }))
    : null;

  const progressRows = Object.entries(srs.MODES).map(([mode, m]) => {
    const st = { mastered: 0, learning: 0, new: 0 };
    for (const it of s.items) st[srs.status(it.id, mode)]++;
    const pct = (n) => `${(n / s.items.length) * 100}%`;
    return h('div', { class: 'prog-row' },
      h('div', { class: 'row small' }, h('span', { class: 'grow' }, m.label), h('span', { class: 'muted' }, `${st.mastered} / ${s.items.length}`)),
      h('div', { class: 'bar' }, h('i', { class: 'g', style: `width:${pct(st.mastered)}` }), h('i', { class: 'h', style: `width:${pct(st.learning)}` })),
      h('div', { class: 'legend' },
        h('span', {}, h('span', { class: 'dot mastered' }), '覚えた ', h('b', {}, st.mastered)),
        h('span', {}, h('span', { class: 'dot learning' }), '学習中 ', h('b', {}, st.learning)),
        h('span', {}, h('span', { class: 'dot' }), '未学習 ', h('b', {}, st.new))));
  });

  return h('div', {},
    topbar({
      title: `論証暗記・${s.label}`,
      right: [
        h('button', { class: 'icon-btn', 'aria-label': '論証一覧', onclick: () => go('list') }, icon('list')),
        h('button', { class: 'icon-btn', 'aria-label': '設定', onclick: () => go('settings') }, icon('gear')),
      ],
    }),
    h('main', { class: 'wrap' },
      subjectTabs,
      h('section', { class: 'card' },
        h('h2', {}, '今日の復習'),
        h('div', { class: 'row' },
          h('div', { class: 'big-num grow' }, due.length, h('small', {}, '件')),
          due.length ? h('button', { class: 'btn primary', onclick: () => startSession(due) }, '復習する') : null),
        !due.length ? h('div', { class: 'small muted', style: 'margin-top:8px' }, '期限が来た論証はありません。下から新しく学習できます。') : null),
      h('section', { class: 'card' },
        h('h2', {}, '学習する'),
        h('div', { class: 'field' }, h('label', {}, '出題形式'),
          seg(Object.entries(srs.MODES).map(([k, m]) => [k, m.label]), opts.mode, (v) => setOpt('mode', v))),
        h('div', { class: 'field' }, h('label', { for: 'chap' }, '範囲'),
          h('select', { id: 'chap', onchange: (e) => setOpt('chapter', e.target.value) },
            h('option', { value: '' }, `すべて (${s.items.length})`),
            chapters().map((c) => h('option', { value: c, selected: c === opts.chapter }, `${c} (${s.items.filter((it) => it.chapter === c).length})`)))),
        h('div', { class: 'field' }, h('label', {}, '対象'),
          seg([['all', 'すべて'], ['notyet', '覚えていない'], ['new', '未学習']], opts.filter, (v) => setOpt('filter', v))),
        h('div', { class: 'field' }, h('label', {}, '順番'),
          seg([['seq', '番号順'], ['random', 'ランダム']], opts.order, (v) => setOpt('order', v))),
        h('button', { class: 'btn primary block', disabled: !cards.length, onclick: () => startSession(cards) },
          cards.length ? `${cards.length}件を始める` : '対象の論証がありません')),
      h('section', { class: 'card' }, h('h2', {}, '進み具合'), progressRows),
      h('button', { class: 'btn block', onclick: () => go('list') }, '論証一覧を見る')));
}

// ---------- study ----------
function startSession(cards) {
  state.session = {
    queue: cards.map((c) => ({ id: c.id, mode: c.mode })),
    total: cards.length,
    idx: 0,
    shown: 0,
    hint: false,
    results: { good: 0, hard: 0, again: 0 },
    finished: new Set(),
    rated: new Set(),
  };
  go('study');
}

function current() {
  const ss = state.session;
  const c = ss.queue[ss.idx];
  if (!c) return null;
  const it = itemById(c.id);
  return { ...c, it, lines: answerOf(it, c.mode) };
}

function reveal(all = false) {
  const cur = current();
  if (!cur) return;
  const ss = state.session;
  if (ss.shown >= cur.lines.length) return;
  ss.shown = all ? cur.lines.length : ss.shown + 1;
  ss.lastShown = ss.shown;
  renderStudyInPlace();
}

function rate(rating) {
  const ss = state.session;
  const cur = current();
  if (!cur || ss.shown < cur.lines.length) return;
  srs.grade(cur.id, cur.mode, rating);
  const k = `${cur.id}|${cur.mode}`;
  if (rating === 'again') {
    // 少し後にもう一度出す
    ss.queue.splice(Math.min(ss.idx + 4, ss.queue.length), 0, { id: cur.id, mode: cur.mode });
  }
  // 集計は各論証の最初の評価だけ数える
  if (!ss.rated.has(k)) {
    ss.rated.add(k);
    ss.results[rating]++;
  }
  if (rating !== 'again') ss.finished.add(k);
  ss.idx++;
  ss.shown = 0;
  ss.hint = false;
  renderStudyInPlace(true);
}

function renderStudyInPlace(scrollTop = false) {
  render();
  if (scrollTop) window.scrollTo(0, 0);
  else {
    const el = app.querySelector('.answer li.fresh');
    if (el) {
      const r = el.getBoundingClientRect();
      const limit = window.innerHeight - 160;
      if (r.bottom > limit) window.scrollBy({ top: r.bottom - limit, behavior: 'smooth' });
    }
  }
}

function quitStudy() {
  state.session = null;
  go('home');
}

function renderStudy() {
  const ss = state.session;
  const cur = current();
  if (!cur) return renderDone();
  const { it, mode, lines } = cur;
  const allShown = ss.shown >= lines.length;
  const done = ss.finished.size;

  const prompt = mode === 'title'
    ? h('div', { class: 'prompt' },
      h('div', {}, h('span', { class: 'tag' }, label(it)), h('span', { class: 'crumb' }, it.chapter)),
      h('div', { class: 'p-title' }, it.title))
    : h('div', { class: 'prompt' },
      h('div', {}, h('span', { class: 'tag' }, label(it)), h('span', { class: 'crumb' }, it.chapter)),
      h('div', { class: 'p-q' }, it.q.map((t) => h('p', {}, t))),
      allShown ? h('div', { class: 'p-sub' }, it.title) : null);

  const answer = h('ol', { class: 'answer', 'aria-live': 'polite' },
    lines.map((ln, i) => {
      const n = String(i + 1);
      if (i < ss.shown) {
        return h('li', { class: [ln.q ? 'q' : '', i === ss.lastShown - 1 ? 'fresh' : ''].join(' '), 'data-n': n }, ln.t);
      }
      const isNext = i === ss.shown;
      return h('li', {
        class: `hidden${isNext ? ' next' : ''}`, 'data-n': n,
        onclick: () => { ss.shown = i + 1; ss.lastShown = ss.shown; renderStudyInPlace(); },
      }, ss.hint ? h('span', {}, h('span', { class: 'hint-text' }, hintOf(ln.t)), '……') : h('span', { class: 'ph', style: `width:${Math.min(100, 25 + ln.t.length / 2)}%` }));
    }));

  const pv = srs.preview(it.id, mode);
  const bar = allShown
    ? h('div', { class: 'actionbar' },
      h('div', { class: 'actionbar-in' },
        h('button', { class: 'rate again', onclick: () => rate('again') }, '言えなかった', h('small', {}, pv.again)),
        h('button', { class: 'rate hard', onclick: () => rate('hard') }, 'あやふや', h('small', {}, pv.hard)),
        h('button', { class: 'rate good', onclick: () => rate('good') }, '言えた', h('small', {}, pv.good))),
      h('div', { class: 'kbd-hint' }, 'キー 1 / 2 / 3 で評価'))
    : h('div', { class: 'actionbar' },
      h('div', { class: 'actionbar-in' },
        h('button', { class: `btn sec${ss.hint ? ' on' : ''}`, 'aria-pressed': String(ss.hint), onclick: () => { ss.hint = !ss.hint; renderStudyInPlace(); } }, 'ヒント'),
        h('button', { class: 'btn sec', onclick: () => reveal(true) }, '全部'),
        h('button', { class: 'btn primary', onclick: () => reveal() }, ss.shown === 0 ? '1文目を見る' : '次の文')),
      h('div', { class: 'kbd-hint' }, 'Space: 次の文 / A: 全部 / H: ヒント'));

  return h('div', {},
    topbar({
      left: h('button', { class: 'icon-btn', 'aria-label': '終了', onclick: quitStudy }, icon('close')),
      sub: `${srs.MODES[mode].label}　${Math.min(done + 1, ss.total)} / ${ss.total}`,
      right: h('span', { style: 'width:44px' }),
    }),
    h('div', { class: 'meter' }, h('i', { style: `width:${(done / ss.total) * 100}%` })),
    h('main', { class: 'wrap study' }, prompt, answer),
    bar);
}

function renderDone() {
  const ss = state.session;
  const r = ss.results;
  const weak = [...new Map(ss.queue.filter((c) => srs.status(c.id, c.mode) !== 'mastered').map((c) => [`${c.id}|${c.mode}`, c])).values()];
  return h('div', {},
    topbar({ title: '学習完了' }),
    h('main', { class: 'wrap' },
      h('div', { class: 'done' }, h('h2', {}, 'おつかれさまでした'), h('div', { class: 'muted' }, `${ss.total}件の論証を確認しました`)),
      h('div', { class: 'stats' },
        h('div', { class: 's-good' }, h('b', {}, r.good), '言えた'),
        h('div', { class: 's-hard' }, h('b', {}, r.hard), 'あやふや'),
        h('div', { class: 's-again' }, h('b', {}, r.again), '言えなかった')),
      weak.length && weak.length < ss.total ? h('button', { class: 'btn block', style: 'margin-bottom:10px', onclick: () => startSession(weak) }, `まだ覚えていない${weak.length}件をもう一度`) : null,
      h('button', { class: 'btn primary block', onclick: quitStudy }, 'ホームへ')));
}

// ---------- list / detail ----------
function renderList() {
  const s = subject();
  const q = state.listQuery.trim();
  const match = (it) => !q || `${label(it)} ${it.title} ${it.q.join('')} ${it.a.join('')}`.includes(q) || String(it.no) === q;
  const groups = new Map();
  for (const it of s.items.filter(match)) {
    const g = `${it.chapter}${it.section ? `〈${it.section}〉` : ''}`;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(it);
  }

  const search = h('input', {
    type: 'search', placeholder: '題名・本文・番号で検索', value: state.listQuery, 'aria-label': '検索',
    oninput: (e) => {
      state.listQuery = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const el = app.querySelector('input[type=search]');
      el.focus();
      el.setSelectionRange(pos, pos);
    },
  });

  return h('div', {},
    topbar({ left: h('button', { class: 'icon-btn', 'aria-label': '戻る', onclick: () => go('home') }, icon('back')), title: `論証一覧・${s.label}` }),
    h('main', { class: 'wrap', style: 'padding-top:0' },
      h('div', { class: 'search' }, search),
      h('div', { class: 'legend', style: 'margin:0 4px' },
        h('span', {}, h('span', { class: 'dot mastered' }), '覚えた'),
        h('span', {}, h('span', { class: 'dot learning' }), '学習中'),
        h('span', {}, '（点の左：題名、右：問題提起）')),
      groups.size === 0 ? h('div', { class: 'empty' }, '見つかりません') : null,
      [...groups].map(([g, items]) => [
        h('div', { class: 'group-h' }, g),
        h('div', { class: 'list' }, items.map((it) => h('button', { class: 'item', onclick: () => go('detail', { detailId: it.id }) },
          h('span', { class: 'no' }, it.no),
          h('span', { class: 't' }, it.title),
          h('span', { class: 'dots' }, Object.keys(srs.MODES).map((m) => h('span', { class: `dot ${srs.status(it.id, m)}` })))))),
      ])));
}

function renderDetail() {
  const it = itemById(state.detailId);
  const statusText = { new: '未学習', learning: '学習中', mastered: '覚えた' };
  return h('div', {},
    topbar({ left: h('button', { class: 'icon-btn', 'aria-label': '戻る', onclick: () => go('list') }, icon('back')), title: label(it) }),
    h('main', { class: 'wrap' },
      h('div', { class: 'card detail' },
        h('div', { class: 'crumb', style: 'margin-bottom:6px' }, `${it.chapter}${it.section ? `〈${it.section}〉` : ''}　p.${it.page}`),
        h('div', { style: 'font-size:19px;font-weight:700;margin-bottom:14px;line-height:1.5' }, it.title),
        it.q.map((t) => h('p', { class: 'q' }, t)),
        it.a.map((t) => h('p', {}, t)),
        h('div', { class: 'st-row' }, Object.entries(srs.MODES).map(([m, x]) => {
          const st = srs.status(it.id, m);
          return h('span', { class: `chip ${st}` }, `${x.short}：${statusText[st]}`);
        }))),
      Object.entries(srs.MODES).map(([m, x]) => h('button', { class: 'btn block', style: 'margin-bottom:10px', onclick: () => startSession([{ id: it.id, mode: m }]) }, `${x.label} で練習`))));
}

// ---------- settings ----------
function renderSettings() {
  const fileInput = h('input', {
    type: 'file', accept: 'application/json,.json', style: 'display:none',
    onchange: async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        srs.importProgress(await f.text());
        toast('進捗を読み込みました');
      } catch (ex) {
        toast(ex.message);
      }
      e.target.value = '';
    },
  });
  const exportFile = () => {
    const blob = new Blob([srs.exportProgress()], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `ronsho-progress-${new Date().toISOString().slice(0, 10)}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const updated = new Date(state.data.version).toLocaleString('ja-JP');
  return h('div', {},
    topbar({ left: h('button', { class: 'icon-btn', 'aria-label': '戻る', onclick: () => go('home') }, icon('back')), title: '設定' }),
    h('main', { class: 'wrap' },
      h('section', { class: 'card' },
        h('h2', {}, '進捗データ'),
        h('p', { class: 'small muted', style: 'margin-top:0' }, '進捗はこの端末のブラウザに保存されます。別の端末に移すときは、書き出したファイルをもう一方で読み込んでください（新しい記録が優先されます）。'),
        h('div', { class: 'row', style: 'flex-wrap:wrap' },
          h('button', { class: 'btn grow', onclick: exportFile }, '書き出す'),
          h('button', { class: 'btn grow', onclick: () => fileInput.click() }, '読み込む'), fileInput)),
      h('section', { class: 'card' },
        h('h2', {}, 'その他'),
        h('div', { class: 'small muted', style: 'margin-bottom:12px' }, `データ更新日時：${updated}`),
        h('button', {
          class: 'btn block', style: 'margin-bottom:10px',
          onclick: () => { localStorage.removeItem(KEY_STORE); location.reload(); },
        }, 'ロックする（この端末の記憶を消す）'),
        h('button', {
          class: 'btn block danger',
          onclick: () => { if (confirm('すべての進捗を消去します。よろしいですか？')) { srs.resetProgress(); toast('進捗を消去しました'); } },
        }, '進捗をすべて消去'))));
}

// ---------- keyboard ----------
document.addEventListener('keydown', (e) => {
  if (state.view !== 'study' || !state.session || e.target.closest('input, select, textarea')) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const cur = current();
  if (!cur) {
    if (e.key === 'Enter') quitStudy();
    return;
  }
  const allShown = state.session.shown >= cur.lines.length;
  if (e.key === 'Escape') return quitStudy();
  if (!allShown) {
    if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); reveal(); }
    else if (e.key === 'a' || e.key === 'A') reveal(true);
    else if (e.key === 'h' || e.key === 'H') { state.session.hint = !state.session.hint; renderStudyInPlace(); }
  } else {
    const map = { 1: 'again', 2: 'hard', 3: 'good' };
    if (map[e.key]) { e.preventDefault(); rate(map[e.key]); }
  }
});

boot().catch((e) => {
  app.replaceChildren(h('main', { class: 'lock' }, h('div', { class: 'lock-box' }, h('h1', {}, '読み込みエラー'), h('p', {}, e.message))));
});
