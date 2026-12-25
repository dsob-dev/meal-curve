// Screens, and what happens when something is tapped.
// Numbers are worked out in calc.js, saved in store.js and asked for in claude.js.
// Branched off from Meal Curve, one folder up: the same idea without glucose, in German, for an Android phone.

import * as calc from './calc.js';
import * as store from './store.js';
import * as claude from './claude.js';

const { MEASURES, isoLocal, addDays } = calc, { settings } = store;
const app = document.getElementById('app');
const MIN = 60000, DAY = 1440 * MIN;

let draft = null;           // what is being entered or corrected, until it is saved
let zoomed = false;         // photo shown in full
let prepared = null;        // a backup that is ready to be shared
const jobs = new Map();     // what Claude is working on, or why it failed
const ready = () => !!settings.key;

// ---------- HTML: text from people or Claude is always escaped ----------

class Safe { constructor(s) { this.s = s; } }
const put = v => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(put).join('') : v == null || v === false ? '' : String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`));
const html = (parts, ...values) => new Safe(parts.reduce((out, p, i) => out + put(values[i - 1]) + p));

// ---------- Everything the screens need, worked out from what is saved ----------

let known = {};
function data() {
  if (known.revision === store.revision) return known;
  const foods = store.newest('food', 'meal'), meals = store.all('meal').sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const views = meals.map(meal => { const food = foods.get(meal.id) ?? null; return { meal, food, sums: calc.totals(food) }; });
  return (known = { revision: store.revision, views });
}
const viewOf = id => data().views.find(v => v.meal.id === id);

// ---------- Small pieces ----------

const today = () => isoLocal().slice(0, 10);
const clock = at => at.slice(11, 16);
const sayDay = d => (d === today() ? 'Heute' : d === addDays(today(), -1) ? 'Gestern' : new Date(`${d}T12:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' }));
const say = v => v.toLocaleString('de-DE');
const amount = v => say(v < 3 ? Math.round(v * 10) / 10 : Math.round(v));
const kcal = v => say(v < 10 ? Math.round(v) : Math.round(v / 10) * 10);
const about = (s, round = amount) => (s ? html`<b>≈ ${round(s.value)}</b>${s.low != null && html` <small>${round(s.low)}–${round(s.high)}</small>`}` : html`<b>–</b>`);
const meals = n => (n === 1 ? '1 Mahlzeit' : `${n} Mahlzeiten`);
const title = v => v.food?.title || (v.meal.photos.length ? 'Neue Mahlzeit' : v.meal.note || 'Mahlzeit');
const field = at => at.slice(0, 16); // for <input type="datetime-local">
const button = (does, label, extra = '') => html`<button type="button" data-do="${does}" class="${extra}">${label}</button>`;
const leave = (id, label, extra, says = label) => html`<button type="button" data-do="leave" data-id="${id}" class="${extra}" aria-label="${says}">${label}</button>`;
const ESTIMATED = html`<span class="tag">Geschätzt</span>`;
const status = (key, busy, retry) => {
  const j = jobs.get(key);
  return !j ? '' : j.running ? html`<p class="busy" role="status">${busy}</p>` : html`<p class="problem" role="alert">${j.error} ${retry}</p>`;
};

// Used for a meal, a day and the average. Alcohol is only shown where there is some, its calories always count.
const figure = (label, s, round, size = '') => html`<div class="figure ${size}">${about(s, round)}<span>${label}</span></div>`;
const figures = sums => html`<div class="figures">${figure('Kalorien, kcal', sums.kcal, kcal, 'wide')}
  ${MEASURES.filter(m => m.id !== 'alcohol' || sums.alcohol?.value >= 0.5).map(m => figure(`${m.label}, ${m.unit}`, sums[m.id]))}
  ${'gl' in sums && figure('Glykämische Last', sums.gl)}</div>`;
const total = s => html`<span class="kcal">${s && html`<b>≈ ${kcal(s.value)}</b><small>kcal</small>`}</span>`;

// A button that opens the camera at once, and one for older pictures: the photo picker of newer Android phones offers no camera.
const camera = html`<input type="file" accept="image/*" capture="environment" data-change="mealPhotos">`;
const gallery = html`<input type="file" accept="image/*" multiple data-change="mealPhotos">`;

