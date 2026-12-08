// 每日金額長條圖（單一色系、細長條、圓角朝外、點選/滑過顯示數值）
export function dailyBarChart(container, values, { label = (i) => `${i + 1} 日`, fmt = String } = {}) {
  const W = 340, H = 150, padL = 34, padR = 4, padT = 10, padB = 20;
  const n = values.length;
  const max = Math.max(...values, 0);
  const niceMax = niceCeil(max || 1);
  const innerW = W - padL - padR, innerH = H - padT - padB;
  const step = innerW / n;
  const bw = Math.max(2, Math.min(10, step - 2));     // 長條之間保留 2px 間隔
  const y = (v) => padT + innerH - (v / niceMax) * innerH;

  const ticks = [0, niceMax / 2, niceMax];
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="每日金額長條圖">`;
  for (const t of ticks) {
    svg += `<line class="grid" x1="${padL}" x2="${W - padR}" y1="${y(t)}" y2="${y(t)}"/>`;
    svg += `<text class="axis-label" x="${padL - 6}" y="${y(t) + 3}" text-anchor="end">${short(t)}</text>`;
  }
  values.forEach((v, i) => {
    const cx = padL + step * i + step / 2;
    if (v > 0) {
      const top = y(v), h = Math.max(1, padT + innerH - top), r = Math.min(4, bw / 2, h);
      // 只有遠離基線的一端是圓角
      svg += `<path class="barmark" data-i="${i}" d="M${cx - bw / 2},${padT + innerH} V${top + r} Q${cx - bw / 2},${top} ${cx - bw / 2 + r},${top} H${cx + bw / 2 - r} Q${cx + bw / 2},${top} ${cx + bw / 2},${top + r} V${padT + innerH} Z"/>`;
    }
    if (i === 0 || (i + 1) % 5 === 0) {
      svg += `<text class="axis-label" x="${cx}" y="${H - 6}" text-anchor="middle">${i + 1}</text>`;
    }
    // 點擊範圍比長條本身大
    svg += `<rect class="hit" data-i="${i}" x="${padL + step * i}" y="${padT}" width="${step}" height="${innerH}"/>`;
  });
  svg += `</svg><div class="tooltip"></div>`;
  container.innerHTML = svg;
  container.classList.add('chart-wrap');

  const tip = container.querySelector('.tooltip');
  const svgEl = container.querySelector('svg');
  const show = (i) => {
    const v = values[i];
    container.querySelectorAll('.barmark').forEach((b) => b.classList.toggle('dim', Number(b.dataset.i) !== i));
    const scale = svgEl.getBoundingClientRect().width / W;
    const cx = (padL + step * i + step / 2) * scale;
    const top = (v > 0 ? y(v) : padT + innerH) * scale - 6;
    tip.innerHTML = `${label(i)}<br><b>${fmt(v)}</b>`;
    tip.style.display = 'block';
    const half = tip.offsetWidth / 2, wrapW = container.clientWidth;
    tip.style.left = `${Math.min(Math.max(cx, half), wrapW - half)}px`;
    tip.style.top = `${top}px`;
  };
  const hide = () => {
    tip.style.display = 'none';
    container.querySelectorAll('.barmark').forEach((b) => b.classList.remove('dim'));
  };
  container.querySelectorAll('.hit').forEach((h) => {
    const i = Number(h.dataset.i);
    h.addEventListener('pointerenter', () => show(i));
    h.addEventListener('pointerdown', () => show(i));
  });
  svgEl.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
}

function niceCeil(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
function short(v) {
  if (v >= 10000) return `${+(v / 10000).toFixed(1)}萬`;
  if (v >= 1000) return `${+(v / 1000).toFixed(1)}k`;
  return String(Math.round(v));
}

// 圓餅圖（甜甜圈）：片與片之間留 2px 縫；點一片會在中間顯示該分類的金額與比例
export function donutChart(container, items, { fmt = String, title = '合計', onSelect } = {}) {
  const S = 220, R = 100, r = 62, C = S / 2;
  const total = items.reduce((s, x) => s + x.value, 0);
  let svg = `<svg viewBox="0 0 ${S} ${S}" role="img" aria-label="各分類比例圓餅圖">`;
  if (items.length === 1) {
    svg += `<circle class="slice" data-i="0" cx="${C}" cy="${C}" r="${(R + r) / 2}" style="fill:none;stroke:${items[0].color};stroke-width:${R - r}px"/>`;
  } else {
    let a0 = -Math.PI / 2;
    items.forEach((it, i) => {
      const a1 = a0 + (it.value / total) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (rad, a) => `${(C + rad * Math.cos(a)).toFixed(2)},${(C + rad * Math.sin(a)).toFixed(2)}`;
      svg += `<path class="slice" data-i="${i}" style="fill:${it.color}" d="M${p(R, a0)} A${R},${R} 0 ${large} 1 ${p(R, a1)} L${p(r, a1)} A${r},${r} 0 ${large} 0 ${p(r, a0)} Z"/>`;
      a0 = a1;
    });
  }
  svg += `<text class="donut-k" x="${C}" y="${C - 8}" text-anchor="middle"></text>
    <text class="donut-v" x="${C}" y="${C + 16}" text-anchor="middle"></text></svg>`;
  container.innerHTML = svg;
  container.classList.add('donut-wrap');

  const k = container.querySelector('.donut-k'), v = container.querySelector('.donut-v');
  let selected = -1;
  const select = (i) => {
    selected = selected === i ? -1 : i;
    container.querySelectorAll('.slice').forEach((el) => el.classList.toggle('dim', selected >= 0 && Number(el.dataset.i) !== selected));
    if (selected < 0) { k.textContent = title; v.textContent = fmt(total); }
    else { const it = items[selected]; k.textContent = `${it.label} ${Math.round((it.value / total) * 100)}%`; v.textContent = fmt(it.value); }
    onSelect?.(selected);
  };
  container.querySelectorAll('.slice').forEach((el) => el.addEventListener('click', () => select(Number(el.dataset.i))));
  select(-1);
  return { select };
}
