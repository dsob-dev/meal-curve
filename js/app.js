// Screens, and what happens when something is tapped.
// Numbers are worked out in calc.js, saved in store.js, asked for in claude.js and drawn in charts.js.

import * as calc from './calc.js';
import * as store from './store.js';
import * as claude from './claude.js';
import * as demo from './demo.js';
import * as charts from './charts.js';

const { MEASURES, isoLocal, addDays, fromMg, toMg } = calc, { settings } = store;
const app = document.getElementById('app');
const MIN = 60000, DAY = 1440 * MIN;

let draft = null;           // what is being entered or corrected, until it is saved
let picked = null;          // the meal chosen in the overview chart
let zoomed = false;         // screenshot shown in full
let prepared = null;        // a backup that is ready to be shared
let later = [];             // charts to draw once a screen is in place
const jobs = new Map();     // what Claude is working on, or why it failed

const brain = () => (settings.demo ? demo : claude);
const by = () => (settings.demo ? 'demo' : 'claude');
const ready = () => settings.demo || !!settings.key;
const inSafari = /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone; // its data is kept apart from the home screen app

// ---------- HTML: text from people or Claude is always escaped ----------

class Safe { constructor(s) { this.s = s; } }
const put = v => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(put).join('') : v == null || v === false ? '' : String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`));
const html = (parts, ...values) => new Safe(parts.reduce((out, p, i) => out + put(values[i - 1]) + p));

// ---------- Everything the screens need, worked out from what is saved ----------

// Hardly any sensor shows such values, so the unit or the reading may be wrong.
const unlikely = mg => mg < 36 || mg > 450;
// A curve counts as soon as it is read. Only one with unlikely values waits until someone has looked at it and saved it.
const counts = ({ unit, points, confirmed }) => points.length > 0 && (confirmed || !points.some(p => unlikely(toMg(p.value, unit))));

let known = {};
function data() {
  if (known.revision === store.revision) return known;
  const shots = store.all('shot').sort((a, b) => a.at.localeCompare(b.at)), used = store.newest('readings', 'shot', counts);
  const foods = store.newest('food', 'meal'), meals = store.all('meal').sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const lastAt = s => { const p = used.get(s.id)?.points; return p ? p[p.length - 1].at : s.at; }; // a screenshot belongs to the day its curve ends on
  const notes = shots.filter(s => s.note).map(s => ({ ...s, at: lastAt(s) })).sort((a, b) => a.at.localeCompare(b.at));
  const series = calc.mergeReadings(shots.map(s => used.get(s.id)).filter(Boolean)), times = meals.map(m => Date.parse(m.at));
  const views = meals.map((meal, i) => {
    const food = foods.get(meal.id) ?? null;
    return { meal, food, sums: calc.totals(food), impact: calc.impact(series, times[i], times.filter((_, j) => j !== i)) };
  });
  return (known = { revision: store.revision, series, views, shots, notes, lastAt, used, readings: store.newest('readings', 'shot'), soWhats: store.newest('sowhat', 'scope') });
}

// ---------- Small pieces ----------

const today = () => isoLocal().slice(0, 10);
const clock = at => at.slice(11, 16);
const sayDay = d => (d === today() ? 'Today' : d === addDays(today(), -1) ? 'Yesterday' : new Date(`${d}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }));
const glucose = mg => (mg == null ? '–' : fromMg(mg, settings.unit));
const change = mg => { const v = fromMg(mg, settings.unit); return `${v < 0 ? '−' : '+'}${Math.abs(v)}`; };
const amount = v => (v < 3 ? Math.round(v * 10) / 10 : Math.round(v));
const tens = v => Math.round(v / 10) * 10;
const about = (s, round = amount) => (s ? html`<b>≈ ${round(s.value)}</b>${s.low != null && html` <small>${round(s.low)}–${round(s.high)}</small>`}` : html`<b>–</b>`);
const title = v => v.food?.title || (v.meal.photos.length ? 'New meal' : v.meal.note || 'Meal');
const rows = text => Math.min(9, 1 + text.split('\n').length + Math.floor(text.length / 38)); // makes a text field as tall as its text
const field = at => at.slice(0, 16); // for <input type="datetime-local">
const button = (does, label, extra = '') => html`<button type="button" data-do="${does}" class="${extra}">${label}</button>`;
const remove = (does, id, label) => html`<p class="center"><button type="button" class="link delete" data-do="${does}" data-id="${id}">${label}</button></p>`;
const saved = to => html`<div class="sticky saved"><b>✓ Saved</b><a class="button main" href="#day/${to.slice(0, 10)}">Done</a></div>`;
const saveValues = n => n > 0 && html`<div class="sticky">${button('saveShot', `Save ${n} values`, 'main')}</div>`;
const ESTIMATED = html`<span class="tag food">Estimated</span>`, MEASURED = html`<span class="tag glucose">Measured</span>`;

const status = (key, busy, retry) => {
  const j = jobs.get(key);
  return !j ? '' : j.running ? html`<p class="busy" role="status">${busy}</p>` : html`<p class="problem" role="alert">${j.error} ${retry}</p>`;
};

const mealRow = v => html`<a class="row" href="#meal/${v.meal.id}">
  ${v.meal.photos[0] ? html`<img data-photo="${v.meal.photos[0]}" alt="">` : html`<span class="nophoto"></span>`}
  <span class="what"><b>${title(v)}</b><small>${clock(v.meal.at)}${v.sums.gl ? html` · load ≈ ${amount(v.sums.gl.value)}` : jobs.get(`food:${v.meal.id}`)?.running ? ' · estimating…' : ' · not estimated'}</small></span>
  <span class="rise">${v.impact.status === 'none' ? html`<small>no curve</small>` : html`<b>${change(v.impact.rise)}</b><small>${settings.unit}</small>`}</span></a>`;

