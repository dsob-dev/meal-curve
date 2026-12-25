// All numbers live here: what is estimated per food, and how the sensor curve becomes an impact.
// Pure functions only, no screen, no storage. Tested in tests/calc.test.mjs.

const MIN = 60000;
const isNum = v => typeof v === 'number' && Number.isFinite(v);

// ---------- Food (estimated) ----------

// Add a line here (fibre, for example) and the Claude request, the editor and the totals pick it up.
export const MEASURES = [
  { id: 'carbs', label: 'Carbs', unit: 'g', ask: 'digestible carbohydrate, without fibre' },
  { id: 'sugar', label: 'Sugar', unit: 'g', ask: 'sugars, which are part of carbs' },
  { id: 'protein', label: 'Protein', unit: 'g', ask: 'protein' },
  { id: 'fat', label: 'Fat', unit: 'g', ask: 'total fat' },
];
export const GL = { id: 'gl', label: 'Glycemic load', unit: '' };

export function itemValue(item, id) {
  if (id !== 'gl') return isNum(item[id]) ? item[id] : null;
  if (!isNum(item.carbs)) return null;
  if (!isNum(item.gi)) return item.carbs < 5 ? 0 : null; // eggs or cheese have no GI: next to no carbs, next to no load
  return (item.carbs * item.gi) / 100;
}

// { carbs: {value, low, high}, ..., gl: {...} }. The value is always the sum of the items,
// so a corrected item shows up at once. A measure nobody estimated yet is null.
// Calories follow from carbs, protein and fat, so nobody has to estimate them and older meals have them too.
export function totals(food) {
  const out = {};
  for (const { id } of [...MEASURES, GL]) {
    const parts = (food?.items ?? []).map(i => itemValue(i, id));
    if (!parts.length || parts.includes(null)) { out[id] = null; continue; }
    const value = parts.reduce((a, b) => a + b, 0);
    const r = food.ranges?.[id];
    out[id] = r ? { value, low: Math.max(0, Math.min(r.low, value)), high: Math.max(r.high, value) } : { value };
  }
  const sources = [out.carbs, out.protein, out.fat], kcal = k => 4 * out.carbs[k] + 4 * out.protein[k] + 9 * out.fat[k];
  out.kcal = sources.includes(null) ? null : { value: kcal('value'), ...(sources.every(s => 'low' in s) && { low: kcal('low'), high: kcal('high') }) };
  return out;
}

// After a correction by hand the uncertainty moves along with the value.
export function scaleRanges(before, after) {
  const old = totals(before), now = totals(after), ranges = {};
  for (const { id } of [...MEASURES, GL]) {
    if (!before.ranges?.[id] || !old[id] || !now[id]) continue;
    const k = old[id].value ? now[id].value / old[id].value : 1;
    ranges[id] = { low: old[id].low * k, high: old[id].high * k };
  }
  return ranges;
}

// ---------- Glucose (measured) ----------

export const MMOL = 18.016;
export const toMg = (value, unit) => (unit === 'mmol/L' ? value * MMOL : value);
export const fromMg = (mg, unit) => (unit === 'mmol/L' ? Math.round((mg / MMOL) * 10) / 10 : Math.round(mg));

// Clock times off a screenshot become full timestamps: the last one is on `lastDate`,
// earlier ones are placed by walking backwards over midnight. A jump of under an hour is just two readings in the wrong order.
export function placeTimes(readings, lastDate) {
  const out = [];
  const day = new Date(`${lastDate}T00:00`);
  let later = null;
  for (const r of [...readings].reverse()) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(r.time ?? '');
    if (!m || !isNum(r.value) || +m[1] > 24 || +m[2] > 59) continue;
    const mins = Math.min(+m[1] * 60 + +m[2], 1439);
    if (later !== null && mins > later + 60) day.setDate(day.getDate() - 1);
    later = mins;
    const { time, ...rest } = r;
    out.push({ ...rest, at: isoLocal(new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, mins)) });
  }
  return out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

// The picture rarely shows a date. Then: the last reading is the latest such clock time before the screenshot was taken.
export function lastDateFor(lastTime, takenAt) {
  const [h, m] = lastTime.split(':').map(Number);
  const d = new Date(Date.parse(takenAt));
  if (h * 60 + m > d.getHours() * 60 + d.getMinutes() + 10) d.setDate(d.getDate() - 1);
  return isoLocal(d).slice(0, 10);
}

// Screenshots overlap. Printed numbers always stay; for values read off a line the newest screenshot wins.
// `sets` oldest first: [{unit, points: [{at, value, exact}]}]  ->  [{t, mg, exact}] in time order.
export function mergeReadings(sets) {
  let all = [];
  for (const { unit, points } of sets) {
    const pts = points.map(p => ({ t: Date.parse(p.at), mg: toMg(p.value, unit), exact: !!p.exact }))
      .filter(p => isNum(p.t) && isNum(p.mg)).sort((a, b) => a.t - b.t);
    if (!pts.length) continue;
    const from = pts[0].t, to = pts[pts.length - 1].t;
    all = all.filter(p => p.exact || p.t < from || p.t > to).concat(pts);
  }
  all.sort((a, b) => a.t - b.t || a.exact - b.exact);
  const nextToExact = (p, q) => q?.exact && Math.abs(q.t - p.t) <= 7 * MIN;
  return all.filter((p, i) => (p.exact ? all[i + 1]?.t !== p.t : !nextToExact(p, all[i - 1]) && !nextToExact(p, all[i + 1])));
}

