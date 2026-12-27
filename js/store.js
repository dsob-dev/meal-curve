// Saving and loading, on the phone (IndexedDB). Two rules keep old data usable as the app grows:
//   1. Inputs are never changed by an analysis.
//   2. Every estimate, correction and so-what is its own record. The newest wins, older ones stay.
//
// Inputs:   photo     the picture itself
//           meal      { at, note, photos: [photoId] }
//           shot      { at, photo, note }                    one Libre screenshot, the note is optional
// Derived:  food      { meal, by, title, items, ranges, assumptions, question, model, prompt, usage, sent }
//           readings  { shot, by, unit, points: [{at, value, exact, was}], confirmed, model, prompt, usage, answer }
//                     confirmed = saved by a person, see `counts` in app.js
//           sowhat    { scope, data, answer, model, prompt, usage }
// Every record also has id, type, v (format version), created, updated, and deleted if removed.

import { isoLocal, MEASURES, GL } from './calc.js';

export const VERSION = 1;
// To change the format: raise VERSION and add a step, e.g.  1: r => ({ ...r, v: 2, tags: [] })
// Old records and old backups are lifted on load. Unknown fields are always kept.
const UPGRADES = {};
export function upgrade(record, steps = UPGRADES) {
  while (steps[record.v]) record = steps[record.v](record);
  return record;
}

// ---------- Settings (small, kept apart, not part of a backup because of the key) ----------

const DEFAULTS = { key: '', model: 'claude-opus-5-6', unit: 'mg/dL', low: 63, high: 140, auto: true, demo: false, backup: null };
const read = () => { try { return JSON.parse(localStorage.getItem('meal-curve')) ?? {}; } catch { return {}; } };
export const settings = { ...DEFAULTS, ...read() };
export function set(patch) {
  Object.assign(settings, patch);
  try { localStorage.setItem('meal-curve', JSON.stringify(settings)); } catch { /* preview without storage */ }
}

// ---------- Records and photos ----------

const records = new Map(), memoryPhotos = new Map(), urls = new Map();
let db = null, name = '';
export let saving = true; // false = this browser refuses to store anything (some previews do)
export let revision = 0;  // goes up with every change, so the screens know when to work things out again
const keep = record => { records.set(record.id, record); revision++; };

const connect = () => new Promise((ok, no) => {
  const r = indexedDB.open(name, 1);
  r.onupgradeneeded = () => { for (const s of ['records', 'photos']) r.result.createObjectStore(s, { keyPath: 'id' }); };
  r.onsuccess = () => { r.result.onclose = () => { db = null; }; ok(r.result); };
  r.onerror = () => no(r.error);
});

// iOS sometimes drops the connection while the app is in the background: reconnect once.
async function run(store, mode, fn) {
  for (let again = true; ; again = false) {
    try {
      db ??= await connect();
      return await new Promise((ok, no) => {
        const t = db.transaction(store, mode), r = fn(t.objectStore(store));
        t.oncomplete = () => ok(r?.result);
        t.onerror = t.onabort = () => no(t.error);
      });
    } catch (e) { db = null; if (!again) throw e; }
  }
}

export async function open(dbName) {
  name = dbName; db = null; records.clear(); memoryPhotos.clear(); revision++;
  try {
    for (const r of await run('records', 'readonly', s => s.getAll())) keep(upgrade(r));
    saving = true;
  } catch { saving = false; }
}

// Empties the open database. Only used to start the demo afresh.
export async function wipe() {
  if (saving) for (const s of ['records', 'photos']) await run(s, 'readwrite', o => o.clear());
  records.clear(); memoryPhotos.clear(); revision++;
}

const newId = type => `${type}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export async function save(record) {
  const now = isoLocal();
  const full = { id: newId(record.type), v: VERSION, created: now, ...record, updated: now };
  if (saving) await run('records', 'readwrite', s => s.put(full));
  keep(full);
  return full;
}
export const remove = record => save({ ...record, deleted: true }); // hidden, not erased
export const get = id => records.get(id);
export const all = type => [...records.values()].filter(r => r.type === type && !r.deleted);
// The newest record of a type for each meal, screenshot or scope: newest('food', 'meal').get(mealId)
export const newest = (type, key, match = () => true) => new Map(all(type).filter(match).sort((a, b) => (a.id < b.id ? -1 : 1)).map(r => [r[key], r]));

export async function savePhoto(blob, extra = {}) {
  const photo = { id: newId('photo'), v: VERSION, created: isoLocal(), type: blob.type, bytes: await blob.arrayBuffer(), ...extra };
  if (saving) await run('photos', 'readwrite', s => s.put(photo)); else memoryPhotos.set(photo.id, photo);
  if (saving) navigator.storage?.persist?.();
  return photo.id;
}
export const photo = id => (saving ? run('photos', 'readonly', s => s.get(id)) : memoryPhotos.get(id));
export async function photoUrl(id) {
  if (!urls.has(id)) { const p = await photo(id); if (!p) return ''; urls.set(id, URL.createObjectURL(new Blob([p.bytes], { type: p.type }))); }
  return urls.get(id);
}
export function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.byteLength; i += 8192) s += String.fromCharCode(...new Uint8Array(bytes.slice(i, i + 8192)));
  return btoa(s);
}

// ---------- Backup: one text file, one entry per line, each line plain JSON. Photos are included. ----------
// First line: what this is. Then all records, then all photos. Written and read piece by piece, so size does not matter.

export async function backup() {
  const line = o => new Blob([`${JSON.stringify(o)}\n`]);
  const parts = [line({ app: 'meal-curve', format: VERSION, exported: isoLocal(), measures: [...MEASURES, GL] }), ...[...records.values()].map(line)];
  for (const id of saving ? await run('photos', 'readonly', s => s.getAllKeys()) : memoryPhotos.keys()) {
    const { bytes, ...rest } = await photo(id);
    parts.push(line({ ...rest, base64: base64(bytes) }));
  }
  return new File(parts, `meal-curve-${isoLocal().slice(0, 10)}.jsonl`, { type: 'application/json' });
}

async function* lines(file) {
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    const all = (rest + part.value).split('\n');
    rest = all.pop();
    yield* all;
  }
  if (rest.trim()) yield rest;
}

// Adds what is missing and takes the newer version of what exists. Restoring twice changes nothing.
export async function restore(file) {
  let known = false, added = 0;
  for await (const text of lines(file)) {
    let entry = null;
    try { entry = JSON.parse(text); } catch { /* handled below */ }
    if (!known && entry?.app !== 'meal-curve') throw new Error('This is not a Meal Curve backup.');
    if (!known) { known = true; continue; }
    if (!entry) throw new Error('The backup is damaged. What could be read was restored.');
    if ('base64' in entry) {
      const { base64: b, ...p } = entry, whole = { ...p, bytes: Uint8Array.from(atob(b), c => c.charCodeAt(0)).buffer };
      if (saving) await run('photos', 'readwrite', s => s.put(whole)); else memoryPhotos.set(whole.id, whole);
      continue;
    }
    const mine = records.get(entry.id);
    if (mine && Date.parse(mine.updated) >= Date.parse(entry.updated)) continue;
    const record = upgrade(entry);
    if (saving) await run('records', 'readwrite', s => s.put(record));
    keep(record);
    added++;
  }
  return added;
}
