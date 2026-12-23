// Demo: made-up meals, made-up glucose and simulated answers. Needs no key and sends nothing.
// The answers have the same form as in claude.js, so the rest of the app cannot tell the difference.

import { MEASURES, GL, totals, isoLocal, addDays, partOfDay } from './calc.js';

const MIN = 60000, QUARTER = 15 * MIN;

// picture, title, foods [name, amount, carbs, sugar, protein, fat, GI], assumptions, question
const FOODS = {
  porridge: ['🥣', 'Porridge with banana', [['Oats', '60 g dry', 35, 1, 8, 4, 55], ['Milk', '200 ml', 10, 10, 7, 3, 30], ['Banana', '1 medium', 23, 14, 1, 0, 52]], ['Made with semi-skimmed milk', 'Banana weighs about 120 g'], 'Was it made with milk or with water?'],
  rye: ['🍞', 'Rye bread with egg', [['Rye bread', '2 slices, 100 g', 44, 3, 6, 1, 55], ['Eggs', '2, fried', 0, 0, 13, 13, null], ['Avocado', 'half', 2, 1, 2, 15, 15]], ['Slices weigh about 50 g each'], null],
  yogurt: ['🫐', 'Yogurt with berries', [['Plain yogurt', '200 g', 8, 8, 10, 7, 30], ['Berries', '100 g', 8, 7, 1, 0, 35], ['Walnuts', '25 g', 3, 1, 4, 16, 15]], ['Yogurt is unsweetened'], 'Was the yogurt sweetened?'],
  flakes: ['🥛', 'Cornflakes with milk', [['Cornflakes', '45 g', 37, 4, 3, 0, 81], ['Milk', '200 ml', 10, 10, 7, 3, 30]], ['Bowl holds about 45 g'], null],
  pasta: ['🍝', 'Pasta with tomato sauce', [['Pasta', '1 plate, 220 g cooked', 66, 2, 12, 2, 50], ['Tomato sauce', '120 g', 10, 7, 2, 5, 40], ['Parmesan', '15 g', 0, 0, 5, 4, null]], ['Normal dinner plate', 'Pasta cooked al dente'], 'Did you eat the whole plate?'],
  soup: ['🍲', 'Lentil soup and bread', [['Lentil soup', '1 bowl, 350 g', 38, 5, 18, 6, 32], ['White bread', '1 slice, 30 g', 15, 1, 3, 1, 75]], ['Bowl holds about 350 g'], null],
  bowl: ['🍚', 'Chicken rice bowl', [['White rice', '200 g cooked', 56, 0, 5, 1, 70], ['Chicken', '120 g', 0, 0, 34, 5, null], ['Vegetables', '120 g', 8, 5, 3, 4, 35]], ['Rice fills about half the bowl'], 'Was it white or brown rice?'],
  salad: ['🥗', 'Salad with chickpeas', [['Chickpeas', '120 g', 20, 1, 9, 3, 28], ['Mixed salad', '1 large bowl', 6, 4, 2, 0, 15], ['Olive oil dressing', '2 tbsp', 1, 1, 0, 18, null], ['Baguette', '1 piece, 50 g', 27, 2, 5, 1, 75]], ['Two spoons of dressing'], null],
  salmon: ['🐟', 'Salmon with potatoes', [['Salmon', '150 g', 0, 0, 31, 18, null], ['Boiled potatoes', '200 g', 34, 2, 4, 0, 65], ['Broccoli', '150 g', 4, 2, 4, 1, 15]], ['Three medium potatoes'], null],
  pizza: ['🍕', 'Pizza margherita', [['Pizza', 'about 300 g', 92, 8, 33, 28, 60]], ['Whole pizza eaten'], 'Did you finish the pizza?'],
  apple: ['🍎', 'Apple with peanut butter', [['Apple', '1 medium', 20, 17, 0, 0, 38], ['Peanut butter', '20 g', 3, 2, 5, 10, 20]], [], null],
};
for (const f of Object.values(FOODS)) f[2] = f[2].map(([name, amount, carbs, sugar, protein, fat, gi]) => ({ name, amount, carbs, sugar, protein, fat, gi }));

