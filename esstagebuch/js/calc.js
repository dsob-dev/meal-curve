// All numbers live here: what is estimated per food, and the sums for a meal, a day and the days so far.
// Pure functions only, no screen, no storage. Tested in tests/calc.test.mjs.

const isNum = v => typeof v === 'number' && Number.isFinite(v);

// ---------- One meal ----------

// Add a line here (fibre, for example) and the Claude request, the editor and the totals pick it up.
export const MEASURES = [
  { id: 'carbs', label: 'Kohlenhydrate', short: 'KH', unit: 'g', ask: 'digestible carbohydrate, without fibre' },
  { id: 'sugar', label: 'Zucker', short: 'Zucker', unit: 'g', ask: 'sugars, which are part of carbs' },
  { id: 'protein', label: 'Eiweiß', short: 'Eiweiß', unit: 'g', ask: 'protein' },
  { id: 'fat', label: 'Fett', short: 'Fett', unit: 'g', ask: 'total fat' },
  { id: 'alcohol', label: 'Alkohol', short: 'Alkohol', unit: 'g', ask: 'pure alcohol (ml x vol % x 0.8 / 100), not part of carbs, 0 if there is none' },
];
export const GL = { id: 'gl', label: 'Glykämische Last', unit: '' };

// Calories follow from these, so nobody has to estimate them and a correction by hand counts at once.
const KCAL_PER_GRAM = { carbs: 4, protein: 4, fat: 9, alcohol: 7 };
// Carbs, protein and fat have to be known. No value for alcohol means that there is none.
const energy = of => Object.entries(KCAL_PER_GRAM).reduce((sum, [id, per]) => {
  const grams = of(id) ?? (id === 'alcohol' ? 0 : null);
  return sum === null || grams === null ? null : sum + per * grams;
}, 0);

export function itemValue(item, id) {
  if (id === 'kcal') return energy(k => itemValue(item, k));
  if (id !== 'gl') return isNum(item[id]) ? item[id] : null;
  if (!isNum(item.carbs)) return null;
  if (!isNum(item.gi)) return item.carbs < 5 ? 0 : null; // eggs or cheese have no GI: next to no carbs, next to no load
  return (item.carbs * item.gi) / 100;
}

// { kcal: {value, low, high}, carbs: {...}, ..., gl: {...} }. The value is always the sum of the items,
// so a corrected item shows up at once. A measure nobody estimated yet is null.
export function totals(food) {
  const out = {};
  for (const { id } of [...MEASURES, GL]) {
    const parts = (food?.items ?? []).map(i => itemValue(i, id));
    if (!parts.length || parts.includes(null)) { out[id] = null; continue; }
    const value = parts.reduce((a, b) => a + b, 0);
    const r = food.ranges?.[id];
    out[id] = r ? { value, low: Math.max(0, Math.min(r.low, value)), high: Math.max(r.high, value) } : { value };
  }
  const kcal = end => energy(id => out[id]?.[end] ?? (id === 'alcohol' ? out.alcohol?.value : null));
  const value = kcal('value'), low = kcal('low');
  out.kcal = value === null ? null : low === null ? { value } : { value, low, high: kcal('high') };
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

// ---------- Days ----------

const SUMMED = () => ['kcal', ...MEASURES.map(m => m.id)];

// A day is the sum of its meals. `open` counts the meals without an estimate, so the screen can say what is missing.
export function sumUp(views) {
  const known = views.filter(v => v.sums.kcal), out = { meals: views.length, open: views.length - known.length };
  for (const id of SUMMED()) out[id] = known.length ? { value: known.reduce((sum, v) => sum + (v.sums[id]?.value ?? 0), 0) } : null;
  return out;
}
export const average = days => Object.fromEntries(SUMMED().map(id => [id, { value: days.reduce((sum, d) => sum + d[id].value, 0) / days.length }]));

// ---------- Time ----------

// Local time with its offset ("2026-12-23T12:35:00+01:00"): exact, and still the clock time of the meal.
export function isoLocal(when = Date.now()) {
  const d = new Date(when), p = (n, l = 2) => String(Math.floor(Math.abs(n))).padStart(l, '0'), o = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${o < 0 ? '-' : '+'}${p(o / 60)}:${p(o % 60)}`;
}
export function addDays(day, n) { const d = new Date(`${day}T12:00`); d.setDate(d.getDate() + n); return isoLocal(d).slice(0, 10); }
