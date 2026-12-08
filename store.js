// 本機資料層：所有資料先存在 localStorage，雲端同步只是把它跟 Supabase 對齊。
const KEY = 'jizhang-data-v1';

const DEFAULT_CATEGORIES = {
  expense: [
    { id: 'food', name: '餐飲', icon: '🍱' },
    { id: 'transport', name: '交通', icon: '🚌' },
    { id: 'shopping', name: '購物', icon: '🛍️' },
    { id: 'fun', name: '娛樂', icon: '🎮' },
    { id: 'home', name: '居家', icon: '🏠' },
    { id: 'health', name: '醫療', icon: '💊' },
    { id: 'learn', name: '教育', icon: '📚' },
    { id: 'other-ex', name: '其他', icon: '📦' },
  ],
  income: [
    { id: 'salary', name: '薪水', icon: '💰' },
    { id: 'bonus', name: '獎金', icon: '🎁' },
    { id: 'invest', name: '投資', icon: '📈' },
    { id: 'other-in', name: '其他', icon: '💵' },
  ],
  // 投資：錢變成資產，不算花費，不計入每月支出和預算
  invest: [
    { id: 'inv-house', name: '房產', icon: '🏠' },
    { id: 'inv-stock', name: '股票', icon: '📈' },
    { id: 'inv-etf', name: 'ETF', icon: '📊' },
    { id: 'inv-fund', name: '基金', icon: '💼' },
    { id: 'inv-deposit', name: '定存', icon: '🏦' },
    { id: 'inv-other', name: '其他投資', icon: '🪙' },
  ],
};
export const TYPES = ['expense', 'income', 'invest'];
export const TYPE_LABEL = { expense: '支出', income: '收入', invest: '投資' };

// 舊資料或舊備份沒有某個類型的分類時，補上預設值
function normalizeSettings(st) {
  const b = blank().settings;
  const out = { ...b, ...st, categories: { ...(st?.categories || {}) }, budgets: { ...b.budgets, ...(st?.budgets || {}) } };
  for (const t of TYPES) if (!Array.isArray(out.categories[t])) out.categories[t] = structuredClone(DEFAULT_CATEGORIES[t]);
  return out;
}

function nowIso() { return new Date().toISOString(); }

export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function blank() {
  return {
    transactions: [],          // { id, type, amount, category, date, note, updated_at, deleted }
    settings: {                // 分類與預算整包同步
      categories: structuredClone(DEFAULT_CATEGORIES),
      budgets: { total: 0, byCategory: {} },
      updated_at: '1970-01-01T00:00:00.000Z',
    },
    sync: { dirtyTx: [], dirtySettings: false, lastPulledAt: null },
  };
}

let state = load();
const listeners = new Set();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return blank();
    const s = JSON.parse(raw);
    const b = blank();
    return { ...b, ...s, settings: normalizeSettings(s.settings), sync: { ...b.sync, ...s.sync } };
  } catch {
    return blank();
  }
}

function save() {
  localStorage.setItem(KEY, JSON.stringify(state));
}

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(local = true) { save(); listeners.forEach((fn) => fn({ local })); }

export function getState() { return state; }

/* ---------- 交易 ---------- */
export function activeTransactions() {
  return state.transactions.filter((t) => !t.deleted);
}

export function upsertTransaction(tx) {
  const row = { ...tx, id: tx.id || uuid(), amount: Number(tx.amount), updated_at: nowIso(), deleted: false };
  const i = state.transactions.findIndex((t) => t.id === row.id);
  if (i >= 0) state.transactions[i] = row; else state.transactions.push(row);
  markDirty(row.id);
  emit();
  return row;
}

export function deleteTransaction(id) {
  const t = state.transactions.find((x) => x.id === id);
  if (!t) return;
  t.deleted = true;            // 軟刪除，才能同步到其他裝置
  t.updated_at = nowIso();
  markDirty(id);
  emit();
}