// days ago, time, food, note, how strongly glucose reacts compared with usual
const HISTORY = [
  [7, '07:50', 'porridge', '', 1], [7, '12:30', 'soup', '', 1], [7, '16:10', 'apple', '', 1], [7, '19:10', 'pasta', '', 1.05],
  [6, '08:10', 'rye', '', 1], [6, '13:00', 'salad', '', .95], [6, '19:00', 'bowl', '', 1],
  [5, '07:45', 'flakes', '', 1.05], [5, '12:20', 'pasta', '', .9], [5, '15:40', 'yogurt', '', 1], [5, '18:50', 'salmon', '', 1],
  [4, '08:00', 'yogurt', '', 1.2], [4, '12:45', 'bowl', '', .95], [4, '19:20', 'soup', '', 1],
  [3, '08:20', 'porridge', 'Added walnuts, 15 min walk right after', .62], [3, '13:10', 'salad', '', 1], [3, '19:30', 'pizza', 'Shared, ate about two thirds', .75],
  [2, '07:55', 'rye', '', .95], [2, '12:30', 'pasta', '20 min walk after lunch', .65], [2, '16:00', 'apple', '', 1], [2, '19:00', 'salmon', '', 1.05],
  [1, '08:05', 'porridge', '', 1.05], [1, '12:40', 'soup', '', .95], [1, '19:05', 'bowl', '', 1.05],
  [0, '08:10', 'rye', '', 1], [0, '12:35', 'salad', '', 1], [0, '19:00', 'salmon', '', 1],
];
const REACTION = { morning: 1.75, midday: 1.15, afternoon: 1.1, evening: 1.3 };

const answerFor = key => {
  const [, title, items, assumptions, question] = FOODS[key], sums = totals({ items }), ranges = {};
  for (const { id } of [...MEASURES, GL]) if (sums[id]) ranges[id] = { low: Math.round(sums[id].value * .76), high: Math.round(sums[id].value * 1.32) };
  return { title, items, ranges, assumptions, question };
};
const mealTimes = now => HISTORY.map(([ago, time, key, note, k]) => ({ t: Date.parse(`${addDays(isoLocal(now).slice(0, 10), -ago)}T${time}`), key, note, k })).filter(m => m.t < now - 20 * MIN);

function level(t, meals) {
  const hour = new Date(t).getHours() + new Date(t).getMinutes() / 60;
  let mg = 86 + 5 * Math.sin((hour - 2) / 24 * 2 * Math.PI) + 2.5 * Math.sin(t / MIN / 37) + 1.5 * Math.sin(t / MIN / 13);
  for (const m of meals) {
    const x = (t - m.t) / (48 * MIN);
    if (x > 0 && x < 8) mg += totals({ items: FOODS[m.key][2] }).gl.value * REACTION[partOfDay(isoLocal(m.t))] * m.k * (x * Math.exp(1 - x)) ** 1.6;
  }
  return Math.round(mg);
}
const curve = (from, to, meals) => { const out = []; for (let t = Math.ceil(from / QUARTER) * QUARTER; t <= to; t += QUARTER) out.push({ t, mg: level(t, meals) }); return out; };

// ---------- Pictures ----------

const toBlob = (canvas, type, q) => new Promise(ok => canvas.toBlob(ok, type, q));
function canvas(w, h, fill) {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d');
  g.fillStyle = fill; g.fillRect(0, 0, w, h);
  return [c, g];
}

function drawFood(key) {
  const [c, g] = canvas(600, 600, '#e9e2d6');
  g.fillStyle = '#fff'; g.beginPath(); g.arc(300, 300, 240, 0, 7); g.fill();
  g.strokeStyle = '#ddd5c7'; g.lineWidth = 6; g.beginPath(); g.arc(300, 300, 190, 0, 7); g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '250px system-ui, "Apple Color Emoji", "Noto Color Emoji"'; g.fillStyle = '#000';
  g.fillText(FOODS[key][0], 300, 318);
  return toBlob(c, 'image/jpeg', .85);
}