// ---------- Screens ----------

const mealRow = v => html`<a class="row" href="#meal/${v.meal.id}">
  ${v.meal.photos[0] ? html`<img data-photo="${v.meal.photos[0]}" alt="">` : html`<span class="nophoto"></span>`}
  <span class="what"><b>${title(v)}</b><small>${clock(v.meal.at)}${v.sums.gl ? ` · glyk. Last ≈ ${amount(v.sums.gl.value)}` : jobs.get(`food:${v.meal.id}`)?.running ? ' · wird geschätzt…' : ' · nicht geschätzt'}</small></span>
  ${total(v.sums.kcal)}</a>`;

function day(id) {
  const date = lastDay = id || today(), views = data().views.filter(v => v.meal.at.startsWith(date)), sum = calc.sumUp(views);
  return html`<header><a href="#day/${addDays(date, -1)}" class="nav" aria-label="Tag davor">‹</a><h1>${sayDay(date)}</h1>${date < today() ? html`<a href="#day/${addDays(date, 1)}" class="nav" aria-label="Tag danach">›</a>` : html`<span class="nav"></span>`}</header>
    ${!ready() && html`<section class="card"><h2>Willkommen</h2><p>Trag einmal den Claude-Schlüssel ein. Danach nur noch Essen fotografieren.</p><p class="buttons"><a class="button main" href="#settings">Schlüssel eintragen</a></p></section>`}
    <div class="add"><label class="big main">${camera}<span>Foto machen</span><small>Essen oder Etikett</small></label><label class="big">${gallery}<span>Galerie</span><small>Foto auswählen</small></label></div>
    <p class="center">${button('typeMeal', 'Mahlzeit ohne Foto', 'link')}</p>
    <section class="card">${sum.kcal ? html`<h2>Tagessumme ${ESTIMATED}</h2>${figures(sum)}` : html`<p class="quiet">${views.length ? 'Noch nichts geschätzt.' : 'Noch nichts eingetragen.'}</p>`}
      ${sum.kcal && sum.open > 0 && html`<p class="quiet">${meals(sum.open)} ohne Schätzung, hier nicht mitgezählt.</p>`}</section>
    ${views.length > 0 && html`<section class="card list"><h2>Mahlzeiten</h2>${[...views].reverse().map(mealRow)}</section>`}`;
}

function entry() {
  if (!draft?.photos) return day();
  return html`<header>${button('cancel', '‹', 'nav')}<h1>Neue Mahlzeit</h1><span class="nav"></span></header>
    <section class="card"><div class="photos">${draft.photos.map(p => html`<img src="${p.url}" alt="">`)}<div class="more"><label>${camera}+ Foto</label><label>${gallery}+ Galerie</label></div></div>
      <label class="line">Gegessen um <input type="datetime-local" value="${field(draft.at)}" data-draft="at"></label>
      <label class="stack">Was sieht man auf dem Foto nicht?<textarea rows="3" data-draft="note" placeholder="Menge, Marke, nur die Hälfte gegessen…">${draft.note}</textarea></label>
      <p class="quiet">Tippen, oder auf der Tastatur das Mikrofon antippen und sprechen.</p></section>
    <div class="sticky">${button('saveMeal', 'Speichern', 'main')}</div>`;
}