const MAX_GAP = 40; // minutes: longer holes in the curve are not bridged
export const WINDOW = 180; // minutes looked at after a meal

export function between(series, from, to) {
  let lo = 0, hi = series.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (series[mid].t < from) lo = mid + 1; else hi = mid; }
  let end = lo;
  while (end < series.length && series[end].t <= to) end++;
  return series.slice(lo, end);
}

export function valueAt(series, t) {
  const near = between(series, t - MAX_GAP * MIN, t + MAX_GAP * MIN);
  const b = near.find(p => p.t >= t), a = near.filter(p => p.t <= t).pop();
  if (a && b) return a.t === b.t ? a.mg : b.t - a.t <= MAX_GAP * MIN ? a.mg + ((b.mg - a.mg) * (t - a.t)) / (b.t - a.t) : null;
  const only = a ?? b;
  return only && Math.abs(only.t - t) <= 10 * MIN ? only.mg : null;
}

// What the sensor showed after a meal at t0. `others` = times of the other meals.
// A meal 45+ minutes later ends the window; a closer one shares the same rise and is only flagged.
export function impact(series, t0, others = []) {
  const gaps = others.map(t => (t - t0) / MIN);
  const after = Math.min(Infinity, ...gaps.filter(g => g > 0)), before = Math.min(Infinity, ...gaps.filter(g => g <= 0).map(g => -g));
  const until = after >= 45 ? Math.min(WINDOW, after) : WINDOW;
  const start = valueAt(series, t0);
  const pts = between(series, t0 + 1, t0 + until * MIN);
  const covered = pts.length ? (pts[pts.length - 1].t - t0) / MIN : 0;
  if (start === null || covered < 30) return { status: 'none' };
  const peak = pts.reduce((m, p) => (p.mg > m.mg ? p : m), { t: t0, mg: start });
  const holes = [{ t: t0 }, ...pts].some((p, i, a) => i && p.t - a[i - 1].t > MAX_GAP * MIN);
  return {
    status: covered >= Math.min(120, until) - 15 && !holes ? 'full' : 'partial',
    start, peak: peak.mg, rise: peak.mg - start, peakMin: Math.round((peak.t - t0) / MIN),
    h1: until >= 60 ? valueAt(series, t0 + 60 * MIN) : null,
    h2: until >= 120 ? valueAt(series, t0 + 120 * MIN) : null,
    until: Math.round(until), covered: Math.round(covered),
    mealAfter: after < WINDOW ? Math.round(after) : null,
    mealBefore: before < 120 ? Math.round(before) : null,
  };
}

export function rangeStats(points, low, high) {
  if (!points.length) return null;
  const mg = points.map(p => p.mg);
  const top = points[mg.indexOf(Math.max(...mg))];
  return { min: Math.min(...mg), max: top.mg, maxAt: top.t, inRange: mg.filter(v => v >= low && v <= high).length / mg.length };
}

// ---------- What goes into a "so what" ----------

export const partOfDay = iso => { const h = +iso.slice(11, 13); return h < 11 ? 'morning' : h < 15 ? 'midday' : h < 18 ? 'afternoon' : 'evening'; };

const round = v => (v == null ? null : Math.round(v));

export function describeMeal(view, unit) {
  const { meal, food, sums, impact: i } = view;
  const est = Object.fromEntries([GL, ...MEASURES].map(m => [m.id === 'gl' ? 'load' : `${m.id}_${m.unit}`,
    sums[m.id] && { best: round(sums[m.id].value), low: round(sums[m.id].low), high: round(sums[m.id].high) }]));
  const g = v => (v == null ? null : fromMg(v, unit));
  return {
    when: meal.at.slice(0, 16).replace('T', ' '), part_of_day: partOfDay(meal.at),
    meal: food?.title ?? 'not analysed', note: meal.note || null,
    items: (food?.items ?? []).map(x => `${x.name}, ${x.amount}`),
    estimated: est,
    measured: i.status === 'none' ? 'no sensor data' : {
      start: g(i.start), peak: g(i.peak), rise: g(i.rise), minutes_to_peak: i.peakMin, after_1h: g(i.h1), after_2h: g(i.h2),
      data: i.status === 'full' ? 'complete' : `only partly covered (${i.covered} min)`,
      ...(i.mealAfter != null && { other_meal_minutes_later: i.mealAfter }),
      ...(i.mealBefore != null && { other_meal_minutes_before: i.mealBefore }),
    },
  };
}

const short = d => ({ when: d.when, meal: d.meal, ...(d.note && { note: d.note }), load: d.estimated.load?.best ?? null, rise: d.measured.rise ?? null, minutes_to_peak: d.measured.minutes_to_peak ?? null });