// Looks roughly like a sensor app.
function drawScreenshot(points) {
  const W = 1179, H = 2556, ink = '#1b1b1b', soft = '#6b6b6b', line = '#dedede', [c, g] = canvas(W, H, '#ffffff');
  const from = points[0].t, last = points[points.length - 1], to = last.t + 30 * MIN;
  const x = t => 150 + (t - from) / (to - from) * (W - 210), y = mg => 1900 - (mg - 35) / 325 * 900;
  const text = (s, px, py, size, color, align = 'left', weight = 400) => { g.font = `${weight} ${size}px system-ui, "Inter", sans-serif`; g.fillStyle = color; g.textAlign = align; g.fillText(s, px, py); };
  const clock = t => isoLocal(t).slice(11, 16);
  g.fillStyle = '#2f7d5b'; g.fillRect(0, 0, W, 800);
  text(clock(last.t), 90, 90, 48, '#fff', 'left', 600);
  text('Glucose now', W / 2, 270, 46, '#ffffffcc', 'center');
  text(String(last.mg), W / 2 - 30, 520, 230, '#fff', 'center', 600);
  text('mg/dL', W / 2 - 30, 610, 54, '#fff', 'center');
  text('→', W - 230, 500, 150, '#fff', 'center');
  g.fillStyle = '#e6f4ea'; g.fillRect(150, y(140), W - 210, y(63) - y(140));
  for (let v = 50; v <= 350; v += 50) { g.fillStyle = line; g.fillRect(150, y(v), W - 210, 2); text(String(v), 125, y(v) + 13, 38, soft, 'right'); }
  text('mg/dL', 40, 950, 36, soft);
  for (let d = new Date(from); d <= to; d.setHours(d.getHours() + 1, 0, 0, 0)) if (d >= from && d.getHours() % 3 === 0 && d.getMinutes() === 0) { g.fillStyle = line; g.fillRect(x(+d), 1000, 2, 910); text(clock(d), x(+d), 1970, 38, soft, 'center'); }
  g.strokeStyle = ink; g.lineWidth = 8; g.lineJoin = 'round'; g.beginPath();
  points.forEach((p, i) => (i && p.t - points[i - 1].t <= 40 * MIN ? g.lineTo(x(p.t), y(p.mg)) : g.moveTo(x(p.t), y(p.mg)))); g.stroke();
  g.fillStyle = ink; g.beginPath(); g.arc(x(last.t), y(last.mg), 17, 0, 7); g.fill();
  text('Made-up sample', W / 2, 2300, 44, soft, 'center');
  return toBlob(c, 'image/png');
}

// ---------- Filling the demo ----------

export async function fill({ save, savePhoto }, now = Date.now()) {
  const meals = mealTimes(now), photos = {};
  for (const m of meals) {
    photos[m.key] ??= await savePhoto(await drawFood(m.key), { sample: m.key });
    const meal = await save({ type: 'meal', at: isoLocal(m.t), note: m.note, photos: [photos[m.key]] });
    await save({ type: 'food', meal: meal.id, by: 'demo', ...answerFor(m.key) });
  }
  // The last 10 hours stay empty, so that there is something to add with the sample screenshot.
  const today = isoLocal(now).slice(0, 10);
  for (let ago = 7; ago >= 0; ago--) {
    const from = Date.parse(`${addDays(today, -ago)}T00:00`), points = curve(from, Math.min(from + 1439 * MIN, now - 600 * MIN), meals);
    if (points.length < 2) continue;
    const shot = await save({ type: 'shot', at: isoLocal(points[points.length - 1].t), photo: null });
    await save({ type: 'readings', shot: shot.id, by: 'demo', unit: 'mg/dL', confirmed: true, points: points.map(p => ({ at: isoLocal(p.t), value: p.mg, exact: false })) });
  }
}

export const sampleFood = async () => ({ blob: await drawFood('pasta'), extra: { sample: 'pasta' } });
export async function sampleScreenshot(now = Date.now(), meals = mealTimes(now)) {
  const points = [...curve(now - 720 * MIN, now, meals), { t: now, mg: level(now, meals) }];
  return { blob: await drawScreenshot(points), extra: { points: points.map((p, i) => ({ time: isoLocal(p.t).slice(11, 16), value: p.mg, exact: i === points.length - 1 })) } };
}