function meal(id) {
  const v = viewOf(id);
  if (!v) return day();
  const { meal: m, food, sums } = v, key = `food:${id}`, editing = draft?.food === id, running = jobs.get(key)?.running;
  const again = label => html`<button type="button" data-do="estimate" data-id="${id}">${label}</button>`;
  const cell = (item, what, round) => { const n = calc.itemValue(item, what); return html`<td>${n == null ? '–' : round(n)}</td>`; };
  return html`<header>${leave(id, '‹', 'nav', 'Zurück')}<h1>${title(v)}</h1><span class="nav"></span></header>
    ${m.photos.length > 0 && html`<div class="photos large ${zoomed && 'full'}" data-do="zoom">${m.photos.map(p => html`<img data-photo="${p}" alt="Foto der Mahlzeit">`)}</div>`}
    <section class="card"><h2>Die Mahlzeit ${food && ESTIMATED}</h2>
      ${status(key, 'Claude schätzt die Mahlzeit…', again('Noch einmal'))}
      ${editing ? foodEditor() : food ? html`${figures(sums)}
        <p class="quiet">Beste Schätzung und wahrscheinlicher Bereich${food.by === 'user' ? ', von dir korrigiert' : ', aus Foto und Notiz'}. Glykämische Last: bis 10 niedrig, ab 20 hoch.</p>
        ${food.items.length > 0 && html`<table><thead><tr><th>Lebensmittel</th><th>kcal</th><th>KH</th><th>Eiweiß</th><th>Fett</th></tr></thead><tbody>${food.items.map(x => html`<tr><td>${x.name}<small>${x.amount}</small></td>${cell(x, 'kcal', kcal)}${cell(x, 'carbs', amount)}${cell(x, 'protein', amount)}${cell(x, 'fat', amount)}</tr>`)}</tbody></table>`}
        ${food.assumptions?.length > 0 && html`<p class="quiet">Angenommen: ${food.assumptions.map(a => a.replace(/\.$/, '')).join('. ')}.</p>`}
        ${food.question && food.by !== 'user' && !running && html`<label class="stack question">${food.question}<span class="answer"><input type="text" id="answer" placeholder="Deine Antwort"><button type="button" data-do="answer" data-id="${id}">Neu schätzen</button></span></label>`}
        <p class="buttons"><button type="button" data-do="editFood" data-id="${id}">Korrigieren</button>${food.sent && food.sent.note !== m.note && again('Mit der neuen Notiz neu schätzen')}</p>`
      : !jobs.has(key) && html`<p class="buttons">${ready() && again('Schätzen')}</p>`}
      ${!food && !editing && !running && html`<p class="buttons"><button type="button" data-do="editFood" data-id="${id}">Selbst eintragen</button></p>`}</section>
    <section class="card"><h2>Deine Angaben</h2>
      <label class="line">Gegessen um <input type="datetime-local" value="${field(m.at)}" data-change="mealTime" data-id="${id}"></label>
      <label class="stack">Notiz<textarea rows="${Math.min(9, 1 + m.note.split('\n').length + Math.floor(m.note.length / 38))}" data-change="mealNote" data-id="${id}" placeholder="Tippen oder sprechen">${m.note}</textarea></label></section>
    <p class="center"><button type="button" class="link delete" data-do="deleteMeal" data-id="${id}">Mahlzeit löschen</button></p>
    ${!editing && html`<div class="sticky saved"><b>${store.saving ? '✓ Gespeichert' : 'Nicht gespeichert'}</b>${leave(id, 'Fertig', 'main')}</div>`}`;
}

function foodEditor() {
  const number = (x, n, id, label) => html`<label>${label}<input type="text" inputmode="decimal" value="${String(x[id] ?? '').replace('.', ',')}" data-item="${n}" data-name="${id}"></label>`;
  return html`<p class="quiet">Werte für die gegessene Menge, in Gramm.</p>${draft.items.map((x, n) => html`<fieldset>
      <div class="pair"><input type="text" value="${x.name}" placeholder="Lebensmittel" aria-label="Lebensmittel" data-item="${n}" data-name="name"><input type="text" value="${x.amount}" placeholder="Menge" aria-label="Menge" data-item="${n}" data-name="amount"></div>
      <div class="numbers">${MEASURES.map(m => number(x, n, m.id, m.short))}${number(x, n, 'gi', 'Glyk. Index')}</div>
      <button type="button" class="link" data-do="dropItem" data-n="${n}">Entfernen</button></fieldset>`)}
    <p class="buttons">${button('addItem', 'Lebensmittel dazu')}${button('cancelEdit', 'Abbrechen')}${button('saveFood', 'Speichern', 'main')}</p>`;
}

