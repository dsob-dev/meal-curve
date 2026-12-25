// npm test   (or: node --test)   No installs needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../js/calc.js';

const MIN = 60000, T0 = Date.parse('2026-12-23T08:00:00');
const at = min => c.isoLocal(new Date(T0 + min * MIN));
const curve = fn => { const out = []; for (let m = -60; m <= 300; m += 15) out.push({ t: T0 + m * MIN, mg: fn(m) }); return out; };
const bump = curve(m => (m <= 0 ? 90 : 90 + 60 * Math.exp(-(((m - 60) / 40) ** 2))));

test('glycemic load is carbs x GI / 100, summed over the items', () => {
  const food = { items: [{ carbs: 50, gi: 60, sugar: 5, protein: 8, fat: 2 }, { carbs: 20, gi: 40, sugar: 18, protein: 1, fat: 0 }], ranges: { gl: { low: 28, high: 52 } } };
  const s = c.totals(food);
  assert.equal(s.gl.value, 38);
  assert.deepEqual([s.gl.low, s.gl.high], [28, 52]);
  assert.equal(s.carbs.value, 70);
});

test('a food with next to no carbs needs no GI; a food with carbs but no GI leaves the load open', () => {
  assert.equal(c.totals({ items: [{ carbs: 0, gi: null }] }).gl.value, 0);
  assert.equal(c.totals({ items: [{ carbs: 1.2, gi: null }, { carbs: 40, gi: 50 }] }).gl.value, 20);
  assert.equal(c.totals({ items: [{ carbs: 30, gi: null }] }).gl, null);
  assert.equal(c.totals(null).carbs, null);
});

test('the range always contains the value, and moves along with a correction', () => {
  const s = c.totals({ items: [{ carbs: 90, gi: 50 }], ranges: { carbs: { low: 40, high: 80 } } });
  assert.deepEqual([s.carbs.low, s.carbs.high], [40, 90]);
  const before = { items: [{ carbs: 60, gi: 50 }], ranges: { carbs: { low: 45, high: 75 }, gl: { low: 20, high: 40 } } };
  const r = c.scaleRanges(before, { items: [{ carbs: 30, gi: 50 }] });
  assert.deepEqual(r.carbs, { low: 22.5, high: 37.5 });
  assert.deepEqual(r.gl, { low: 10, high: 20 });
});

test('a measure added later is empty for old meals instead of breaking them', () => {
  c.MEASURES.push({ id: 'fibre', label: 'Fibre', unit: 'g', ask: 'fibre' });
  try { assert.equal(c.totals({ items: [{ carbs: 10, gi: 50, sugar: 1, protein: 1, fat: 1 }] }).fibre, null); } finally { c.MEASURES.pop(); }
});

test('calories follow from carbs, protein and fat, with their range', () => {
  const items = [{ carbs: 25, protein: 8, fat: 5, sugar: 2, gi: 55 }, { carbs: 14, protein: 25, fat: 21, sugar: 11, gi: 36 }];
  const range = (low, high) => ({ low, high }), ranges = { carbs: range(33, 45), protein: range(27, 39), fat: range(20, 33) };
  assert.deepEqual(c.totals({ items, ranges }).kcal, { value: 522, low: 420, high: 633 });
  assert.deepEqual(c.totals({ items }).kcal, { value: 522 }, 'no range when nobody gave one');
  assert.equal(c.totals({ items: [{ carbs: 25, gi: 55 }] }).kcal, null, 'not without protein and fat');
  assert.equal(c.totals(null).kcal, null);
});

test('units convert both ways', () => {
  assert.equal(c.fromMg(c.toMg(7.8, 'mmol/L'), 'mmol/L'), 7.8);
  assert.equal(c.fromMg(140, 'mmol/L'), 7.8);
  assert.equal(c.fromMg(140.4, 'mg/dL'), 140);
});

test('clock times walk back over midnight', () => {
  const p = c.placeTimes([{ time: '22:30', value: 90 }, { time: '23:45', value: 95 }, { time: '00:15', value: 99 }, { time: '9:05', value: 120, exact: true }], '2026-12-23');
  assert.deepEqual(p.map(x => x.at.slice(0, 16)), ['2026-12-22T22:30', '2026-12-22T23:45', '2026-12-23T00:15', '2026-12-23T09:05']);
  assert.equal(p[3].exact, true);
  assert.equal(c.placeTimes([{ time: '24:00', value: 1 }], '2026-12-23')[0].at.slice(0, 16), '2026-12-23T23:59');
  assert.deepEqual(c.placeTimes([{ time: 'soon', value: 1 }, { time: '25:10', value: 1 }, { time: '10:00', value: null }], '2026-12-23'), []);
});

