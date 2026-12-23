// What is entered must stay usable as the app changes: nothing overwritten, nothing lost, old backups readable.
// Runs in memory. The same calls go to the phone's storage in the app.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../js/store.js';

beforeEach(() => store.open('test')); // starts empty, like a new phone
const lines = async file => (await file.text()).trim().split('\n').map(l => JSON.parse(l));
const file = entries => new File([entries.map(e => JSON.stringify(e)).join('\n')], 'backup.jsonl');

test('a new estimate or correction never replaces the input or an earlier answer', async () => {
  const meal = await store.save({ type: 'meal', at: '2026-12-23T08:00:00+01:00', note: 'porridge', photos: [] });
  const first = await store.save({ type: 'food', meal: meal.id, by: 'claude', title: 'Porridge' });
  await new Promise(r => setTimeout(r, 2));
  const second = await store.save({ type: 'food', meal: meal.id, by: 'user', title: 'Porridge with milk' });
  assert.equal(store.newest('food', 'meal').get(meal.id).id, second.id);
  assert.equal(store.get(first.id).title, 'Porridge');
  assert.deepEqual(store.get(meal.id), meal);
});

test('deleting hides an entry, the data stays', async () => {
  const meal = await store.save({ type: 'meal', at: '2026-12-23T08:00:00+01:00', note: 'x', photos: [] });
  await store.remove(meal);
  assert.equal(store.all('meal').length, 0);
  assert.equal(store.get(meal.id).note, 'x');
});

test('backup and restore bring back every entry and every picture, byte for byte', async () => {
  const bytes = Uint8Array.from({ length: 30000 }, (_, i) => (i * 7) % 256);
  const photo = await store.savePhoto(new Blob([bytes], { type: 'image/jpeg' }));
  const meal = await store.save({ type: 'meal', at: '2026-12-23T08:00:00+01:00', note: 'Müsli "grob" 🥣\nzweite Zeile', photos: [photo] });
  const backup = await store.backup();

  await store.open('new phone');
  assert.equal(store.all('meal').length, 0);
  assert.equal(await store.restore(backup), 1);
  assert.deepEqual(store.get(meal.id), meal);
  const back = await store.photo(photo);
  assert.equal(back.type, 'image/jpeg');
  assert.deepEqual(new Uint8Array(back.bytes), bytes);
  assert.equal(await store.restore(backup), 0, 'a second time changes nothing');
});

test('the first line of a backup says what it is, every other line is one entry', async () => {
  await store.save({ type: 'meal', at: '2026-12-23T08:00:00+01:00', note: '', photos: [] });
  const [head, ...rest] = await lines(await store.backup());
  assert.equal(head.app, 'meal-curve');
  assert.equal(head.format, store.VERSION);
  assert.deepEqual(head.measures.map(m => m.id), ['carbs', 'sugar', 'protein', 'fat', 'gl']);
  assert.equal(rest.length, 1);
});

test('restoring keeps whatever is newer, and fields this version does not know', async () => {
  const meal = await store.save({ type: 'meal', at: '2026-12-23T08:00:00+01:00', note: 'mine', photos: [] });
  const head = { app: 'meal-curve', format: 1 };
  await store.restore(file([head, { ...meal, note: 'older', updated: '2020-01-01T00:00:00+01:00' }]));
  assert.equal(store.get(meal.id).note, 'mine');
  await store.restore(file([head, { ...meal, note: 'newer', mood: 'good', updated: '2099-01-01T00:00:00+01:00' }]));
  assert.equal(store.get(meal.id).note, 'newer');
  assert.equal(store.get(meal.id).mood, 'good');
});

test('entries from an older format are lifted step by step', () => {
  const steps = { 1: r => ({ ...r, v: 2, tags: [] }), 2: r => ({ ...r, v: 3, place: null }) };
  assert.deepEqual(store.upgrade({ id: 'a', v: 1, note: 'kept' }, steps), { id: 'a', v: 3, note: 'kept', tags: [], place: null });
  assert.deepEqual(store.upgrade({ id: 'b', v: 3 }, steps), { id: 'b', v: 3 });
});

test('a wrong or damaged file is refused with a clear message', async () => {
  await assert.rejects(store.restore(new File(['time,glucose\n08:00,95'], 'x.csv')), /not a Meal Curve backup/);
  await assert.rejects(store.restore(new File(['{"app":"meal-curve","format":1}\n{"id":"a","ty'], 'x.jsonl')), /damaged/);
});