function overview() {
  const days = new Map();
  for (const v of data().views) { const d = v.meal.at.slice(0, 10); days.set(d, [...(days.get(d) ?? []), v]); }
  const rows = [...days].sort((a, b) => b[0].localeCompare(a[0])).map(([date, views]) => ({ date, sum: calc.sumUp(views) }));
  const whole = rows.filter(r => r.date < today() && !r.sum.open), g = (s, id) => amount(s[id].value);
  return html`<header><h1>Übersicht</h1></header>
    ${whole.length > 1 && html`<section class="card"><h2>Im Schnitt pro Tag ${ESTIMATED}</h2>${figures(calc.average(whole.map(r => r.sum)))}<p class="quiet">Aus ${whole.length} Tagen mit Einträgen, ohne heute.</p></section>`}
    <section class="card list"><h2>Tage</h2>${rows.length ? rows.map(({ date, sum }) => html`<a class="row" href="#day/${date}"><span class="what"><b>${sayDay(date)}</b><small>${meals(sum.meals)}${sum.kcal && ` · KH\u00a0${g(sum, 'carbs')} · Eiweiß\u00a0${g(sum, 'protein')} · Fett\u00a0${g(sum, 'fat')}\u00a0g`}${sum.open > 0 && ` · ${sum.open} ohne Schätzung`}</small></span>${total(sum.kcal)}</a>`) : html`<p class="quiet">Hier steht später jeder Tag mit seiner Summe.</p>`}</section>`;
}