test('two readings in the wrong order do not push the curve to the day before', () => {
  const p = c.placeTimes([{ time: '12:30', value: 90 }, { time: '13:00', value: 120 }, { time: '12:58', value: 125 }, { time: '13:15', value: 110 }], '2026-12-23');
  assert.deepEqual(p.map(x => x.at.slice(0, 16)), ['2026-12-23T12:30', '2026-12-23T12:58', '2026-12-23T13:00', '2026-12-23T13:15']);
});

test('a 24 hour curve that starts and ends at the same clock time spans two days', () => {
  const p = c.placeTimes([{ time: '08:30', value: 90 }, { time: '20:00', value: 120 }, { time: '04:00', value: 85 }, { time: '08:30', value: 110 }], '2026-12-23');
  assert.deepEqual(p.map(x => x.at.slice(5, 16)), ['12-22T08:30', '12-22T20:00', '12-23T04:00', '12-23T08:30']);
});

test('without a date the last reading is the latest such time before the screenshot', () => {
  assert.equal(c.lastDateFor('14:05', '2026-12-23T14:06:00'), '2026-12-23');
  assert.equal(c.lastDateFor('22:50', '2026-12-23T07:30:00'), '2026-12-22');
});

test('impact: start, peak, rise, time to peak, 1 h and 2 h values', () => {
  const i = c.impact(bump, T0);
  assert.equal(i.status, 'full');
  assert.equal(i.start, 90);
  assert.equal(i.peak, 150);
  assert.equal(i.rise, 60);
  assert.equal(i.peakMin, 60);
  assert.equal(i.h1, 150);
  assert.ok(i.h2 > 90 && i.h2 < 100);
});

test('impact is honest about missing data', () => {
  assert.equal(c.impact([], T0).status, 'none');
  assert.equal(c.impact(bump.filter(p => p.t <= T0 + 15 * MIN), T0).status, 'none');
  assert.equal(c.impact(bump.filter(p => p.t <= T0 + 60 * MIN), T0).status, 'partial');
  assert.equal(c.impact(bump.filter(p => p.t <= T0 + 15 * MIN || p.t >= T0 + 90 * MIN), T0).status, 'partial', 'hole in the curve');
  assert.equal(c.impact(bump.filter(p => p.t > T0 + 60 * MIN), T0).status, 'none', 'no starting value');
});

test('a later meal ends the window, a very close one is flagged', () => {
  const later = c.impact(bump, T0, [T0 + 90 * MIN]);
  assert.deepEqual([later.until, later.mealAfter, later.h2], [90, 90, null]);
  assert.equal(later.status, 'full');
  const close = c.impact(bump, T0, [T0 + 20 * MIN]);
  assert.deepEqual([close.until, close.mealAfter], [180, 20]);
  assert.equal(c.impact(bump, T0, [T0 - 60 * MIN]).mealBefore, 60);
});

test('overlapping screenshots: newest line wins, printed numbers stay, no duplicates', () => {
  const older = { unit: 'mg/dL', points: [{ at: at(0), value: 100 }, { at: at(15), value: 110 }, { at: at(30), value: 118, exact: true }] };
  const newer = { unit: 'mmol/L', points: [{ at: at(15), value: 6 }, { at: at(32), value: 6.4 }, { at: at(45), value: 7 }] };
  const s = c.mergeReadings([older, newer]);
  assert.deepEqual(s.map(p => (p.t - T0) / MIN), [0, 15, 30, 45]);
  assert.equal(Math.round(s[1].mg), 108);
  assert.equal(s[2].mg, 118);
  assert.equal(c.mergeReadings([older, older]).length, 3);
});

