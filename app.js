import * as store from './store.js';
import * as sync from './sync.js';
import { dailyBarChart, donutChart } from './charts.js';

const $ = (s, el = document) => el.querySelector(s);
const view = $('#view');
const money = (n) => `${n < 0 ? '-' : ''}$${Math.abs(Math.round(n)).toLocaleString('zh-TW')}`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

const ui = {
  tab: 'list',
  month: todayStr().slice(0, 7),   // YYYY-MM
  statsType: 'expense',
};

/* ---------- 共用計算 ---------- */
function monthTxs(month, type) {
  return store.activeTransactions().filter((t) => t.date.startsWith(month) && (!type || t.type === type));
}
function sum(list) { return list.reduce((s, t) => s + Number(t.amount), 0); }

function budgetLevel(spent, budget) {
  if (!budget) return null;
  const r = spent / budget;
  if (r > 1) return { cls: 'critical', icon: '⛔', label: '已超支', r };
  if (r >= 0.8) return { cls: 'warning', icon: '⚠️', label: '快用完', r };
  return { cls: 'good', icon: '✅', label: '正常', r };
}

function budgetAlerts(month) {
  const { budgets } = store.getState().settings;
  const out = [];
  const exp = monthTxs(month, 'expense');
  const total = budgetLevel(sum(exp), budgets.total);
  if (total && total.cls !== 'good') out.push({ ...total, name: '本月總預算', spent: sum(exp), budget: budgets.total });
  for (const [cid, b] of Object.entries(budgets.byCategory)) {
    const spent = sum(exp.filter((t) => t.category === cid));
    const lv = budgetLevel(spent, b);
    if (lv && lv.cls !== 'good') out.push({ ...lv, name: store.findCategory('expense', cid).name, spent, budget: b });
  }
  return out;
}