const noteRow = s => html`<a class="row" href="#shot/${s.id}">${s.photo && html`<img data-photo="${s.photo}" alt="">`}<span class="what"><span class="note">${s.note}</span><small>${clock(s.at)}</small></span></a>`;

function soWhatCard(scope, waiting) {
  const s = data().soWhats.get(scope), key = `so:${scope}`, running = jobs.get(key)?.running;
  const ask = label => html`<button type="button" data-do="soWhat" data-scope="${scope}" ${running && new Safe('disabled')}>${label}</button>`;
  if (!s) return html`<section class="card so"><h2>So what?</h2>${status(key, 'Claude is thinking it through…', ask('Try again')) || (waiting ? html`<p class="quiet">${waiting}</p>` : ask('Ask Claude'))}</section>`;
  const a = s.answer, old = calc.outdated(s.data, calc.soWhatData(scope, data().views, data().series, settings, data().notes));
  const list = (name, items, tag) => items.length > 0 && html`<h3>${name} ${tag}</h3><ul>${items.map(i => html`<li>${i}</li>`)}</ul>`;
  return html`<section class="card so"><h2>So what?</h2><p class="headline">${a.headline}</p>
    ${list('What the sensor showed', a.measured)}${list('Possible reasons, not proven', a.reasons)}${list('Worth trying', a.next)}
    ${a.caveat && html`<p class="quiet">${a.caveat}</p>`}
    ${status(key, 'Claude is thinking it through…', ask('Try again')) || html`<p class="foot">${s.by === 'demo' ? 'Simulated answer' : 'Claude'}, ${sayDay(s.created.slice(0, 10)).toLowerCase()} ${clock(s.created)}${old && ' · something has changed since'} ${ask('Update')}</p>`}</section>`;
}

const chart = (height, draw) => { const id = `chart${later.length}`; later.push(() => draw(document.getElementById(id))); return html`<div class="chart" id="${id}" style="height:${height}px"></div>`; };
const curve = o => chart(o.height, el => charts.timeline(el, { unit: settings.unit, low: settings.low, high: settings.high, ...o }));

// ---------- Screens ----------