export function averages(views) {
  const out = {};
  for (const v of views) {
    if (v.impact.status === 'none' || !v.sums.gl) continue;
    const s = (out[partOfDay(v.meal.at)] ??= { meals: 0, load: 0, rise: 0 });
    s.meals++; s.load += v.sums.gl.value; s.rise += v.impact.rise;
  }
  for (const s of Object.values(out)) { s.load /= s.meals; s.rise /= s.meals; }
  return out;
}

// `about` is what the so-what is about (used to notice when it is out of date), `context` is for comparison.
// `notes` are the person's own remarks on their glucose, oldest first: [{at, note}]
export function soWhatData(scope, views, series, { unit, low, high }, notes = []) {
  const said = (from, to) => { const own_notes = notes.filter(n => n.at >= from && n.at < to).slice(-40).map(n => ({ when: n.at.slice(0, 16).replace('T', ' '), text: n.note })); return own_notes.length > 0 && { own_notes }; };
  const base = { unit, own_range: [fromMg(low, unit), fromMg(high, unit)] };
  const byPart = vs => Object.fromEntries(Object.entries(averages(vs)).map(([k, s]) => [k, { meals: s.meals, average_load: round(s.load), average_rise: fromMg(s.rise, unit) }]));
  const stats = pts => {
    const s = rangeStats(pts, low, high);
    return s && { highest: fromMg(s.max, unit), highest_at: isoLocal(s.maxAt).slice(11, 16), lowest: fromMg(s.min, unit), share_in_own_range: `${Math.round(s.inRange * 100)}%`, readings: pts.length };
  };
  const [kind, id] = scope.split(/:(.*)/);
  if (kind === 'meal') {
    const v = views.find(x => x.meal.id === id), t0 = Date.parse(v.meal.at);
    const others = views.filter(x => x !== v && x.impact.status !== 'none' && x.sums.gl);
    return {
      ...base, about: { kind: 'one meal', ...describeMeal(v, unit), curve: between(series, t0 - 30 * MIN, t0 + WINDOW * MIN).map(p => [Math.round((p.t - t0) / MIN), fromMg(p.mg, unit)]) },
      context: { note: 'curve = [minutes from the meal, glucose]', recent_other_meals: others.slice(-12).map(x => short(describeMeal(x, unit))), averages_by_part_of_day: byPart(others), ...said(isoLocal(t0 - 1440 * MIN), isoLocal(t0 + WINDOW * MIN)) },
    };
  }
  if (kind === 'day') {
    const from = Date.parse(`${id}T00:00`), day = views.filter(x => x.meal.at.startsWith(id));
    const before = views.filter(x => x.meal.at < id);
    return {
      ...base, about: {
        kind: 'one day', date: id, glucose: stats(between(series, from, from + 1440 * MIN - 1)),
        curve: between(series, from - 120 * MIN, from + 1440 * MIN - 1).map(p => [isoLocal(p.t).slice(11, 16), fromMg(p.mg, unit)]),
        meals: day.map(x => describeMeal(x, unit)), ...said(id, addDays(id, 1)),
      },
      context: { note: 'curve = [time, glucose], from 22:00 the evening before', averages_by_part_of_day_on_earlier_days: byPart(before) },
    };
  }
  const last = views.slice(-80);
  const days = [...new Set(last.map(x => x.meal.at.slice(0, 10)))];
  return {
    ...base, about: {
      kind: 'everything so far', days: days.length, meals_total: views.length, averages_by_part_of_day: byPart(last),
      meals: last.map(x => short(describeMeal(x, unit))),
      glucose_by_day: days.map(d => ({ date: d, ...stats(between(series, Date.parse(`${d}T00:00`), Date.parse(`${d}T00:00`) + 1440 * MIN - 1)) })),
      ...said('', '9'),
    },
  };
}

// Do the numbers and notes behind a so-what still hold? Small shifts from reading the same curve again do not count.
export function outdated(was, now) {
  const basis = d => (d.about.meals ?? [d.about]).map(m => ({ load: m.estimated ? m.estimated.load?.best : m.load, rise: (m.measured ? m.measured.rise : m.rise) ?? null }));
  const notes = d => JSON.stringify((d.about.own_notes ?? []).map(n => n.text));
  const a = basis(was), b = basis(now), slack = now.unit === 'mmol/L' ? 0.6 : 10;
  return was.unit !== now.unit || notes(was) !== notes(now) || a.length !== b.length || a.some((m, i) => m.load !== b[i].load || (m.rise === null) !== (b[i].rise === null) || Math.abs(m.rise - b[i].rise) > slack);
}

// ---------- Time ----------

// Local time with its offset ("2026-12-23T12:35:00+01:00"): exact, and still the clock time she saw.
export function isoLocal(when = Date.now()) {
  const d = new Date(when), p = (n, l = 2) => String(Math.floor(Math.abs(n))).padStart(l, '0'), o = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${o < 0 ? '-' : '+'}${p(o / 60)}:${p(o % 60)}`;
}
export function addDays(day, n) { const d = new Date(`${day}T12:00`); d.setDate(d.getDate() + n); return isoLocal(d).slice(0, 10); }