function monthLabel(m) { const [y, mm] = m.split('-'); return `${y} 年 ${Number(mm)} 月`; }
function shiftMonth(m, d) {
  const [y, mm] = m.split('-').map(Number);
  const dt = new Date(y, mm - 1 + d, 1);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}`;
}
function monthSwitch() {
  return `<div class="month-switch">
    <button type="button" data-month="-1" aria-label="上個月">‹</button>
    <span class="label">${monthLabel(ui.month)}</span>
    <button type="button" data-month="1" aria-label="下個月">›</button>
  </div>`;
}

/* ---------- 明細 ---------- */
function renderList() {
  const txs = monthTxs(ui.month).sort((a, b) => b.date.localeCompare(a.date) || b.updated_at.localeCompare(a.updated_at));
  const inc = sum(txs.filter((t) => t.type === 'income'));
  const exp = sum(txs.filter((t) => t.type === 'expense'));
  const inv = sum(txs.filter((t) => t.type === 'invest'));
  const alerts = budgetAlerts(ui.month);

  let html = monthSwitch();
  html += `<div class="view narrow">`;
  html += `<div class="card summary">
    <div><div class="k">收入</div><div class="v income">${money(inc)}</div></div>
    <div><div class="k">支出</div><div class="v expense">${money(exp)}</div></div>
    <div><div class="k">投資</div><div class="v invest">${money(inv)}</div></div>
    <div><div class="k">結餘</div><div class="v">${money(inc - exp - inv)}</div></div>
  </div>
  <div class="small muted summary-note">結餘 = 收入 − 支出 − 投資；投資不算在支出和預算裡</div>`;
  for (const a of alerts) {
    html += `<div class="alert ${a.cls}"><span class="ico">${a.icon}</span><div><b>${esc(a.name)}${a.label}</b>
      <div class="small muted">已花 ${money(a.spent)} / 預算 ${money(a.budget)}（${Math.round(a.r * 100)}%）</div></div></div>`;
  }
  if (!txs.length) {
    html += `<div class="empty"><div class="big">🧾</div>這個月還沒有紀錄<br>按下方的 ＋ 記第一筆吧</div>`;
  } else {
    const byDay = {};
    for (const t of txs) (byDay[t.date] ||= []).push(t);
    for (const [day, list] of Object.entries(byDay)) {
      const d = new Date(day + 'T00:00:00');
      const dayExp = sum(list.filter((t) => t.type === 'expense'));
      html += `<div class="day-group"><div class="day-head"><span>${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）</span><span>${dayExp ? '支出 ' + money(dayExp) : ''}</span></div><div class="card" style="padding:4px 12px">`;
      for (const t of list) {
        const c = store.findCategory(t.type, t.category);
        html += `<button class="tx" type="button" data-edit="${t.id}">
          <span class="emoji">${c.icon}</span>
          <span class="info"><div class="name">${esc(c.name)}</div>${t.note ? `<div class="note">${esc(t.note)}</div>` : ''}</span>
          <span class="amt ${t.type}">${{ expense: '-', income: '+', invest: '→ ' }[t.type] || ''}${money(t.amount)}</span>
        </button>`;
      }
      html += `</div></div>`;
    }
  }
  html += `</div>`;
  view.innerHTML = html;
}

/* ---------- 統計 ---------- */
// 分類圓餅圖：前 7 名各一色，其餘併成「其餘」（灰色）
function donutCard(id, title, centerTitle, list, type, emptyText) {
  const byCat = {};
  for (const t of list) byCat[t.category] = (byCat[t.category] || 0) + Number(t.amount);
  const rows = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const total = rows.reduce((s, r) => s + r[1], 0);
  const TOP = 7;
  const slices = rows.slice(0, TOP).map(([cid, v], i) => { const c = store.findCategory(type, cid); return { label: c.name, icon: c.icon, value: v, color: `var(--cat-${i + 1})` }; });
  const rest = rows.slice(TOP);
  if (rest.length) slices.push({ label: `其餘 ${rest.length} 類`, icon: '…', value: rest.reduce((s, r) => s + r[1], 0), color: 'var(--cat-other)', rest });
  let html = `<div class="card"><h2>${title}</h2>`;
  if (!rows.length) html += `<div class="muted small">${emptyText}</div>`;
  else {
    html += `<div class="donut-layout"><div id="${id}"></div><div class="legend" data-legend="${id}">`;
    slices.forEach((sl, i) => {
      html += `<button type="button" class="legend-row"><span class="swatch" style="background:${sl.color}"></span><span>${sl.icon}</span>
        <span><b>${esc(sl.label)}</b> <span class="muted small">${Math.round((sl.value / total) * 100)}%</span>${sl.rest ? `<div class="small muted">${sl.rest.map(([cid, v]) => `${esc(store.findCategory(type, cid).name)} ${money(v)}`).join('、')}</div>` : ''}</span>
        <span class="val">${money(sl.value)}</span></button>`;
    });
    html += `</div></div>`;
  }
  html += `</div>`;
  const mount = () => {
    if (!slices.length) return;
    const legendRows = [...view.querySelectorAll(`[data-legend="${id}"] .legend-row`)];
    const donut = donutChart($('#' + id), slices, { fmt: money, title: centerTitle, onSelect: (i) => legendRows.forEach((el, j) => el.classList.toggle('on', j === i)) });
    legendRows.forEach((el, j) => el.addEventListener('click', () => donut.select(j)));
  };
  return { html, mount };
}

function monthBars(title, type) {
  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(ui.month, i - 5));
  const mv = months.map((mm) => sum(monthTxs(mm, type)));
  const mmax = Math.max(...mv, 1);
  let html = `<div class="card"><h2>${title}</h2>`;
  months.forEach((mm, i) => {
    html += `<div class="cat-row month"><span class="emoji">${Number(mm.slice(5))} 月</span><span class="nm"></span><span class="val">${money(mv[i])}</span>
      <span class="bar"><i style="width:${(mv[i] / mmax) * 100}%"></i></span></div>`;
  });
  return html + `</div>`;
}

function renderStats() {
  const type = ui.statsType;
  const label = store.TYPE_LABEL[type];
  const txs = monthTxs(ui.month, type);
  let html = monthSwitch() + `<div class="view">`;
  html += `<div class="seg" style="margin-bottom:12px">${store.TYPES.map((t) => `<button type="button" data-stype="${t}" class="${type === t ? 'on' : ''}">${store.TYPE_LABEL[t]}</button>`).join('')}</div>`;
  html += `<div class="grid">`;
  const mounts = [];

  if (type === 'invest') {
    // 投資分配：從第一筆到這個月底，累計投入了多少在各類資產
    const [yy, mmm] = ui.month.split('-').map(Number);
    const end = `${ui.month}-${pad(new Date(yy, mmm, 0).getDate())}`;
    const all = store.activeTransactions().filter((t) => t.type === 'invest' && t.date <= end);
    const d1 = donutCard('donutAll', `投資分配 <span class="muted small">累計至 ${mmm} 月底</span>`, '累計投入', all, 'invest', '還沒有投資紀錄。記帳時選「投資」就會出現在這裡。');
    const d2 = donutCard('donutMonth', `本月投入`, '本月投入', txs, 'invest', '這個月沒有投資紀錄');
    html += d1.html + d2.html + monthBars('近 6 個月投入', 'invest');
    mounts.push(d1.mount, d2.mount);
  } else {
    const total = sum(txs);
    const d = donutCard('donut', `各分類${label}`, `總${label}`, txs, type, `這個月沒有${label}紀錄`);
    html += d.html;
    mounts.push(d.mount);
    const [y, m] = ui.month.split('-').map(Number);
    const days = new Date(y, m, 0).getDate();
    const daily = Array(days).fill(0);
    for (const t of txs) daily[Number(t.date.slice(8, 10)) - 1] += Number(t.amount);
    const avg = total / (ui.month === todayStr().slice(0, 7) ? new Date().getDate() : days);
    html += `<div class="card"><h2>每日${label} <span class="muted small">日均 ${money(avg)}</span></h2><div id="dailyChart"></div>
      <div class="small muted" style="margin-top:6px">點長條可看當天金額</div></div>`;
    mounts.push(() => dailyBarChart($('#dailyChart'), daily, { label: (i) => `${m}/${i + 1}`, fmt: money }));
    html += monthBars(`近 6 個月${label}`, type);
  }
  html += `</div></div>`;
  view.innerHTML = html;
  mounts.forEach((f) => f());
}

/* ---------- 預算 ---------- */
function renderBudget() {
  const { budgets } = store.getState().settings;
  const exp = monthTxs(ui.month, 'expense');
  let html = monthSwitch() + `<div class="view grid">`;

  const row = (name, icon, spent, b, key) => {
    const lv = budgetLevel(spent, b);
    const pct = b ? Math.min(100, (spent / b) * 100) : 0;
    return `<div class="budget-row">
      <div class="line1"><span>${icon} <b>${esc(name)}</b></span>
        <input class="budget-input" inputmode="numeric" placeholder="未設定" data-budget="${key}" value="${b || ''}" aria-label="${esc(name)}預算"></div>
      ${b ? `<div class="progress"><i class="${lv.cls}" style="width:${pct}%"></i></div>
      <div class="line2"><span>已花 ${money(spent)}，${spent <= b ? '剩 ' + money(b - spent) : '超出 ' + money(spent - b)}</span>
      <span class="status">${lv.icon} ${lv.label} ${Math.round(lv.r * 100)}%</span></div>` : `<div class="line2"><span>已花 ${money(spent)}</span></div>`}
    </div>`;
  };

  html += `<div class="card"><h2>每月總預算</h2>${row('全部支出', '💼', sum(exp), budgets.total, 'total')}</div>`;
  html += `<div class="card"><h2>分類預算 <span class="muted small">每個月都套用同樣的金額</span></h2>`;
  for (const c of store.categories('expense')) {
    html += row(c.name, c.icon, sum(exp.filter((t) => t.category === c.id)), budgets.byCategory[c.id], c.id);
  }
  html += `</div><div class="small muted" style="padding:0 4px">用到 80% 會顯示「快用完」，超過 100% 顯示「已超支」；記帳時也會跳出提醒。</div></div>`;
  view.innerHTML = html;
}

/* ---------- 設定 ---------- */
function renderSettings() {
  const cfg = sync.getConfig();
  const user = sync.getUser();
  const st = sync.getStatus();
  let html = `<div class="view grid" style="padding-top:8px">`;

  html += `<div class="card"><h2>☁️ 雲端同步（Supabase）</h2>`;
  if (!cfg.url) {
    html += `<p class="small muted" style="margin-top:0">填入你自己 Supabase 專案的網址和 anon key，就能在手機、電腦之間同步。設定步驟請看 README。</p>`;
  }
  html += `<div class="field"><label>Project URL</label><input id="cfgUrl" placeholder="https://xxxx.supabase.co" value="${esc(cfg.url || '')}" autocomplete="off"></div>
    <div class="field"><label>anon public key</label><input id="cfgKey" placeholder="eyJhbGciOi..." value="${esc(cfg.key || '')}" autocomplete="off"></div>
    <div class="row"><button class="btn primary" id="cfgSave" type="button">儲存設定</button>${cfg.url ? `<button class="btn" id="cfgClear" type="button">停用同步</button>` : ''}</div>`;
  if (cfg.url) {
    html += `<hr style="border:0;border-top:1px solid var(--border);margin:14px 0">`;
    if (user) {
      html += `<p style="margin:0 0 8px">已登入：<b>${esc(user.email)}</b><br><span class="small muted">${esc(st.text)}</span></p>
        <div class="row"><button class="btn primary" id="syncNow" type="button">立即同步</button><button class="btn" id="signOut" type="button">登出</button></div>`;
    } else {
      html += `<div class="field"><label>Email</label><input id="authEmail" type="email" autocomplete="email"></div>
        <div class="field"><label>密碼（至少 6 碼）</label><input id="authPw" type="password" autocomplete="current-password"></div>
        <div class="row"><button class="btn primary" id="signIn" type="button">登入</button><button class="btn" id="signUp" type="button">註冊新帳號</button></div>
        <p class="small muted" style="margin-bottom:0">第一次登入時，手機上已經記的帳會一起上傳。</p>`;
    }
  }
  html += `</div>`;

  for (const type of store.TYPES) {
    html += `<div class="card"><h2>${store.TYPE_LABEL[type]}分類</h2>`;
    for (const c of store.categories(type)) {
      html += `<div class="list-edit"><input class="emo" data-cat-icon="${type}:${c.id}" value="${esc(c.icon)}" aria-label="圖示">
        <input data-cat-name="${type}:${c.id}" value="${esc(c.name)}" aria-label="名稱">
        <button class="icon-btn" type="button" data-cat-del="${type}:${c.id}" aria-label="刪除${esc(c.name)}">🗑️</button></div>`;
    }
    html += `<button class="btn block" type="button" data-cat-add="${type}" style="margin-top:6px">＋ 新增分類</button></div>`;
  }

  html += `<div class="card"><h2>💾 備份</h2>
    <div class="row" style="margin-bottom:8px"><button class="btn" id="expJson" type="button">匯出備份檔</button><button class="btn" id="impJson" type="button">匯入備份檔</button></div>
    <button class="btn block" id="expCsv" type="button">匯出 CSV（Excel 可開）</button>
    <input type="file" id="impFile" accept="application/json,.json" hidden></div>`;
  html += `<div><p class="small muted" style="text-align:center;margin-bottom:4px">共 ${store.activeTransactions().length} 筆紀錄</p>
    <p class="version">版本 v${esc(window.APP_VERSION || '?')} · <button class="btn" id="checkUpdate" type="button" style="padding:4px 10px;font-size:12px">檢查更新</button></p></div></div>`;
  view.innerHTML = html;
}

/* ---------- 記一筆（底部面板） ---------- */
const sheet = $('#sheet');
const back = $('#sheetBack');
let draft = null;

function openSheet(tx) {
  draft = tx ? { ...tx } : { type: 'expense', amount: '', category: store.categories('expense')[0]?.id, date: todayStr(), note: '' };
  renderSheet();
  sheet.classList.add('open');
  back.classList.add('open');
  if (!tx) setTimeout(() => $('#amt', sheet)?.focus(), 250);
}
function closeSheet() {
  sheet.classList.remove('open');
  back.classList.remove('open');
  draft = null;
}
function renderSheet() {
  const cats = store.categories(draft.type);
  if (!cats.some((c) => c.id === draft.category) && !draft.id) draft.category = cats[0]?.id;
  sheet.innerHTML = `<div class="grab"></div>
    <div class="seg">${store.TYPES.map((t) => `<button type="button" data-dtype="${t}" class="${draft.type === t ? 'on' : ''}">${store.TYPE_LABEL[t]}</button>`).join('')}</div>
    <input class="amount-input" id="amt" inputmode="decimal" placeholder="0" value="${draft.amount}" aria-label="金額">
    <div class="cat-grid">${cats.map((c) => `<button type="button" data-dcat="${c.id}" class="${c.id === draft.category ? 'on' : ''}"><span class="e">${c.icon}</span>${esc(c.name)}</button>`).join('')}</div>
    <div class="row"><div class="field"><label>日期</label><input type="date" id="dDate" value="${draft.date}"></div></div>
    <div class="field"><label>備註</label><input id="dNote" placeholder="例如：午餐便當" value="${esc(draft.note)}"></div>
    <button class="btn primary block" id="dSave" type="button">${draft.id ? '儲存修改' : '記下來'}</button>
    ${draft.id ? `<button class="btn danger block" id="dDel" type="button" style="margin-top:6px">刪除這筆</button>` : ''}`;
}
function readDraftInputs() {
  draft.amount = $('#amt', sheet).value;
  draft.date = $('#dDate', sheet).value;
  draft.note = $('#dNote', sheet).value;
}

sheet.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.dtype) { readDraftInputs(); draft.type = b.dataset.dtype; renderSheet(); }
  else if (b.dataset.dcat) { readDraftInputs(); draft.category = b.dataset.dcat; renderSheet(); }
  else if (b.id === 'dSave') saveDraft();
  else if (b.id === 'dDel') {
    if (confirm('確定要刪除這筆紀錄嗎？')) { store.deleteTransaction(draft.id); closeSheet(); toast('已刪除'); }
  }
});
sheet.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') saveDraft(); });
back.addEventListener('click', closeSheet);

function saveDraft() {
  readDraftInputs();
  const amount = Number(String(draft.amount).replace(/,/g, ''));
  if (!amount || amount <= 0) { toast('請輸入金額'); $('#amt', sheet).focus(); return; }
  if (!draft.category) { toast('請選一個分類'); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) { toast('請選日期'); return; }
  const saved = store.upsertTransaction({ ...draft, amount, note: draft.note.trim() });
  closeSheet();
  ui.month = saved.date.slice(0, 7);
  // 預算提醒
  if (saved.type === 'expense') {
    const alerts = budgetAlerts(ui.month).filter((a) => a.name === '本月總預算' || a.name === store.findCategory('expense', saved.category).name);
    if (alerts.length) { const a = alerts.sort((x, y) => y.r - x.r)[0]; toast(`${a.icon} ${a.name}${a.label}（${Math.round(a.r * 100)}%）`, 3500); return; }
  }
  toast('已記下 ✓');
}

/* ---------- 事件 ---------- */
view.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.month) { ui.month = shiftMonth(ui.month, Number(b.dataset.month)); render(); return; }
  if (b.dataset.edit) { const t = store.getState().transactions.find((x) => x.id === b.dataset.edit); if (t) openSheet(t); return; }
  if (b.dataset.stype) { ui.statsType = b.dataset.stype; render(); return; }
  if (b.dataset.catAdd) {
    const type = b.dataset.catAdd;
    store.updateSettings((s) => s.categories[type].push({ id: store.uuid().slice(0, 8), name: '新分類', icon: '🏷️' }));
    return;
  }
  if (b.dataset.catDel) {
    const [type, id] = b.dataset.catDel.split(':');
    if (store.categories(type).length <= 1) { toast('至少要留一個分類'); return; }
    if (!confirm('刪除後，舊紀錄仍會保留這個分類名稱。確定刪除？')) return;
    store.updateSettings((s) => {
      const c = s.categories[type].find((x) => x.id === id);
      if (c) c.hidden = true;
      if (type === 'expense') delete s.budgets.byCategory[id];
    });
    return;
  }
  try {
    switch (b.id) {
      case 'cfgSave': {
        const url = $('#cfgUrl').value, key = $('#cfgKey').value;
        if (!/^https:\/\/.+/.test(url.trim()) || !key.trim()) { toast('請填入正確的網址和 key'); return; }
        await sync.saveConfig(url, key); toast('已儲存'); render(); break;
      }
      case 'cfgClear': if (confirm('停用後資料仍留在這支手機上。確定停用同步？')) { await sync.signOut(); sync.clearConfig(); render(); } break;
      case 'signIn': case 'signUp': {
        const email = $('#authEmail').value.trim(), pw = $('#authPw').value;
        if (!email || pw.length < 6) { toast('請輸入 Email 和至少 6 碼密碼'); return; }
        b.disabled = true;
        const r = await sync.signIn(email, pw, b.id === 'signUp');
        toast(r === 'confirm' ? '已寄出確認信，請到信箱點連結後再登入' : '登入成功，開始同步', 4000);
        render(); break;
      }
      case 'signOut': await sync.signOut(); render(); break;
      case 'syncNow': await sync.syncNow(); render(); break;
      case 'expJson': download(`記帳備份-${todayStr()}.json`, store.exportJson(), 'application/json'); break;
      case 'expCsv': download(`記帳-${todayStr()}.csv`, store.exportCsv(), 'text/csv'); break;
      case 'impJson': $('#impFile').click(); break;
      case 'checkUpdate': if (!(await checkForUpdate(true))) toast(`已經是最新版 v${window.APP_VERSION}`); break;
    }
  } catch (err) {
    b.disabled = false;
    toast(friendlyError(err), 4000);
  }
});

view.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.dataset.budget) {
    const v = Math.max(0, Number(el.value.replace(/,/g, '')) || 0);
    store.updateSettings((s) => { if (el.dataset.budget === 'total') s.budgets.total = v; else if (v) s.budgets.byCategory[el.dataset.budget] = v; else delete s.budgets.byCategory[el.dataset.budget]; });
    render();
  } else if (el.dataset.catName || el.dataset.catIcon) {
    const [type, id] = (el.dataset.catName || el.dataset.catIcon).split(':');
    const val = el.value.trim();
    if (!val) { render(); return; }
    store.updateSettings((s) => { const c = s.categories[type].find((x) => x.id === id); if (c) c[el.dataset.catName ? 'name' : 'icon'] = val; });
  } else if (el.id === 'impFile' && el.files[0]) {
    try { const n = store.importJson(await el.files[0].text()); toast(`已匯入 ${n} 筆`); } catch (err) { toast('匯入失敗：' + err.message, 4000); }
  }
});

function friendlyError(err) {
  const m = err?.message || String(err);
  if (/Invalid login credentials/i.test(m)) return 'Email 或密碼錯誤';
  if (/Email not confirmed/i.test(m)) return '請先到信箱點確認信';
  if (/already registered/i.test(m)) return '這個 Email 已註冊過，請直接登入';
  return '發生錯誤：' + m;
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

let toastTimer;
function toast(msg, ms = 1800) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

/* ---------- 頁籤與畫面 ---------- */
const TITLES = { list: '記帳本', stats: '統計', budget: '預算', settings: '設定' };
const TAB_ORDER = ['list', 'stats', 'budget', 'settings'];
function goTab(tab, dir = 0) {
  if (tab === ui.tab) return;
  ui.tab = tab;
  document.querySelectorAll('nav.tabbar [data-tab]').forEach((x) => x.classList.toggle('on', x.dataset.tab === tab));
  render();
  window.scrollTo(0, 0);
  view.classList.remove('enter-right', 'enter-left');
  if (dir) { void view.offsetWidth; view.classList.add(dir > 0 ? 'enter-right' : 'enter-left'); }
}
document.querySelectorAll('nav.tabbar [data-tab]').forEach((b) => b.addEventListener('click', () => {
  goTab(b.dataset.tab, Math.sign(TAB_ORDER.indexOf(b.dataset.tab) - TAB_ORDER.indexOf(ui.tab)));
}));

// 左右滑動換頁：往左滑 → 下一頁，往右滑 → 上一頁（明細 ↔ 統計 ↔ 預算 ↔ 設定）
let touch = null;
document.addEventListener('touchstart', (e) => {
  if (e.touches.length !== 1 || sheet.classList.contains('open')) { touch = null; return; }
  if (e.target.closest('input, textarea, select, nav.tabbar, .sheet')) { touch = null; return; }
  const t = e.touches[0];
  touch = { x: t.clientX, y: t.clientY, time: Date.now() };
}, { passive: true });
document.addEventListener('touchend', (e) => {
  if (!touch) return;
  const t = e.changedTouches[0];
  const dx = t.clientX - touch.x, dy = t.clientY - touch.y, dt = Date.now() - touch.time;
  touch = null;
  if (dt > 700 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
  const i = TAB_ORDER.indexOf(ui.tab) + (dx < 0 ? 1 : -1);
  if (i >= 0 && i < TAB_ORDER.length) goTab(TAB_ORDER[i], dx < 0 ? 1 : -1);
}, { passive: true });
view.addEventListener('animationend', () => view.classList.remove('enter-right', 'enter-left'));

// 視窗大小或手機方向改變時重畫（圖表、版面跟著調整）
let resizeTimer, lastW = window.innerWidth;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (window.innerWidth === lastW) return;    // 手機鍵盤彈出只改高度，不必重畫
    lastW = window.innerWidth;
    const active = document.activeElement;
    if (!(active && view.contains(active) && active.tagName === 'INPUT')) render();
  }, 150);
});
$('#fab').addEventListener('click', () => openSheet());
$('#syncPill').addEventListener('click', () => {
  const s = sync.getStatus().state;
  if (s === 'error' || s === 'offline') sync.syncNow();
  else document.querySelector('nav.tabbar [data-tab="settings"]').click();
});

function render() {
  $('#title').textContent = TITLES[ui.tab];
  ({ list: renderList, stats: renderStats, budget: renderBudget, settings: renderSettings })[ui.tab]();
}

store.subscribe(({ local }) => {
  // 正在輸入預算或分類時不要整頁重畫，避免游標跳走
  const active = document.activeElement;
  const typing = active && view.contains(active) && active.tagName === 'INPUT';
  if (!typing) render();
  if (local) sync.scheduleSync();
});
sync.onStatus((s) => { $('#syncPill').textContent = s.text; });

render();
sync.init();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');

/* ---------- 版本更新 ---------- */
// 每次打開或切回 App，都去伺服器看最新版號；不一樣就清掉快取重新載入，避免舊的 CSS/JS 留著
async function checkForUpdate(manual = false) {
  try {
    const txt = await (await fetch(`version.js?t=${Date.now()}`, { cache: 'no-store' })).text();
    const latest = (txt.match(/APP_VERSION\s*=\s*['"]([^'"]+)/) || [])[1];
    if (!latest || latest === window.APP_VERSION) return false;
    if (!manual && sessionStorage.getItem('jizhang-updated-to') === latest) return false; // 避免無限重新整理
    sessionStorage.setItem('jizhang-updated-to', latest);
    toast(`更新到 v${latest}…`);
    if ('caches' in window) for (const k of await caches.keys()) await caches.delete(k);
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update();
    location.reload();
    return true;
  } catch { return false; }
}
checkForUpdate();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForUpdate(); });