function day(id) {
  const date = id || today(), { views, series, shots, notes, used, readings } = data(), from = Date.parse(`${date}T00:00`), to = Date.parse(`${addDays(date, 1)}T00:00`);
  const meals = views.filter(v => v.meal.at.startsWith(date)), points = calc.between(series, from, to - 1), stats = calc.rangeStats(points, settings.low, settings.high);
  const counted = meals.filter(v => v.sums.kcal), missing = meals.length - counted.length; // the total adds up the numbers shown for each meal
  // A picture without a curve is kept with its note, there is nothing left to do.
  const open = shots.filter(s => !used.has(s.id) && !(s.note && readings.get(s.id)?.points.length === 0)), noted = notes.filter(s => s.at.startsWith(date)), sources = shots.filter(s => used.get(s.id)?.points.some(p => p.at.startsWith(date)));
  return html`<header><a href="#day/${addDays(date, -1)}" class="nav" aria-label="Day before">‹</a><h1>${sayDay(date)}</h1>${date < today() ? html`<a href="#day/${addDays(date, 1)}" class="nav" aria-label="Day after">›</a>` : html`<span class="nav"></span>`}</header>
    ${!settings.demo && (inSafari || !ready()) && html`<section class="card">${inSafari
      ? html`<h2>Put this on your home screen first</h2><p>Tap Share, then Add to Home Screen, and open it from there. What you enter here in Safari does not move over.</p>`
      : html`<h2>Welcome</h2><p>Add the Claude key once, then log a meal and a Libre screenshot.</p>`}
      ${!ready() && html`<p class="buttons">${!inSafari && html`<a class="button main" href="#settings">Add the key</a>`}${button('startDemo', 'Look around with made-up data')}</p>`}</section>`}
    <section class="card">
      <div class="legend"><span class="key glucose">Glucose, ${settings.unit}</span><span class="key food">Meal with estimated load</span></div>
      ${curve({ points, from, to, height: 200, marks: meals.map(v => ({ t: Date.parse(v.meal.at), label: v.sums.gl ? `≈ ${amount(v.sums.gl.value)}` : '?', href: `#meal/${v.meal.id}` })) })}
      ${stats && html`<p class="quiet">Highest <b>${glucose(stats.max)}</b> at ${clock(isoLocal(stats.maxAt))}, lowest <b>${glucose(stats.min)}</b>. ${Math.round(stats.inRange * 100)} % of readings in your range.</p>`}
      ${sources.length > 0 && html`<p class="quiet">Correct the values: ${sources.map((s, i) => html`${i > 0 && ', '}<a class="link" href="#shot/${s.id}">screenshot ${clock(s.at)}</a>`)}</p>`}
    </section>
    <div class="add">
      <label class="big food"><input type="file" accept="image/*" multiple data-change="mealPhotos"><span>+ Meal</span><small>photo of food or label</small></label>
      <label class="big glucose"><input type="file" accept="image/*" data-change="screenshot"><span>+ Libre</span><small>screenshot and note</small></label>
    </div>
    <p class="center">${button('typeMeal', 'Meal without a photo', 'link')}</p>
    ${settings.demo && html`<p class="center demo-samples">Try it: ${button('sampleMeal', 'sample meal', 'link')} or ${button('sampleScreenshot', 'sample screenshot', 'link')}</p>`}
    ${open.length > 0 && html`<section class="card list"><h2>Not in the curve yet</h2>${open.map(s => html`<a class="row" href="#shot/${s.id}"><span class="what"><b>Libre screenshot</b><small>${sayDay(s.at.slice(0, 10))} ${clock(s.at)}</small></span><span class="rise"><small>${jobs.get(`read:${s.id}`)?.running ? 'reading…' : !readings.has(s.id) ? 'not read ›' : readings.get(s.id).points.length ? 'check values ›' : 'no curve ›'}</small></span></a>`)}</section>`}
    ${meals.length > 0 && html`<section class="card list"><h2>Meals ${counted.length > 0 && html`<span class="total">≈ ${counted.reduce((sum, v) => sum + tens(v.sums.kcal.value), 0)} kcal</span>`}</h2>
      ${counted.length > 0 && missing > 0 && html`<p class="quiet">${missing} without an estimate, not in the total.</p>`}${[...meals].reverse().map(mealRow)}</section>`}
    ${noted.length > 0 && html`<section class="card list"><h2>Notes</h2>${[...noted].reverse().map(noteRow)}</section>`}
    ${(meals.length > 0 || points.length > 0) && soWhatCard(`day:${date}`, !points.length && 'Add a Libre screenshot for this day first.')}`;
}

function entry() {
  if (!draft?.photos) return day();
  return html`<header>${button('cancel', '‹', 'nav')}<h1>New meal</h1><span class="nav"></span></header>
    <section class="card"><div class="photos">${draft.photos.map(p => html`<img src="${p.url}" alt="">`)}<label class="addphoto"><input type="file" accept="image/*" multiple data-change="mealPhotos">+ Photo</label></div>
      <label class="line">Eaten at <input type="datetime-local" value="${field(draft.at)}" data-draft="at"></label>
      <label class="stack">Anything the photo does not show?<textarea rows="3" data-draft="note" placeholder="Amount, brand, only ate half, a walk afterwards…">${draft.note}</textarea></label>
      <p class="quiet">Type, or tap the microphone on the keyboard and speak.</p>
      <p class="buttons">${button('saveMeal', 'Save', 'main')}</p></section>`;
}

function meal(id) {
  const v = data().views.find(x => x.meal.id === id);
  if (!v) return day();
  const { meal: m, food, sums, impact: i } = v, t0 = Date.parse(m.at), key = `food:${id}`, editing = draft?.food === id;
  const again = label => html`<button type="button" data-do="estimate" data-id="${id}">${label}</button>`;
  const so = soWhatCard(`meal:${id}`, i.status === 'none' ? 'Comes by itself once a Libre screenshot covers the 2 hours after this meal.' : !sums.gl && 'Needs an estimate of the meal first.');
  const estimated = html`<section class="card"><h2>The meal ${ESTIMATED}</h2>
    ${status(key, 'Claude is estimating the meal…', again('Try again'))}
    ${editing ? foodEditor() : food ? html`
      <div class="figures"><div class="figure first">${about(sums.gl)}<span>Glycemic load</span></div><div class="figure">${about(sums.kcal, tens)}<span>Calories, kcal</span></div>${MEASURES.map(x => html`<div class="figure">${about(sums[x.id])}<span>${x.label}, ${x.unit}</span></div>`)}</div>
      <p class="quiet">Best guess and likely range${food.by === 'user' ? ', corrected by you' : food.by === 'demo' ? ', simulated' : ', from photo and note'}. A load up to 10 counts as low, from 20 as high.</p>
      <table><thead><tr><th>Food</th><th>Carbs</th><th>GI</th><th>Load</th></tr></thead><tbody>${food.items.map(x => html`<tr><td>${x.name}<small>${x.amount}</small></td><td>${x.carbs == null ? '–' : amount(x.carbs)}</td><td>${x.gi ?? '–'}</td><td>${calc.itemValue(x, 'gl') == null ? '–' : amount(calc.itemValue(x, 'gl'))}</td></tr>`)}</tbody></table>
      ${food.assumptions?.length > 0 && html`<p class="quiet">Assumed: ${food.assumptions.join('. ')}.</p>`}
      ${food.question && food.by !== 'user' && !jobs.get(key)?.running && html`<label class="stack question">${food.question}<span class="answer"><input type="text" id="answer" placeholder="Your answer"><button type="button" data-do="answer" data-id="${id}">Update</button></span></label>`}
      <p class="buttons"><button type="button" data-do="editFood" data-id="${id}">Correct</button>${food.sent && food.sent.note !== m.note && again('Estimate again with the new note')}</p>`
    : !jobs.has(key) && html`<p class="buttons">${ready() && again('Estimate')}</p>`}
    ${!food && !editing && !jobs.get(key)?.running && html`<p class="buttons"><button type="button" data-do="editFood" data-id="${id}">Enter by hand</button></p>`}</section>`;
  const measured = html`<section class="card"><h2>The impact ${MEASURED}</h2>
    ${curve({ points: calc.between(data().series, t0 - 45 * MIN, t0 + 185 * MIN), from: t0 - 45 * MIN, to: t0 + 185 * MIN, zero: t0, height: 190, peak: i.rise > 0 && { t: t0 + i.peakMin * MIN, mg: i.peak, label: change(i.rise) }, marks: data().views.filter(x => Math.abs(Date.parse(x.meal.at) - t0) < 180 * MIN).filter(x => Date.parse(x.meal.at) > t0 - 45 * MIN).map(x => ({ t: Date.parse(x.meal.at), label: x === v ? 'this meal' : clock(x.meal.at), href: `#meal/${x.meal.id}` })) })}
    ${i.status !== 'none' && html`<div class="figures"><div class="figure wide"><b>${change(i.rise)}</b><span>Rise, ${settings.unit}</span></div><div class="figure"><b>${glucose(i.start)}</b><span>Before</span></div><div class="figure"><b>${glucose(i.peak)}</b><span>Peak, after ${i.peakMin} min</span></div><div class="figure"><b>${glucose(i.h1)}</b><span>After 1 h</span></div><div class="figure"><b>${glucose(i.h2)}</b><span>After 2 h</span></div></div>
      ${(i.status === 'partial' || i.mealAfter || i.mealBefore) && html`<p class="quiet">${i.status === 'partial' && `Not fully covered yet: ${i.covered} minutes of data. `}${i.mealAfter && (i.until < calc.WINDOW ? `You ate again after ${i.mealAfter} minutes, so only the time before that counts. ` : `You ate again after ${i.mealAfter} minutes, so both meals share this rise. `)}${i.mealBefore && `You had eaten ${i.mealBefore} minutes earlier, which may still show.`}</p>`}`}</section>`;
  return html`<header><a href="#day/${m.at.slice(0, 10)}" class="nav" aria-label="Back">‹</a><h1>${title(v)}</h1><span class="nav"></span></header>
    ${data().soWhats.has(`meal:${id}`) && so}
    ${i.status === 'none' ? [estimated, measured] : [measured, estimated]}
    ${!data().soWhats.has(`meal:${id}`) && so}
    <section class="card"><h2>What you entered</h2>${m.photos.length > 0 && html`<div class="photos">${m.photos.map(p => html`<img data-photo="${p}" alt="Photo of the meal">`)}</div>`}
      <label class="line">Eaten at <input type="datetime-local" value="${field(m.at)}" data-change="mealTime" data-id="${id}"></label>
      <label class="stack">Note<textarea rows="${rows(m.note)}" data-change="mealNote" data-id="${id}" placeholder="Type or speak">${m.note}</textarea></label></section>
    ${remove('deleteMeal', id, 'Delete this meal')}
    ${!editing && saved(m.at)}`;
}

function foodEditor() {
  const number = (x, n, id, label) => html`<label>${label}<input type="number" inputmode="decimal" step="any" min="0" value="${x[id] ?? ''}" data-item="${n}" data-name="${id}"></label>`;
  return html`<p class="quiet">Values are for the amount eaten, in grams.</p>${draft.items.map((x, n) => html`<fieldset>
      <div class="pair"><input type="text" value="${x.name}" placeholder="Food" aria-label="Food" data-item="${n}" data-name="name"><input type="text" value="${x.amount}" placeholder="Amount" aria-label="Amount" data-item="${n}" data-name="amount"></div>
      <div class="numbers">${MEASURES.map(m => number(x, n, m.id, m.label))}${number(x, n, 'gi', 'GI')}</div>
      <button type="button" class="link" data-do="dropItem" data-n="${n}">Remove</button></fieldset>`)}
    <p class="buttons">${button('addItem', 'Add food')}${button('cancelEdit', 'Cancel')}${button('saveFood', 'Save', 'main')}</p>`;
}

function shot(id) {
  const s = store.get(id), latest = data().readings.get(id), key = `read:${id}`, waits = latest?.points.length > 0 && !counts(latest);
  if (!s || s.deleted) return day();
  const at = data().lastAt(s);
  const again = label => html`<button type="button" data-do="readAgain" data-id="${id}">${label}</button>`;
  if (draft?.shot !== id && latest) draft = { shot: id, unit: latest.unit, points: latest.points.map(p => ({ ...p })) };
  const top = html`<header><a href="#day/${at.slice(0, 10)}" class="nav" aria-label="Back">‹</a><h1>${waits ? 'Check the values' : 'Libre screenshot'}</h1><span class="nav"></span></header>
    ${s.photo && html`<div class="shot ${zoomed && 'full'}" data-do="zoom"><img data-photo="${s.photo}" alt="Your screenshot"><small>${zoomed ? 'Tap to shrink' : 'Tap to see all of it'}</small></div>`}
    ${status(key, 'Claude is reading the curve. This can take a minute.', again('Try again'))}
    ${latest?.answer?.problem && html`<p class="problem">${latest.answer.problem}</p>`}
    <section class="card"><label class="stack">Your note<textarea rows="${Math.max(2, rows(s.note ?? ''))}" data-change="shotNote" data-id="${id}" placeholder="Slept badly, stress, a cold, a long walk…">${s.note}</textarea></label></section>`;
  if (draft?.shot !== id) return html`${top}${!jobs.has(key) && html`<p class="buttons">${ready() && again('Read the curve')}</p>`}${!jobs.get(key)?.running && html`<p class="buttons"><button type="button" data-do="byHand" data-id="${id}">Enter by hand</button></p>`}${remove('deleteShot', id, 'Delete this screenshot')}${saved(at)}`;
  const pts = draft.points, unit = draft.unit, ok = pts.filter(p => p.value > 0).map(p => ({ t: Date.parse(p.at), mg: toMg(p.value, unit), exact: p.exact })).sort((a, b) => a.t - b.t);
  const odd = ok.filter(p => unlikely(p.mg)).length, stats = calc.rangeStats(ok, settings.low, settings.high), end = ok[ok.length - 1];
  const time = t => clock(isoLocal(t)), say = mg => fromMg(mg, unit);
  const kept = latest && !waits && unit === latest.unit && JSON.stringify(pts) === JSON.stringify(latest.points);
  return html`${top}<section class="card"><h2>As the app understood it</h2>
      ${ok.length > 1 && curve({ points: ok, unit, from: ok[0].t, to: end.t, hours: 3, height: 165, dots: true })}
      ${stats && html`<p>Highest <b>${say(stats.max)}</b> at ${time(stats.maxAt)}, last <b>${say(end.mg)}</b> at ${time(end.t)}. Same as in the picture?</p>`}
      ${odd > 0 && html`<p class="problem">${odd} values look unlikely in ${unit}. Is the unit right?</p>`}
      <label class="line">Unit <select data-draft="unit">${['mg/dL', 'mmol/L'].map(u => html`<option ${u === unit && new Safe('selected')}>${u}</option>`)}</select></label>
      ${end && html`<label class="line">Day of the last value <input type="date" value="${isoLocal(end.t).slice(0, 10)}" data-change="shotDay"></label>`}</section>
    <section class="card"><h2>Values</h2><p class="quiet">Read off the line, so roughly right. Printed numbers and your corrections are exact.</p>
      <table class="values"><tbody>${pts.map((p, n) => html`<tr><td><input type="time" value="${clock(p.at)}" aria-label="Time" data-point="${n}" data-name="time"></td><td><input type="number" inputmode="decimal" step="any" value="${p.value ?? ''}" aria-label="Glucose at ${clock(p.at)}" data-point="${n}" data-name="value"></td><td><small>${p.was !== undefined ? 'by you' : p.exact ? 'printed' : 'read off'}</small></td><td><button type="button" class="link" data-do="dropPoint" data-n="${n}" aria-label="Remove ${clock(p.at)}">✕</button></td></tr>`)}</tbody></table>
      <p class="buttons">${button('addPoint', 'Add a value')}${s.photo && !jobs.get(key)?.running && again('Read again')}</p></section>
    ${remove('deleteShot', id, 'Delete this screenshot')}
    ${kept ? saved(at) : saveValues(ok.length)}`;
}

function overview() {
  const { views } = data(), both = views.filter(v => v.impact.status !== 'none' && v.sums.gl), parts = calc.averages(views);
  if (!both.length) return html`<header><h1>Overview</h1></header><section class="card"><p>Meals show up here once they have both an estimate and a curve.</p></section>`;
  const sel = both.find(v => v.meal.id === picked) ?? both[both.length - 1];
  return html`<header><h1>Overview</h1></header>
    ${soWhatCard('all')}
    <section class="card"><h2>Load against rise</h2>
      <div class="legend"><span class="key dark">Morning meal</span><span class="key hollow">Later meal</span><span>Up: rise in ${settings.unit}, measured</span></div>
      ${chart(250, el => charts.scatter(el, { unit: settings.unit, selected: sel.meal.id, pick: id => { picked = id; render(); }, dots: both.map(v => ({ id: v.meal.id, load: v.sums.gl.value, low: v.sums.gl.low, high: v.sums.gl.high, rise: v.impact.rise, morning: calc.partOfDay(v.meal.at) === 'morning', title: `${title(v)}, load about ${amount(v.sums.gl.value)}, rise ${change(v.impact.rise)}` })) }))}
      <div class="list">${mealRow(sel)}</div><p class="quiet">${sayDay(sel.meal.at.slice(0, 10))}. The line through its dot shows how uncertain the load is. Tap another dot to compare.</p></section>
    <section class="card"><h2>By time of day</h2><table><thead><tr><th>Average</th><th>Meals</th><th>Load ${ESTIMATED}</th><th>Rise ${MEASURED}</th></tr></thead><tbody>${['morning', 'midday', 'afternoon', 'evening'].filter(p => parts[p]).map(p => html`<tr><td class="name">${p}</td><td>${parts[p].meals}</td><td>≈ ${amount(parts[p].load)}</td><td>${change(parts[p].rise)}</td></tr>`)}</tbody></table></section>
    <section class="card list"><h2>Biggest rises</h2>${[...both].sort((a, b) => b.impact.rise - a.impact.rise).slice(0, 8).map(v => html`<a class="row" href="#meal/${v.meal.id}"><span class="what"><b>${title(v)}</b><small>${sayDay(v.meal.at.slice(0, 10))} ${clock(v.meal.at)} · load ≈ ${amount(v.sums.gl.value)}</small></span><span class="rise"><b>${change(v.impact.rise)}</b></span></a>`)}</section>`;
}

function setup() {
  const asked = ['food', 'readings', 'sowhat'].flatMap(t => store.all(t)).filter(r => r.usage), spent = asked.reduce((sum, r) => sum + claude.cost(r.model, r.usage), 0);
  const range = id => html`<input type="number" inputmode="decimal" step="any" value="${fromMg(settings[id], settings.unit)}" data-change="range" data-id="${id}" aria-label="${id === 'low' ? 'Lower' : 'Upper'} end of your range">`;
  return html`<header><h1>Settings</h1></header>
    <section class="card"><h2>Claude</h2>
      <label class="stack">API key<input type="password" autocomplete="off" value="${settings.key}" placeholder="sk-ant-…" data-change="key"></label>
      ${status('key', 'Trying it out with Claude…', button('tryKey', 'Try again')) || html`<p class="quiet">${settings.key ? 'Saved on this phone.' : 'From platform.claude.com. Paste it once, it stays on this phone.'}</p>`}
      <label class="line">Model <select data-change="model">${claude.MODELS.map(m => html`<option value="${m.id}" ${m.id === settings.model && new Safe('selected')}>${m.label}</option>`)}</select></label>
      <label class="line">So what after each meal <input type="checkbox" data-change="auto" ${settings.auto && new Safe('checked')}></label>
      ${asked.length > 0 && html`<p class="quiet">${asked.length} requests so far, about $${spent.toFixed(2)}.</p>`}</section>
    <section class="card"><h2>Glucose</h2>
      <label class="line">Unit <select data-change="unit">${['mg/dL', 'mmol/L'].map(u => html`<option ${u === settings.unit && new Safe('selected')}>${u}</option>`)}</select></label>
      <div class="line">Your range <span class="pair">${range('low')} to ${range('high')}</span></div>
      <p class="quiet">Use the range your care team gave you.</p></section>
    ${!settings.demo && html`<section class="card"><h2>Your data</h2><p>Everything is on this phone only. Deleting the app icon deletes it, so save a backup now and then.</p>
      <p class="buttons">${button('backup', 'Save a backup')}<label class="button"><input type="file" data-change="restore">Restore</label></p>
      <p class="quiet">${settings.backup ? `Last backup: ${sayDay(settings.backup).toLowerCase()}.` : 'No backup yet.'} To analyse something, its photo, note and glucose values are sent to Claude.</p></section>`}
    <section class="card"><h2>Demo</h2><p class="buttons">${settings.demo ? button('stopDemo', 'Leave the demo') : button('startDemo', 'Look around with made-up data')}</p></section>
    <p class="quiet center">For tracking only, not for diagnosis or treatment decisions.</p>`;
}

// ---------- Showing a screen ----------

const screens = { day, new: entry, meal, shot, overview, settings: setup };
let shown = '';

function render() {
  const [name, id] = location.hash.slice(1).split('/'), screen = screens[name] ? name : 'day', tab = screen === 'overview' || screen === 'settings' ? screen : 'day';
  later = [];
  if (draft && !{ new: draft.photos, shot: draft.shot === id, meal: draft.food === id }[screen]) draft = null; // it belongs to one screen
  const content = screens[screen](id), link = (to, label) => html`<a href="#${to}" ${tab === to && new Safe('aria-current="page"')}>${label}</a>`;
  const pictures = new Map([...app.querySelectorAll('img[data-photo]')].map(img => [img.dataset.photo, img]));
  app.innerHTML = put(html`${settings.demo && html`<div class="demo"><b>Demo</b> made-up data, simulated answers ${button('stopDemo', 'Leave')}</div>`}
    ${!store.saving && !settings.demo && html`<p class="problem">This browser does not save anything. Entries are gone when you close the page.</p>`}
    <main>${content}</main><nav>${link('day', 'Day')}${link('overview', 'Overview')}${link('settings', 'Settings')}</nav>`);
  for (const img of app.querySelectorAll('img[data-photo]')) { // pictures already on the screen are reused, so they do not flicker
    const id = img.dataset.photo, had = pictures.get(id);
    if (had) { had.alt = img.alt; img.replaceWith(had); pictures.delete(id); } else store.photoUrl(id).then(url => { img.src = url; });
  }
  for (const draw of later) draw();
  if (shown !== location.hash) { scrollTo(0, 0); shown = location.hash; zoomed = false; }
}

// After a tap: show the new state at once.
function update() { waiting = false; render(); }

// Something changed in the background: show it, but not while something is being typed or a photo is being chosen.
let waiting = false, choosing = false;
const typing = () => choosing || !!document.activeElement?.matches('#app :is(input:not([type=file], [type=checkbox]), textarea, select)');
function refresh() { if (typing()) waiting = true; else update(); }
addEventListener('focusout', () => setTimeout(() => { if (waiting && !typing()) update(); }, 400));

const go = to => { if (location.hash === `#${to}`) update(); else location.hash = to; };
// A text field saves when it is left. Swiping back or closing the app leaves it too, so nothing typed is lost.
const leaveText = () => { const el = document.activeElement; if (el?.matches('textarea')) el.blur(); };
addEventListener('hashchange', () => { leaveText(); update(); });

function toast(message) {
  document.querySelector('.toast')?.remove();
  const el = Object.assign(document.createElement('div'), { className: 'toast', textContent: message });
  el.setAttribute('role', 'status');
  document.body.append(el);
  setTimeout(() => el.remove(), 4000);
}
addEventListener('unhandledrejection', e => toast(e.reason?.message || 'That did not work.'));

// ---------- Pictures ----------

// Cameras and screenshots write the time into the file. It sets the right time when an older picture is chosen.
async function takenAt(file) {
  const m = /(20\d\d)[:-](\d\d)[:-](\d\d)[ T](\d\d):(\d\d):(\d\d)/.exec(new TextDecoder('latin1').decode(await file.slice(0, 200000).arrayBuffer()));
  const d = m && new Date(m[1], m[2] - 1, m[3], m[4], m[5], m[6]);
  return d && d <= Date.now() ? d : new Date();
}
// Food photos are stored as large as Claude can make use of. Screenshots stay untouched.
async function shrink(file) {
  const img = new Image();
  await new Promise((ok, no) => Object.assign(img, { onload: ok, onerror: () => no(new Error('This picture cannot be opened.')), src: URL.createObjectURL(file) }));
  const { naturalWidth: w, naturalHeight: h } = img, k = Math.min(1, 1568 / Math.max(w, h)), c = Object.assign(document.createElement('canvas'), { width: Math.round(w * k), height: Math.round(h * k) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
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
const record = (type, prompt, { model, usage }, rest) => store.save({ type, by: by(), model, usage, prompt: claude.PROMPTS[prompt], ...rest });

const estimate = (meal, again) => job(`food:${meal.id}`, async () => {
  const r = await brain().estimateFood(settings, { photos: await Promise.all(meal.photos.map(forClaude)), note: meal.note });
  await record('food', 'food', r, { meal: meal.id, ...r.answer, sent: { note: meal.note, photos: meal.photos } });
}, again);

const read = (shot, again) => job(`read:${shot.id}`, async () => {
  const r = await brain().readScreenshot(settings, { photo: await forClaude(shot.photo), day: shot.at.slice(0, 10) }), a = r.answer;
  const last = a.readings[a.readings.length - 1]?.time, printed = /^\d{4}-\d\d-\d\d$/.test(a.date ?? '') && a.date <= today() ? a.date : null;
  const points = last ? calc.placeTimes(a.readings, printed ?? calc.lastDateFor(last, shot.at)) : [];
  if (draft?.shot === shot.id) draft = null;
  const first = !data().used.size;
  await record('readings', 'readings', r, { shot: shot.id, unit: a.unit, points, confirmed: false, answer: a });
  if (first && data().used.size) store.set({ unit: a.unit });
  catchUp(); // a meal may now have the curve that its so-what was waiting for
}, again);

const soWhat = (scope, again) => job(`so:${scope}`, async () => {
  const input = calc.soWhatData(scope, data().views, data().series, settings, data().notes), r = await brain().soWhat(settings, input);
  await record('sowhat', 'sowhat', r, { scope, data: input, answer: r.answer });
}, again);

const tryKey = () => job('key', async () => { await claude.tryOut(settings); toast('It works: Claude has answered.'); }, true);

// Does what is still open for the last two days: after saving, after a start, and when the phone is back online.
async function catchUp() {
  if (!ready()) return;
  for (const [key, j] of jobs) if (j.offline) jobs.delete(key);
  const recent = r => Date.parse(r.at) > Date.now() - 2 * DAY;
  for (const s of data().shots) if (recent(s) && s.photo && !data().readings.has(s.id)) read(s);
  await Promise.all(data().views.filter(v => recent(v.meal) && !v.food).map(v => estimate(v.meal)));
  if (settings.auto) for (const { meal: m, impact: i, sums } of data().views) if (recent(m) && i.status === 'full' && sums.gl && !data().soWhats.has(`meal:${m.id}`)) await soWhat(`meal:${m.id}`);
}
addEventListener('online', catchUp);
// An iPhone can keep the app open for days. Back after a longer break, it loads itself anew if it can, which also brings a new version.
let left = Date.now();
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { left = Date.now(); leaveText(); return; }
  const long = Date.now() - left > 30 * MIN;
  refresh(); catchUp();
  if (long && (await fetch('./').catch(() => null))?.ok && !draft && !typing() && ![...jobs.values()].some(j => j.running)) location.reload();
});

// ---------- What happens on a tap ----------

const mealOf = el => store.get(el.dataset.id);
// Reloading makes sure that no answer still on its way ends up in the other data.
const switchTo = demo => { store.set({ demo }); location.hash = ''; location.reload(); };
const newDraft = () => ({ photos: [], at: isoLocal(), note: '' });
const addScreenshot = async (blob, at, extra) => { const s = await store.save({ type: 'shot', at: isoLocal(at), photo: await store.savePhoto(blob, extra) }); go(`shot/${s.id}`); catchUp(); };

const taps = {
  typeMeal() { draft = newDraft(); go('new'); },
  cancel() { draft = null; go('day'); },
  async sampleMeal() { const s = await demo.sampleFood(); draft = { ...newDraft(), photos: [{ ...s, url: URL.createObjectURL(s.blob) }] }; go('new'); },
  async sampleScreenshot() { const s = await demo.sampleScreenshot(); await addScreenshot(s.blob, new Date(), s.extra); },
  async saveMeal() {
    const d = draft, photos = [];
    if (!d.photos.length && !d.note.trim()) return toast('Add a photo or say what it was.');
    for (const p of d.photos) photos.push(await store.savePhoto(p.blob, p.extra));
    const m = await store.save({ type: 'meal', at: isoLocal(d.at), note: d.note.trim(), photos });
    go(`meal/${m.id}`); catchUp();
  },
  async deleteMeal(el) { if (confirm('Delete this meal?')) { const m = await store.remove(mealOf(el)); go(`day/${m.at.slice(0, 10)}`); } },
  estimate(el) { estimate(mealOf(el), true).then(catchUp); },
  async answer(el) {
    const text = document.getElementById('answer').value.trim(), m = mealOf(el);
    if (!text) return;
    document.activeElement.blur();
    const next = await store.save({ ...m, note: [m.note, `${data().views.find(v => v.meal.id === m.id).food.question} ${text}`].filter(Boolean).join('\n') });
    estimate(next, true).then(catchUp);
  },
  editFood(el) { const f = data().views.find(v => v.meal.id === el.dataset.id).food; draft = { food: el.dataset.id, items: f ? f.items.map(x => ({ ...x })) : [{ name: '', amount: '' }] }; render(); },
  addItem() { draft.items.push({ name: '', amount: '' }); render(); },
  dropItem(el) { draft.items.splice(el.dataset.n, 1); render(); },
  cancelEdit() { draft = null; render(); },
  async saveFood() {
    const { food: id, items } = draft, { meal: m, food: old } = data().views.find(v => v.meal.id === id), next = { items: items.filter(x => x.name.trim() || calc.itemValue(x, 'carbs') !== null) };
    const { id: _, created, updated, v, model, usage, prompt, ...keep } = old ?? {};
    await store.save({ title: m.note.slice(0, 40) || next.items[0]?.name || '', assumptions: [], question: null, ...keep, type: 'food', meal: id, by: 'user', items: next.items, ranges: old ? calc.scaleRanges(old, next) : {} });
    draft = null; update(); catchUp();
  },
  soWhat(el) { soWhat(el.dataset.scope, true); },
  tryKey() { tryKey(); },
  zoom() { zoomed = !zoomed; render(); },
  readAgain(el) { read(store.get(el.dataset.id), true); },
  byHand(el) { draft = { shot: el.dataset.id, unit: settings.unit, points: [{ at: store.get(el.dataset.id).at, value: null, exact: true, was: null }] }; render(); },
  addPoint() { const p = draft.points[draft.points.length - 1]; draft.points.push({ at: p ? isoLocal(Date.parse(p.at) + 15 * MIN) : isoLocal(), value: null, exact: true, was: null }); render(); },
  dropPoint(el) { draft.points.splice(el.dataset.n, 1); render(); },
  async saveShot() {
    const { shot: id, unit } = draft, points = draft.points.filter(p => p.value > 0).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    if (!points.length) return toast('There is no value to save yet.');
    if (!data().used.size) store.set({ unit });
    await store.save({ type: 'readings', shot: id, by: 'user', unit, points, confirmed: true });
    toast(`${points.length} values saved.`); go(`day/${points[points.length - 1].at.slice(0, 10)}`); catchUp();
  },
  async deleteShot(el) { if (confirm('Delete this screenshot with its values and note?')) { await store.remove(store.get(el.dataset.id)); go('day'); } },
  // A phone only opens its share sheet right after a tap. If preparing took too long, the next tap shares the finished file.
  async backup() {
    prepared ??= await store.backup();
    if (navigator.canShare?.({ files: [prepared] })) {
      try { await navigator.share({ files: [prepared] }); } catch (e) { if (e.name === 'AbortError') prepared = null; else toast('The backup is ready. Tap again to save it.'); return; }
    } else Object.assign(document.createElement('a'), { href: URL.createObjectURL(prepared), download: prepared.name }).click();
    prepared = null; store.set({ backup: today() }); update();
  },
  startDemo() { switchTo(true); },
  stopDemo() { switchTo(false); },
};

const changes = {
  async mealPhotos(el) {
    const d = draft?.photos ? draft : newDraft();
    for (const file of el.files) {
      if (!d.photos.length) d.at = isoLocal(await takenAt(file));
      const blob = await shrink(file);
      d.photos.push({ blob, url: URL.createObjectURL(blob) });
    }
    if (d.photos.length) { draft = d; go('new'); }
  },
  async screenshot(el) { const file = el.files[0]; if (file) await addScreenshot(/png|jpeg/.test(file.type) ? file : await shrink(file), await takenAt(file)); },
  async mealTime(el) { if (el.value) await store.save({ ...mealOf(el), at: isoLocal(el.value) }); refresh(); catchUp(); },
  async mealNote(el) { await store.save({ ...mealOf(el), note: el.value.trim() }); refresh(); },
  async shotNote(el) { await store.save({ ...store.get(el.dataset.id), note: el.value.trim() }); refresh(); },
  shotDay(el) {
    const last = draft.points.reduce((a, b) => (a.at > b.at ? a : b)).at.slice(0, 10), move = Math.round((Date.parse(`${el.value}T12:00`) - Date.parse(`${last}T12:00`)) / DAY);
    if (el.value) for (const p of draft.points) p.at = isoLocal(new Date(`${addDays(p.at.slice(0, 10), move)}T${p.at.slice(11, 19)}`));
    refresh();
  },
  key(el) { store.set({ key: el.value.trim() }); jobs.delete('key'); refresh(); if (settings.key && !settings.demo) { tryKey(); catchUp(); } },
  model(el) { store.set({ model: el.value }); },
  auto(el) { store.set({ auto: el.checked }); },
  unit(el) { store.set({ unit: el.value }); update(); },
  range(el) { const next = { low: settings.low, high: settings.high, [el.dataset.id]: toMg(+el.value, settings.unit) }; if (next.low > 0 && next.low < next.high) store.set(next); refresh(); },
  async restore(el) { const n = await store.restore(el.files[0]); toast(`${n} entries restored.`); refresh(); },
};

const acting = new Set(); // a second tap on Save must not save twice
app.addEventListener('click', async e => {
  const el = e.target.closest('[data-do]'), action = el?.dataset.do;
  choosing = e.target.type === 'file';
  if (!el || acting.has(action)) return;
  acting.add(action);
  try { await taps[action](el); } finally { acting.delete(action); }
});
app.addEventListener('cancel', () => { choosing = false; }, true);
app.addEventListener('paste', e => { if (e.target.dataset.change === 'key') setTimeout(() => e.target.blur()); }); // a pasted key is tried out at once
app.addEventListener('change', e => {
  const el = e.target;
  choosing = false;
  if (el.dataset.change) changes[el.dataset.change](el);
  if (el.dataset.draft === 'unit') update();
  if (el.dataset.point) waiting = true; // drawn anew a moment after the field is left, or a tap on Save right away would miss
});
// While typing, entries go into the draft at once.
app.addEventListener('input', e => {
  const { value, dataset: d } = e.target, number = value === '' ? null : +value;
  if (d.draft === 'at' && !value) e.target.value = field(draft.at); // the date picker can clear it, but every meal needs a time
  else if (d.draft) draft[d.draft] = value;
  if (d.item) draft.items[d.item][d.name] = d.name === 'name' || d.name === 'amount' ? value : number;
  if (d.point) {
    const p = draft.points[d.point];
    if (d.name === 'time' && value) p.at = isoLocal(new Date(`${p.at.slice(0, 10)}T${value}`));
    if (d.name === 'value') { if (p.was === undefined) p.was = p.value; p.exact = true; p.value = number; }
  }
  const bar = draft?.shot && e.target.type !== 'textarea' && document.querySelector('.saved');
  if (bar) bar.outerHTML = put(saveValues(draft.points.filter(p => p.value > 0).length)); // a saved curve is being corrected
});

// ---------- Start ----------

await store.open(settings.demo ? 'meal-curve-demo' : 'meal-curve');
if (settings.demo) {
  await store.wipe();
  await demo.fill(store);
  if (!location.hash && new Date().getHours() < 10) location.hash = `day/${addDays(today(), -1)}`; // so early, today is still empty
}
update();
catchUp();
