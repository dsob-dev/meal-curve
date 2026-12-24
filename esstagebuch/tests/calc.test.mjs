import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../js/calc.js';

const range = (low, high) => ({ low, high });

test('sums are taken over the foods, with the range Claude gave', () => {
  const food = { items: [{ carbs: 40, sugar: 2, protein: 8, fat: 2, alcohol: 0, gi: 50 }, { carbs: 0.5, sugar: 0, protein: 7, fat: 6, alcohol: 0, gi: null }], ranges: { carbs: range(30, 50), gl: range(15, 26) } };
  const s = c.totals(food);
  assert.deepEqual(s.carbs, { value: 40.5, low: 30, high: 50 });
  assert.deepEqual(s.gl, { value: 20, low: 15, high: 26 });
  assert.deepEqual(s.protein, { value: 15 });
  assert.equal(c.totals(null).carbs, null);
  assert.equal(c.totals({ items: [] }).kcal, null, 'no food, no number');
  assert.equal(c.totals({ items: [{ carbs: 30, gi: null }] }).gl, null, 'a missing glycemic index is not taken for zero');
});

test('calories follow from carbs, protein, fat and alcohol, with their range', () => {
  const items = [{ carbs: 25, protein: 8, fat: 5, alcohol: 0, sugar: 2, gi: 55 }, { carbs: 14, protein: 25, fat: 21, alcohol: 0, sugar: 11, gi: 36 }];
  const ranges = { carbs: range(33, 45), protein: range(27, 39), fat: range(20, 33), alcohol: range(0, 0) };
  assert.deepEqual(c.totals({ items, ranges }).kcal, { value: 522, low: 420, high: 633 });
  assert.deepEqual(c.totals({ items }).kcal, { value: 522 }, 'no range when nobody gave one');
  assert.equal(c.totals({ items: [{ carbs: 25, gi: 55 }] }).kcal, null, 'not without protein and fat');
  assert.equal(c.itemValue({ carbs: 10, protein: 5, fat: 1 }, 'kcal'), 69, 'entered by hand without alcohol');
  assert.equal(Math.round(c.totals({ items: [{ carbs: 1, protein: 0.2, fat: 0, alcohol: 20, sugar: 1, gi: 15 }] }).kcal.value), 145, 'a glass of wine is not 5 kcal');
});

test('a correction by hand moves the range along', () => {
  const before = { items: [{ carbs: 40, protein: 10, fat: 10, gi: 50 }], ranges: { carbs: range(30, 50), protein: range(8, 12), fat: range(8, 12), gl: range(15, 25) } };
  const after = { items: [{ carbs: 80, protein: 10, fat: 10, gi: 50 }] };
  assert.deepEqual(c.scaleRanges(before, after).carbs, { low: 60, high: 100 });
  assert.deepEqual(c.scaleRanges(before, after).protein, { low: 8, high: 12 });
  assert.equal(c.scaleRanges({ items: before.items }, after).carbs, undefined);
});

test('a day is the sum of its meals and says what is missing', () => {
  const meal = (carbs, protein, fat, alcohol) => ({ sums: c.totals({ items: [{ carbs, protein, fat, alcohol, sugar: 1, gi: 50 }] }) }), open = { sums: c.totals(null) };
  const day = c.sumUp([meal(40, 10, 10, 0), meal(20, 30, 20, 10), open]);
  assert.deepEqual([day.meals, day.open], [3, 1]);
  assert.deepEqual([day.kcal.value, day.carbs.value, day.protein.value, day.fat.value, day.alcohol.value], [290 + 450, 60, 40, 30, 10]);
  assert.equal(c.sumUp([open]).kcal, null, 'nothing estimated is not zero');
  assert.equal(c.sumUp([]).kcal, null);
  assert.equal(c.average([c.sumUp([meal(40, 10, 10, 0)]), c.sumUp([meal(20, 30, 20, 10)])]).kcal.value, 370);
});

test('days do not slip at midnight or when the clocks change', () => {
  assert.equal(c.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(c.addDays('2026-03-28', 1), '2026-03-29');
  assert.equal(c.addDays('2026-10-26', -1), '2026-10-25');
  assert.match(c.isoLocal(new Date(2026, 11, 23, 0, 5)), /^2026-12-23T00:05:00[+-]\d\d:\d\d$/);
});