function setup() {
  const asked = store.all('food').filter(r => r.usage), spent = asked.reduce((sum, r) => sum + claude.cost(r.model, r.usage), 0);
  return html`<header><h1>Einstellungen</h1></header>
    <section class="card"><h2>Claude</h2>
      <label class="stack">Schlüssel (API key)<input type="password" autocomplete="off" value="${settings.key}" placeholder="sk-ant-…" data-change="key"></label>
      ${status('key', 'Claude wird ausprobiert…', button('tryKey', 'Noch einmal')) || html`<p class="quiet">${settings.key ? 'Auf diesem Handy gespeichert.' : 'Von platform.claude.com. Einmal einfügen, er bleibt auf diesem Handy.'}</p>`}
      <label class="line">Modell <select data-change="model">${claude.MODELS.map(m => html`<option value="${m.id}" ${m.id === settings.model && new Safe('selected')}>${m.label}</option>`)}</select></label>
      ${asked.length > 0 && html`<p class="quiet">Bisher ${asked.length === 1 ? '1 Schätzung' : `${asked.length} Schätzungen`}, etwa ${spent.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $.</p>`}</section>
    <section class="card"><h2>Deine Daten</h2><p>Alles liegt nur auf diesem Handy. Wer die App oder in Chrome die Websitedaten löscht, kann das Tagebuch verlieren. Speicher deshalb ab und zu ein Backup.</p>
      <p class="buttons">${button('backup', 'Backup speichern')}<label class="button"><input type="file" data-change="restore">Wiederherstellen</label></p>
      <p class="quiet">${settings.backup ? `Letztes Backup: ${sayDay(settings.backup)}.` : 'Noch kein Backup.'} Zum Schätzen gehen Foto und Notiz an Claude.</p></section>
    <p class="quiet center">Alles Schätzwerte, keine medizinische Beratung.</p>`;
}

// ---------- Showing a screen ----------

const screens = { day, new: entry, meal, overview, settings: setup };
let shown = '';

function render() {
  const [name, id] = location.hash.slice(1).split('/'), screen = screens[name] ? name : 'day', tab = screen === 'overview' || screen === 'settings' ? screen : 'day';
  if (shown !== location.hash) zoomed = false;
  if (draft && !{ new: draft.photos, meal: draft.food === id }[screen]) draft = null; // it belongs to one screen
  const content = screens[screen](id), link = (to, label) => html`<a href="#${to}" ${tab === to && new Safe('aria-current="page"')}>${label}</a>`;
  const pictures = new Map([...app.querySelectorAll('img[data-photo]')].map(img => [img.dataset.photo, img]));
  app.innerHTML = put(html`${!store.saving && html`<p class="problem">Dieser Browser speichert nichts. Einträge sind weg, sobald die Seite zu ist.</p>`}
    <main>${content}</main><nav>${link('day', 'Tag')}${link('overview', 'Übersicht')}${link('settings', 'Einstellungen')}</nav>`);
  for (const img of app.querySelectorAll('img[data-photo]')) { // pictures already on the screen are reused, so they do not flicker
    const id = img.dataset.photo, had = pictures.get(id);
    if (had) { had.alt = img.alt; img.replaceWith(had); pictures.delete(id); } else store.photoUrl(id).then(url => { img.src = url; });
  }
  if (shown !== location.hash) { scrollTo(0, 0); shown = location.hash; }
}

// After a tap: show the new state at once.
function update() { waiting = false; render(); }

// Something changed in the background: show it, but not while something is being typed or a photo is being taken.
let waiting = false, choosing = false;
const typing = () => choosing || !!document.activeElement?.matches('#app :is(input:not([type=file]), textarea, select)');
function refresh() { if (typing()) waiting = true; else update(); }
addEventListener('focusout', () => setTimeout(() => { if (waiting && !typing()) update(); }, 400));
// Closing the keyboard on Android leaves the field selected, although nothing is typed any more. The view then grows by more than a line.
let height = visualViewport.height;
visualViewport.addEventListener('resize', () => { if (visualViewport.height > height + 150) document.activeElement?.blur(); height = visualViewport.height; });

// `instead` replaces the current screen, so the back button of the phone does not lead to it again.
const go = (to, instead) => { if (location.hash === `#${to}`) update(); else if (instead) location.replace(`#${to}`); else location.hash = to; };
// From a meal to its day: a step back if it was opened from there. Another entry for the same day would make the back button seem dead.
let lastDay = null;
const home = meal => { const date = meal.at.slice(0, 10), back = date === lastDay; lastDay = null; if (back) history.back(); else go(`day/${date}`, true); };
const unsaved = () => !!draft?.photos && (draft.photos.length > 0 || draft.note.trim() !== '');
const discard = () => confirm('Die Mahlzeit ist noch nicht gespeichert. Verwerfen?');
addEventListener('hashchange', () => {
  // The back button of the phone is pressed quickly. A new meal is not thrown away without asking. Going forward again adds no new
  // entry to the history: Chrome would skip all entries at the next press of the back button and close the app.
  if (unsaved() && location.hash !== '#new' && !discard()) history.forward(); else update();
});

function toast(message) {
  document.querySelector('.toast')?.remove();
  const el = Object.assign(document.createElement('div'), { className: 'toast', textContent: message });
  el.setAttribute('role', 'status');
  document.body.append(el);
  setTimeout(() => el.remove(), 4000);
}
// Messages of this app are written for people. Those of the browser are not, and mostly mean that saving failed.
addEventListener('unhandledrejection', e => toast(e.reason instanceof DOMException ? 'Das wurde nicht gespeichert. Ist der Speicher des Handys voll?' : e.reason?.message || 'Das hat nicht geklappt.'));

// ---------- Pictures ----------

// Cameras write the time into the file. It sets the right time when an older picture is chosen.
async function takenAt(file) {
  const m = /(20\d\d)[:-](\d\d)[:-](\d\d)[ T](\d\d):(\d\d):(\d\d)/.exec(new TextDecoder('latin1').decode(await file.slice(0, 200000).arrayBuffer()));
  const d = m && new Date(m[1], m[2] - 1, m[3], m[4], m[5], m[6]);
  return d && d <= Date.now() ? d : null;
}
// Photos are stored as large as Claude can make use of.
async function shrink(file) {
  const img = new Image();
  await new Promise((ok, no) => Object.assign(img, { onload: ok, onerror: () => no(new Error('Dieses Bild lässt sich nicht öffnen. Bitte neu fotografieren.')), src: URL.createObjectURL(file) }));
  const { naturalWidth: w, naturalHeight: h } = img, k = Math.min(1, 1568 / Math.max(w, h)), c = Object.assign(document.createElement('canvas'), { width: Math.round(w * k), height: Math.round(h * k) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(img.src);
  return new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.85));
}
const forClaude = async id => { const { bytes, ...rest } = await store.photo(id); return { ...rest, base64: store.base64(bytes) }; };

// ---------- Claude at work: every input is saved first, so nothing is lost if this fails ----------

async function job(key, work, again) {
  if (jobs.has(key) && !(again && !jobs.get(key).running)) return;
  jobs.set(key, { running: true });
  stayAwake(); refresh();
  try { await work(); jobs.delete(key); } catch (e) { jobs.set(key, { error: e.message, offline: e.offline }); }
  stayAwake(); refresh();
}
// A phone that locks itself cuts the connection, so its screen stays on until Claude is done.
let awake = null;
function stayAwake() {
  if ([...jobs.values()].some(j => j.running)) awake ??= navigator.wakeLock?.request('screen').catch(() => null);
  else { awake?.then(lock => lock?.release()); awake = null; }
}

const estimate = (meal, again) => job(`food:${meal.id}`, async () => {
  const { answer, model, usage } = await claude.estimateFood(settings, { photos: await Promise.all(meal.photos.map(forClaude)), note: meal.note });
  await store.save({ type: 'food', by: 'claude', model, usage, prompt: claude.PROMPTS.food, meal: meal.id, ...answer, sent: { note: meal.note, photos: meal.photos } });
}, again);

const tryKey = () => job('key', async () => { await claude.tryOut(settings); toast('Es klappt: Claude hat geantwortet.'); }, true);

// Does what is still open for the last two days: after saving, after a start, and when the phone is back online.
async function catchUp() {
  if (!ready()) return;
  for (const [key, j] of jobs) if (j.offline) jobs.delete(key);
  await Promise.all(data().views.filter(v => Date.parse(v.meal.at) > Date.now() - 2 * DAY && !v.food).map(v => estimate(v.meal)));
}
addEventListener('online', catchUp);
// A phone can keep the app open for days. Back after a longer break, it loads itself anew if it can, which also brings a new version.
let left = Date.now();
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) {
    left = Date.now();
    if (document.activeElement?.matches('textarea')) document.activeElement.blur(); // saves what is being typed, the app may be closed next
    return;
  }
  const long = Date.now() - left > 30 * MIN;
  refresh(); catchUp();
  if (long && (await fetch('./').catch(() => null))?.ok && !draft && !typing() && ![...jobs.values()].some(j => j.running)) location.reload();
});

