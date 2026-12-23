// Small SVG charts, drawn at the real width of their place on the screen. Colours are in css/app.css.
//   timeline  glucose over time: a day, one meal, or a screenshot to check
//   scatter   estimated glycemic load against measured rise, one dot per meal

import { valueAt, fromMg, toMg, isoLocal } from './calc.js';

const HOUR = 3600000, MAX_GAP = 40 * 60000;
const clock = t => isoLocal(t).slice(11, 16);
const step = (span, count) => { const raw = span / count, p = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 5, 10].map(f => f * p).find(s => s >= raw); };
const safe = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const text = (x, y, s, attrs = '') => `<text x="${x}" y="${y}" ${attrs}>${safe(s)}</text>`;

// Both fill the height given in app.js.
// o: { points, from, to, low, high, unit, hours, zero, marks: [{ t, label, href }], peak: { t, mg, label }, dots }
// zero: time axis counts from this moment (a meal) instead of showing the clock. dots: show printed and corrected values.
export function timeline(el, o) {
  const W = el.clientWidth, H = el.clientHeight, L = 34, R = 34, x = t => L + ((t - o.from) / (o.to - o.from)) * (W - L - R);
  // Meal labels sit on top. Labels that would touch the one before move to a second row.
  const marks = o.marks ?? [], row = marks.reduce((rows, m, i) => [...rows, i && !rows[i - 1] && x(m.t) - x(marks[i - 1].t) < 50 ? 1 : 0], []);
  const T = marks.length ? (row.includes(1) ? 48 : 32) : 16, B = H - 24;
  const mg = o.points.map(p => p.mg), lo = Math.min(o.low - 12, ...mg.map(v => v - 6)), hi = Math.max(o.high + 25, ...mg.map(v => v + 14));
  const y = v => B - ((v - lo) / (hi - lo)) * (B - T);
  const out = [];

  const s = step(fromMg(hi, o.unit) - fromMg(lo, o.unit), 4);
  for (let v = Math.ceil(fromMg(lo, o.unit) / s) * s; toMg(v, o.unit) < hi; v += s) out.push(`<line class="grid" x1="${L}" x2="${W - R}" y1="${y(toMg(v, o.unit))}" y2="${y(toMg(v, o.unit))}"/>`, text(L - 6, y(toMg(v, o.unit)) + 4, Math.round(v * 10) / 10, 'text-anchor="end"'));
  out.push(`<rect class="band" x="${L}" y="${y(o.high)}" width="${W - L - R}" height="${y(o.low) - y(o.high)}"/>`);
  for (const v of [o.high, o.low]) out.push(`<line class="limit" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>`, text(W - R + 5, y(v) + 4, fromMg(v, o.unit), 'class="strong"'));

  if (o.zero) for (let h = 0; o.zero + h * HOUR <= o.to; h++) out.push(text(x(o.zero + h * HOUR), H - 7, h ? `${h} h` : 'meal', 'text-anchor="middle"'), `<line class="grid" x1="${x(o.zero + h * HOUR)}" x2="${x(o.zero + h * HOUR)}" y1="${T}" y2="${B}"/>`);
  else for (const d = new Date(o.from); +d <= o.to; d.setHours(d.getHours() + 1, 0, 0, 0)) if (+d >= o.from && d.getHours() % (o.hours ?? 6) === 0 && d.getMinutes() === 0) out.push(text(x(+d), H - 7, clock(+d), 'text-anchor="middle"'));

  // A thin line down from the label, and a dot on the curve.
  marks.forEach((m, i) => {
    const cx = x(m.t), v = valueAt(o.points, m.t), ly = 14 + row[i] * 17, lx = Math.min(Math.max(cx, L + 6), W - R);
    out.push(`<a href="${m.href}" aria-label="Meal at ${clock(m.t)}"><rect class="hit" x="${lx - 24}" y="${ly - 14}" width="48" height="${row[i] ? 24 : 18}"/><line class="drop" x1="${cx}" x2="${cx}" y1="${ly + 5}" y2="${v === null ? B : y(v)}"/>${text(lx, ly, m.label, 'text-anchor="middle" class="strong"')}<circle class="meal" cx="${cx}" cy="${v === null ? B : y(v)}" r="5"/></a>`);
  });

  let path = '';
  o.points.forEach((p, i) => { path += `${i && p.t - o.points[i - 1].t <= MAX_GAP ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.mg).toFixed(1)}`; });
  out.push(`<path class="curve" d="${path}"/>`);
  if (o.dots) for (const p of o.points) if (p.exact) out.push(`<circle class="reading" cx="${x(p.t)}" cy="${y(p.mg)}" r="4"/>`);
  if (o.peak) out.push(`<circle class="reading" cx="${x(o.peak.t)}" cy="${y(o.peak.mg)}" r="5"/>`, text(Math.min(x(o.peak.t), W - R - 24), y(o.peak.mg) - 10, o.peak.label, 'text-anchor="middle" class="strong"'));
  if (!o.points.length) out.push(text((L + W - R) / 2, (T + B) / 2 + 4, 'No glucose data yet', 'text-anchor="middle"'));

  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="${o.points.length ? `Glucose curve, highest ${fromMg(Math.max(...mg), o.unit)}, lowest ${fromMg(Math.min(...mg), o.unit)} ${o.unit}` : 'No glucose data yet'}">${out.join('')}<g class="cursor" visibility="hidden"><line y1="${T}" y2="${B}"/><circle r="5"/><rect rx="6" width="86" height="22" y="${T - 4}"/><text text-anchor="middle" y="${T + 11}"/></g></svg>`;

  // Touch the curve to read a value.
  const svg = el.firstChild, cursor = svg.lastChild, [line, dot, box, label] = cursor.children;
  const show = e => {
    if (!o.points.length || e.target.closest('a')) return;
    const px = e.clientX - svg.getBoundingClientRect().left;
    const p = o.points.reduce((a, b) => (Math.abs(x(b.t) - px) < Math.abs(x(a.t) - px) ? b : a));
    const cx = x(p.t), lx = Math.min(Math.max(cx, L + 43), W - R - 43);
    line.setAttribute('x1', cx); line.setAttribute('x2', cx); dot.setAttribute('cx', cx); dot.setAttribute('cy', y(p.mg));
    box.setAttribute('x', lx - 43); label.setAttribute('x', lx); label.textContent = `${clock(p.t)}  ${fromMg(p.mg, o.unit)}`;
    cursor.setAttribute('visibility', 'visible');
  };
  svg.addEventListener('pointerdown', show);
  svg.addEventListener('pointermove', show);
  svg.addEventListener('pointerleave', () => cursor.setAttribute('visibility', 'hidden'));
}

// o: { dots: [{ id, load, low, high, rise, morning, title }], unit, selected, pick }
export function scatter(el, o) {
  const W = el.clientWidth, H = el.clientHeight, L = 34, R = 12, T = 12, B = H - 40;
  const rises = o.dots.map(d => fromMg(d.rise, o.unit)), mmol = o.unit === 'mmol/L';
  const maxX = Math.max(30, ...o.dots.map(d => d.load)) * 1.12, maxY = Math.max(mmol ? 2.5 : 45, ...rises) * 1.12, minY = Math.min(0, ...rises);
  const x = v => L + (v / maxX) * (W - L - R), y = v => B - ((v - minY) / (maxY - minY)) * (B - T);
  const out = [], sy = step(maxY - minY, 4), sx = step(maxX, 5);
  for (let v = Math.ceil(minY / sy) * sy; v < maxY; v += sy) out.push(`<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>`, text(L - 6, y(v) + 4, `${v > 0 ? '+' : ''}${Math.round(v * 10) / 10}`, 'text-anchor="end"'));
  for (let v = 0; v < maxX; v += sx) out.push(text(x(v), B + 16, v, 'text-anchor="middle"'));
  out.push(text((L + W - R) / 2, H - 6, 'Glycemic load, estimated', 'text-anchor="middle"'));
  const order = [...o.dots].sort((a, b) => (a.id === o.selected) - (b.id === o.selected));
  for (const d of order) {
    const cx = x(d.load), cy = y(fromMg(d.rise, o.unit)), on = d.id === o.selected;
    if (on && d.low != null) out.push(`<line class="span" x1="${x(d.low)}" x2="${Math.min(x(d.high), W - R)}" y1="${cy}" y2="${cy}"/>`);
    out.push(`<g data-dot="${d.id}" role="button" tabindex="0" aria-label="${safe(d.title)}"><circle class="hit" cx="${cx}" cy="${cy}" r="15"/><circle class="dot ${d.morning ? 'morning' : ''} ${on ? 'on' : ''}" cx="${cx}" cy="${cy}" r="${on ? 7 : 5}"/></g>`);
  }
  el.innerHTML = `<svg width="${W}" height="${H}" role="group" aria-label="Estimated glycemic load against measured rise, ${o.dots.length} meals">${out.join('')}</svg>`;
  const pick = e => { const id = e.target.closest('[data-dot]')?.dataset.dot; if (id) o.pick(id); };
  el.firstChild.addEventListener('click', pick);
  el.firstChild.addEventListener('keydown', e => { if (e.key === 'Enter') pick(e); });
}
