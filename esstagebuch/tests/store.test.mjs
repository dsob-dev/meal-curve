// What is entered must stay usable as the app changes: nothing overwritten, nothing lost, old backups readable.
// Runs in memory. The same calls go to the phone's storage in the app.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../js/store.js';

beforeEach(() => store.open('test')); // starts empty, like a new phone

test('a new estimate or correction never replaces the input or an earlier answer', async () => {
  const meal = await store.save({ type: 'meal', at: '2026-12-23T08:00:00+01:00', note: 'Müsli', photos: [] });
  const first = await store.save({ type: 'food', meal: meal.id, by: 'claude', title: 'Müsli' });
  await new Promise(r => setTimeout(r, 2));
  const second = await store.save({ type: 'food', meal: meal.id, by: 'user', title: 'Müsli mit Milch' });
  assert.equal(store.newest('food', 'meal').get(meal.id).id, second.id);
  assert.equal(store.get(first.id).title, 'Müsli');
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
  const meal = await store.save({ type: 'meal', at: '2026-12-23T08:00:00+01:00', note: 'Müsli „grob“ 🥣\nzweite Zeile', photos: [photo] });
  const backup = await store.backup();
  assert.match(backup.name, /^esstagebuch-\d{4}-\d\d-\d\d\.txt$/);
  assert.equal(backup.type, 'text/plain', 'Android does not share JSON files');

  await store.open('new phone');
  assert.equal(await store.restore(backup), 1);
  assert.deepEqual(store.get(meal.id), meal);
  assert.deepEqual(new Uint8Array((await store.photo(photo)).bytes), bytes);
  assert.equal(await store.restore(backup), 0, 'a second time changes nothing');
});

test('a wrong, foreign or damaged file is refused with a clear message', async () => {
  await assert.rejects(store.restore(new File(['time,glucose\n08:00,95'], 'x.csv')), /kein Backup vom Esstagebuch/);
  await assert.rejects(store.restore(new File(['{"app":"meal-curve","format":1}\n{"id":"a","type":"meal"}'], 'x.jsonl')), /kein Backup vom Esstagebuch/);
  await assert.rejects(store.restore(new File(['{"app":"esstagebuch","format":1}\n{"id":"a","ty'], 'x.txt')), /beschädigt/);
  assert.equal(store.all('meal').length, 0);
});

test('entries from an older format are lifted step by step', () => {
  const steps = { 1: r => ({ ...r, v: 2, tags: [] }), 2: r => ({ ...r, v: 3, place: null }) };
  assert.deepEqual(store.upgrade({ id: 'a', v: 1, note: 'kept' }, steps), { id: 'a', v: 3, note: 'kept', tags: [], place: null });
});
