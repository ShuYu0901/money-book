// Supabase 雲端同步：本機優先，連線時先拉遠端、合併，再推本機的變更。
import * as store from './store.js';

const CFG_KEY = 'jizhang-cloud-v1';
let client = null;
let session = null;
let syncing = false;
let pending = false;
let timer = null;
const statusListeners = new Set();
let status = { state: 'off', text: '未啟用同步' };

export function getConfig() {
  try { return JSON.parse(localStorage.getItem(CFG_KEY)) || {}; } catch { return {}; }
}
export function getStatus() { return status; }
export function getUser() { return session?.user || null; }
export function onStatus(fn) { statusListeners.add(fn); fn(status); }
function setStatus(state, text) { status = { state, text }; statusListeners.forEach((fn) => fn(status)); }

export async function saveConfig(url, key) {
  url = url.trim().replace(/\/+$/, '');
  key = key.trim();
  localStorage.setItem(CFG_KEY, JSON.stringify({ url, key }));
  client = null;
  await init();
}
export function clearConfig() {
  localStorage.removeItem(CFG_KEY);
  client = null; session = null;
  setStatus('off', '未啟用同步');
}

export async function init() {
  const { url, key } = getConfig();
  if (!url || !key) { setStatus('off', '未啟用同步'); return; }
  try {
    const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
    client = createClient(url, key, { auth: { persistSession: true, storageKey: 'jizhang-auth' } });
  } catch (e) {
    setStatus('error', '同步元件載入失敗');
    return;
  }
  const { data } = await client.auth.getSession();
  session = data.session;
  client.auth.onAuthStateChange((_evt, s) => { session = s; });
  if (!session) { setStatus('login', '尚未登入'); return; }
  setStatus('idle', '已同步');
  syncNow();
}

export async function signIn(email, password, isSignUp) {
  if (!client) throw new Error('請先填好 Supabase 設定');
  const fn = isSignUp ? client.auth.signUp.bind(client.auth) : client.auth.signInWithPassword.bind(client.auth);
  const { data, error } = await fn({ email, password });
  if (error) throw error;
  if (!data.session) return 'confirm'; // 需要先到信箱點確認信
  session = data.session;
  store.resetSyncCursor();   // 第一次登入：本機資料全部上傳一次
  setStatus('idle', '已同步');
  await syncNow();
  return 'ok';
}

export async function signOut() {
  if (client) await client.auth.signOut();
  session = null;
  setStatus('login', '尚未登入');
}

// 本機有變更時呼叫：1.5 秒後自動同步（連續修改只會同步一次）
export function scheduleSync() {
  if (!client || !session) return;
  clearTimeout(timer);
  timer = setTimeout(syncNow, 1500);
}

export async function syncNow() {
  if (!client || !session) return;
  if (!navigator.onLine) { setStatus('offline', '離線中，稍後同步'); return; }
  if (syncing) { pending = true; return; }
  syncing = true;
  setStatus('syncing', '同步中…');
  try {
    await pull();
    await push();
    setStatus('idle', `已同步 ${new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}`);
  } catch (e) {
    console.error(e);
    setStatus('error', '同步失敗，點此重試');
  } finally {
    syncing = false;
    if (pending) { pending = false; syncNow(); }
  }
}

async function pull() {
  const st = store.getState();
  const cursor = st.sync.lastPulledAt;
  const rows = [];
  let maxServer = cursor;
  for (let from = 0; ; from += 1000) {
    let q = client.from('transactions').select('*').order('server_updated_at', { ascending: true }).range(from, from + 999);
    // 往前多抓 5 秒，避免剛好同時寫入的資料被漏掉（合併本來就不怕重複）
    if (cursor) q = q.gt('server_updated_at', new Date(new Date(cursor).getTime() - 5000).toISOString());
    const { data, error } = await q;
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) break;
  }
  for (const r of rows) if (!maxServer || r.server_updated_at > maxServer) maxServer = r.server_updated_at;

  const { data: setRows, error: setErr } = await client.from('user_settings').select('data, updated_at').limit(1);
  if (setErr) throw setErr;
  const remoteSettings = setRows[0] ? { ...setRows[0].data, updated_at: setRows[0].updated_at } : null;

  const txs = rows.map((r) => ({
    id: r.id, type: r.type, amount: Number(r.amount), category: r.category,
    date: r.date, note: r.note || '', updated_at: r.updated_at, deleted: r.deleted,
  }));
  store.mergeRemote(txs, remoteSettings, maxServer);
}

async function push() {
  const { txs, settings } = store.takeDirty();
  const uid = session.user.id;
  for (let i = 0; i < txs.length; i += 500) {
    const chunk = txs.slice(i, i + 500).map((t) => ({
      id: t.id, user_id: uid, type: t.type, amount: t.amount, category: t.category,
      date: t.date, note: t.note || '', updated_at: t.updated_at, deleted: !!t.deleted,
    }));
    const { error } = await client.from('transactions').upsert(chunk, { onConflict: 'id' });
    if (error) throw error;
  }
  if (settings) {
    const { updated_at, ...data } = settings;
    const { error } = await client.from('user_settings').upsert({ user_id: uid, data, updated_at }, { onConflict: 'user_id' });
    if (error) throw error;
  }
  store.clearDirty(txs, settings?.updated_at);
}

window.addEventListener('online', () => syncNow());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