// ---------- What happens on a tap ----------

const mealOf = el => store.get(el.dataset.id);
// Something added while looking at an earlier day belongs to that day, unless the photo knows better.
const newDraft = () => ({ photos: [], at: `${lastDay ?? today()}T${clock(isoLocal())}`, note: '' });

const taps = {
  typeMeal() { draft = newDraft(); go('new'); },
  cancel() { history.back(); },
  leave(el) { home(mealOf(el)); },
  zoom() { zoomed = !zoomed; render(); },
  async saveMeal() {
    const d = draft, photos = [];
    if (!unsaved()) return toast('Mach ein Foto oder schreib, was es war.');
    for (const p of d.photos) photos.push(await store.savePhoto(p.blob));
    const m = await store.save({ type: 'meal', at: isoLocal(d.at), note: d.note.trim(), photos });
    draft = null; go(`meal/${m.id}`, true);
    if (ready()) estimate(m); // also when it was eaten long ago
    catchUp();
  },
  async deleteMeal(el) { if (confirm('Diese Mahlzeit löschen?')) home(await store.remove(mealOf(el))); },
  estimate(el) { estimate(mealOf(el), true).then(catchUp); },
  async answer(el) {
    const text = document.getElementById('answer').value.trim(), m = mealOf(el);
    if (!text) return;
    document.activeElement.blur();
    const next = await store.save({ ...m, note: [m.note, `${viewOf(m.id).food.question} ${text}`].filter(Boolean).join('\n') });
    estimate(next, true).then(catchUp);
  },
  editFood(el) { const f = viewOf(el.dataset.id).food; draft = { food: el.dataset.id, items: f?.items.length ? f.items.map(x => ({ ...x })) : [{ name: '', amount: '' }] }; render(); },
  addItem() { draft.items.push({ name: '', amount: '' }); render(); },
  dropItem(el) { draft.items.splice(el.dataset.n, 1); render(); },
  cancelEdit() { draft = null; render(); },
  async saveFood() {
    const { food: id, items } = draft, { meal: m, food: old } = viewOf(id), next = { items: items.filter(x => x.name.trim() || calc.itemValue(x, 'carbs') !== null) };
    const { id: _, created, updated, v, model, usage, prompt, ...keep } = old ?? {};
    await store.save({ title: m.note.slice(0, 40) || next.items[0]?.name || '', assumptions: [], question: null, ...keep, type: 'food', meal: id, by: 'user', items: next.items, ranges: old ? calc.scaleRanges(old, next) : {} });
    draft = null; update(); catchUp();
  },
  tryKey() { tryKey(); },
  // Android shares files up to 50 MB, and only right after a tap. If preparing took too long, the next tap shares the finished file.
  async backup() {
    const second = !!prepared;
    prepared ??= await store.backup();
    if (prepared.size < 50e6 && navigator.canShare?.({ files: [prepared] })) {
      try { await navigator.share({ files: [prepared] }); return backedUp(); } catch (e) {
        if (e.name === 'AbortError') { prepared = null; return; }
        if (!second) return toast('Das Backup ist fertig. Tipp noch einmal, um es zu speichern.');
      }
    }
    Object.assign(document.createElement('a'), { href: URL.createObjectURL(prepared), download: prepared.name }).click();
    toast('Das Backup liegt im Ordner „Downloads“.'); backedUp();
  },
};
const backedUp = () => { prepared = null; store.set({ backup: today() }); update(); };