function markDirty(id) {
  if (!state.sync.dirtyTx.includes(id)) state.sync.dirtyTx.push(id);
}

/* ---------- 分類與預算 ---------- */
export function categories(type) {
  return state.settings.categories[type].filter((c) => !c.hidden);
}
export function allCategories(type) { return state.settings.categories[type]; }
export function findCategory(type, id) {
  return state.settings.categories[type].find((c) => c.id === id) || { id, name: '未分類', icon: '❔' };
}

export function updateSettings(mutator) {
  mutator(state.settings);
  state.settings.updated_at = nowIso();
  state.sync.dirtySettings = true;
  emit();
}

/* ---------- 同步用（給 sync.js） ---------- */
export function takeDirty() {
  return {
    txs: state.transactions.filter((t) => state.sync.dirtyTx.includes(t.id)).map((t) => ({ ...t })),
    settings: state.sync.dirtySettings ? structuredClone(state.settings) : null,
  };
}
// 只清掉「上傳後沒有再被修改」的項目，避免同步途中的新修改被漏掉
export function clearDirty(pushedTxs, pushedSettingsAt) {
  const done = new Set(pushedTxs.filter((p) => state.transactions.find((t) => t.id === p.id)?.updated_at === p.updated_at).map((p) => p.id));
  state.sync.dirtyTx = state.sync.dirtyTx.filter((id) => !done.has(id));
  if (pushedSettingsAt && pushedSettingsAt === state.settings.updated_at) state.sync.dirtySettings = false;
  save();
}
// 合併遠端資料：以 updated_at 較新的為準
export function mergeRemote(remoteTxs, remoteSettings, pulledAt) {
  let changed = false;
  for (const r of remoteTxs) {
    const i = state.transactions.findIndex((t) => t.id === r.id);
    if (i < 0) { state.transactions.push(r); changed = true; continue; }
    if (new Date(r.updated_at) > new Date(state.transactions[i].updated_at)) {
      state.transactions[i] = r;
      state.sync.dirtyTx = state.sync.dirtyTx.filter((id) => id !== r.id);
      changed = true;
    }
  }
  if (remoteSettings && new Date(remoteSettings.updated_at) > new Date(state.settings.updated_at)) {
    state.settings = normalizeSettings(remoteSettings);
    state.sync.dirtySettings = false;
    changed = true;
  }
  if (pulledAt) state.sync.lastPulledAt = pulledAt;
  if (changed) emit(false); else save();
  return changed;
}
export function resetSyncCursor() {
  state.sync.lastPulledAt = null;
  // 換帳號或第一次登入：把本機所有資料都當成待上傳
  state.sync.dirtyTx = state.transactions.map((t) => t.id);
  state.sync.dirtySettings = true;
  save();
}

/* ---------- 匯出 / 匯入 ---------- */
export function exportJson() {
  return JSON.stringify({ app: 'jizhang', version: 1, transactions: state.transactions, settings: state.settings }, null, 2);
}
export function importJson(text) {
  const d = JSON.parse(text);
  if (!Array.isArray(d.transactions) || !d.settings) throw new Error('檔案格式不對');
  const stamp = nowIso();
  for (const t of d.transactions) {
    const row = { ...t, updated_at: stamp };
    const i = state.transactions.findIndex((x) => x.id === row.id);
    if (i >= 0) state.transactions[i] = row; else state.transactions.push(row);
    markDirty(row.id);
  }
  state.settings = { ...normalizeSettings(d.settings), updated_at: stamp };
  state.sync.dirtySettings = true;
  emit();
  return d.transactions.length;
}
export function exportCsv() {
  const head = ['日期', '類型', '分類', '金額', '備註'];
  const rows = activeTransactions()
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((t) => [t.date, TYPE_LABEL[t.type] || t.type, findCategory(t.type, t.category).name, t.amount, t.note || '']);
  const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  return '﻿' + [head, ...rows].map((r) => r.map(esc).join(',')).join('\n');
}