test('so-what data carries estimates with ranges, measured values in the chosen unit, and own averages', () => {
  const view = (id, min, gl) => ({ meal: { id, at: at(min), note: '' }, food: { title: id, items: [{ name: 'x', amount: '1 g', carbs: gl, gi: 100 }] }, sums: c.totals({ items: [{ carbs: gl, gi: 100, sugar: 0, protein: 0, fat: 0 }], ranges: { gl: { low: gl - 5, high: gl + 5 } } }), impact: c.impact(bump, T0 + min * MIN) });
  const views = [view('a', 0, 30), view('b', 15, 20)];
  const opts = { unit: 'mmol/L', low: 63, high: 140 };
  const meal = c.soWhatData('meal:a', views, bump, opts);
  assert.deepEqual(meal.about.estimated.load, { best: 30, low: 25, high: 35 });
  assert.equal(meal.about.measured.peak, 8.3);
  assert.equal(meal.context.recent_other_meals.length, 1);
  assert.equal(c.soWhatData('day:2026-12-23', views, bump, opts).about.meals.length, 2);
  assert.equal(c.soWhatData('all', views, bump, opts).about.averages_by_part_of_day.morning.meals, 2);
});

test('a so-what is out of date when its load, rise or meals changed, not when the curve moved a little', () => {
  const food = gl => ({ items: [{ carbs: gl, gi: 100, sugar: 0, protein: 0, fat: 0 }] });
  const views = (gl, series) => [{ meal: { id: 'a', at: at(0), note: '' }, food: null, sums: c.totals(food(gl)), impact: c.impact(series, T0) }];
  const data = (gl, series, unit = 'mg/dL') => c.soWhatData('meal:a', views(gl, series), series, { unit, low: 63, high: 140 });
  const higher = by => bump.map(p => ({ ...p, mg: p.t > T0 ? p.mg + by : p.mg }));
  assert.equal(c.outdated(data(30, bump), data(30, bump)), false);
  assert.equal(c.outdated(data(30, bump), data(30, higher(4))), false);
  assert.equal(c.outdated(data(30, bump), data(30, higher(20))), true);
  assert.equal(c.outdated(data(30, bump), data(18, bump)), true);
  assert.equal(c.outdated(data(30, []), data(30, bump)), true);
  assert.equal(c.outdated(data(30, bump), data(30, bump, 'mmol/L')), true);
  const day = vs => c.soWhatData('day:2026-12-23', vs, bump, { unit: 'mg/dL', low: 63, high: 140 });
  assert.equal(c.outdated(day(views(30, bump)), day([...views(30, bump), ...views(10, bump)])), true);
});

test('own notes and the night before go into a so-what', () => {
  const opts = { unit: 'mg/dL', low: 63, high: 140 }, night = [21.5, 22, 23.5, 25, 31].map(h => ({ t: Date.parse('2026-12-22T00:00') + h * 60 * MIN, mg: 90 }));
  const notes = [{ at: '2026-12-22T21:00:00+01:00', note: 'Stress' }, { at: '2026-12-23T07:45:00+01:00', note: 'Slept badly' }, { at: '2026-12-24T07:45:00+01:00', note: 'Fine' }], said = d => d.own_notes?.map(n => n.text);
  const day = c.soWhatData('day:2026-12-23', [], night, opts, notes);
  assert.deepEqual(day.about.curve.map(p => p[0]), ['22:00', '23:30', '01:00', '07:00']);
  assert.equal(day.about.glucose.readings, 2); // the evening before is only in the curve
  assert.deepEqual(said(day.about), ['Slept badly']);
  assert.equal(day.about.own_notes[0].when, '2026-12-23 07:45');
  const view = { meal: { id: 'a', at: at(0), note: '' }, food: null, sums: c.totals(null), impact: c.impact([], T0) };
  assert.deepEqual(said(c.soWhatData('meal:a', [view], [], opts, notes).context), ['Stress', 'Slept badly']);
  assert.deepEqual(said(c.soWhatData('all', [view], [], opts, notes).about), ['Stress', 'Slept badly', 'Fine']);
  assert.equal('own_notes' in c.soWhatData('day:2026-12-25', [], night, opts, notes).about, false);
  assert.equal(c.outdated(day, day), false);
  assert.equal(c.outdated(day, c.soWhatData('day:2026-12-23', [], night, opts, notes.slice(1).concat({ at: '2026-12-23T20:00:00+01:00', note: 'Long walk' }))), true);
  assert.equal(c.outdated({ ...day, about: { ...day.about, own_notes: undefined } }, c.soWhatData('day:2026-12-23', [], night, opts)), false); // older so-whats know no notes
});

test('days', () => {
  assert.equal(c.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(c.addDays('2026-03-29', -1), '2026-03-28');
  assert.match(c.isoLocal(new Date(T0)), /^2026-12-23T08:00:00[+-]\d\d:\d\d$/);
});