const changes = {
  async mealPhotos(el) {
    const d = draft?.photos ? draft : newDraft(), files = [...el.files];
    if (files.length) toast('Foto wird übernommen…');
    for (const file of files) {
      const taken = !d.photos.length && await takenAt(file), blob = await shrink(file);
      if (taken) d.at = isoLocal(taken);
      d.photos.push({ blob, url: URL.createObjectURL(blob) });
    }
    if (!files.length) return;
    document.querySelector('.toast')?.remove();
    draft = d; go('new');
  },
  async mealTime(el) {
    if (matchMedia('(pointer: coarse)').matches) el.blur(); // the date dialog of a phone leaves the field selected, which would hold back the next refresh
    if (el.value) await store.save({ ...mealOf(el), at: isoLocal(el.value) });
    refresh(); catchUp();
  },
  async mealNote(el) { await store.save({ ...mealOf(el), note: el.value.trim() }); refresh(); },
  key(el) { store.set({ key: el.value.trim() }); jobs.delete('key'); refresh(); if (settings.key) { tryKey(); catchUp(); } },
  model(el) { store.set({ model: el.value }); },
  async restore(el) { const n = await store.restore(el.files[0]); toast(`${n === 1 ? '1 Eintrag' : `${n} Einträge`} wiederhergestellt.`); refresh(); },
};

const acting = new Set(); // a second tap on "Speichern" must not save twice
app.addEventListener('click', async e => {
  const el = e.target.closest('[data-do]'), action = el?.dataset.do;
  choosing = e.target.type === 'file';
  if (e.target.closest('a') && unsaved()) { if (discard()) draft = null; else e.preventDefault(); }
  if (!el || acting.has(action)) return;
  acting.add(action);
  try { await taps[action](el); } finally { acting.delete(action); }
});
app.addEventListener('cancel', () => { choosing = false; }, true);
app.addEventListener('paste', e => { if (e.target.dataset.change === 'key') setTimeout(() => e.target.blur()); }); // a pasted key is tried out at once
app.addEventListener('change', e => {
  choosing = false;
  if (e.target.dataset.change) changes[e.target.dataset.change](e.target);
});
// While typing, entries go into the draft at once. Numbers may have a comma or a point.
app.addEventListener('input', e => {
  const { value, dataset: d } = e.target, number = parseFloat(value.replace(',', '.'));
  if (d.draft === 'at' && !value) e.target.value = field(draft.at); // the date dialog can clear it, but every meal needs a time
  else if (d.draft) draft[d.draft] = value;
  if (d.item) draft.items[d.item][d.name] = d.name === 'name' || d.name === 'amount' ? value : Number.isFinite(number) ? number : null;
});

// ---------- Start ----------

await store.open();
update();
catchUp();