// ---------- Simulated answers ----------

const wait = answer => new Promise(ok => setTimeout(() => ok({ answer, model: 'simulated', usage: null }), 1200));
const refuse = what => { throw new Error(`The demo only knows its own samples. To ${what}, leave the demo and add a key in Settings.`); };

export const estimateFood = (_, { photos }) => (photos[0]?.sample ? wait(answerFor(photos[0].sample)) : refuse('estimate your own meals'));
export const readScreenshot = (_, { photo }) => (photo.points ? wait({ unit: 'mg/dL', date: null, readings: photo.points, problem: null }) : refuse('read your own screenshots'));

export function soWhat(_, { about: a, context: c, unit }) {
  if (a.kind === 'one meal') {
    const m = a.measured, same = c.recent_other_meals.filter(o => o.meal === a.meal && o.rise !== null).pop(), usual = c.averages_by_part_of_day[a.part_of_day];
    if (typeof m === 'string') return wait({ headline: 'Too early to say: no sensor data for this meal yet.', measured: [], reasons: [], next: ['Add a Libre screenshot that covers the two hours after it.'], caveat: null });
    const less = same ? m.rise < same.rise : usual && m.rise < usual.average_rise, walked = /walk/i.test(a.note ?? ''), before = /walk/i.test(same?.note ?? '');
    return wait({
      headline: same ? `Rose by ${m.rise}, ${less ? 'less' : 'more'} than the ${same.rise} last time you had ${a.meal.toLowerCase()}.` : usual ? `Rose by ${m.rise}, ${less ? 'below' : 'above'} your usual ${usual.average_rise} for this time of day.` : `Rose by ${m.rise} after a load of about ${a.estimated.load?.best}.`,
      measured: [`From ${m.start} to a peak of ${m.peak} ${unit}, ${m.minutes_to_peak} minutes after the meal.`, m.after_2h ? `Back at ${m.after_2h} ${unit} after 2 hours.` : null].filter(Boolean),
      reasons: [walked ? 'The walk may have softened the rise.' : before ? 'Last time you went for a walk afterwards, which could explain the gap.' : null, a.part_of_day === 'morning' ? 'Your morning meals may rise more in general.' : 'The portion of starch could be the main factor.'].filter(Boolean),
      next: [walked ? 'Repeat the meal without the walk to see the difference.' : before ? 'Take the walk again next time and see if the rise gets smaller.' : 'Have the same meal with a 15 minute walk afterwards and compare.'],
      caveat: same ? 'Two meals are not a pattern yet.' : 'One meal alone does not show a pattern.',
    });
  }
  const meals = a.meals.map(m => ({ meal: m.meal, rise: m.measured ? m.measured.rise ?? null : m.rise })).filter(m => m.rise !== null).sort((x, y) => y.rise - x.rise);
  if (!meals.length) return wait({ headline: 'Not enough yet: no meal has sensor data.', measured: [], reasons: [], next: ['Add a Libre screenshot.'], caveat: null });
  const top = meals[0], low = meals[meals.length - 1], parts = a.averages_by_part_of_day, m = parts?.morning, e = parts?.evening;
  return wait({
    headline: m && e ? `Mornings rise most: ${m.average_rise} on average, against ${e.average_rise} in the evening.` : `${top.meal} had the biggest rise, ${top.rise} ${unit}.`,
    measured: [`Biggest rise: ${top.meal}, ${top.rise} ${unit}.`, `Smallest rise: ${low.meal}, ${low.rise} ${unit}.`],
    reasons: [m && e ? 'Glucose may react more strongly in the morning, even at a similar load.' : 'The meals differed in load, so the food itself could explain the gap.'],
    next: [m && e ? 'Try one of your lower-rise breakfasts three days in a row.' : 'Repeat the meal with the biggest rise in a smaller portion with some protein.'],
    caveat: `Based on ${meals.length} meals only.`,
  });
}
