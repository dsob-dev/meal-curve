// What is sent to Claude, how the streamed answer is read, and what happens when it fails.
// Nothing here goes over the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as claude from '../js/claude.js';

claude.setPause(1);
const login = { key: 'test-key', model: 'claude-opus-5-6' };
const photo = { type: 'image/jpeg', base64: 'QUJD' }, soup = { photos: [], note: 'Suppe' };

const event = (type, rest = {}) => `event: ${type}\ndata: ${JSON.stringify({ type, ...rest })}\n\n`;
const text = (index, s) => event('content_block_start', { index, content_block: { type: 'text', text: '' } }) + event('content_block_delta', { index, delta: { type: 'text_delta', text: s } });
const stream = (answer, { stop = 'end_turn', cut = false } = {}) => event('message_start', { message: { model: 'claude-opus-5-6', usage: { input_tokens: 1000, output_tokens: 1 } } })
  + event('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '' } }) + event('ping')
  + text(1, JSON.stringify(answer)) + (cut ? '' : event('message_delta', { delta: { stop_reason: stop }, usage: { output_tokens: 500 } }) + event('message_stop'));

// Plays the given replies one after the other. A string is a stream, a number an error status, an Error a lost connection.
let calls = [];
function play(...replies) {
  calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, headers: options.headers, body: JSON.parse(options.body) });
    const r = replies.shift();
    if (r instanceof Error) throw r;
    if (typeof r === 'number') return new Response(JSON.stringify({ type: 'error', error: { type: 'some_error', message: 'details' } }), { status: r });
    const bytes = new TextEncoder().encode(r);
    let i = 0;
    return new Response(new ReadableStream({ pull(c) { if (i < bytes.length) c.enqueue(bytes.slice(i, i += 7)); else c.close(); } })); // seven bytes at a time
  };
}

test('a meal is sent as pictures first, then the note, with a strict answer format', async () => {
  play(stream({ title: 'Käsebrot' }));
  const r = await claude.estimateFood(login, { photos: [photo, photo], note: 'nur die Hälfte' });
  const { url, headers, body } = calls[0];
  assert.equal(url, 'https://api.anthropic.com/v1/messages');
  assert.equal(headers['x-api-key'], 'test-key');
  assert.deepEqual(body.messages[0].content.map(x => x.type), ['image', 'image', 'text']);
  assert.match(body.messages[0].content[2].text, /nur die Hälfte/);
  assert.equal(body.output_config.format.type, 'json_schema');
  assert.equal(body.fallbacks, 'default');
  assert.equal(r.answer.title, 'Käsebrot', 'umlauts survive being cut in the middle');
  assert.deepEqual(r.usage, { input_tokens: 1000, output_tokens: 500 });
});

test('Claude is asked for German, for alcohol, and for nothing about glucose readings', () => {
  const prompt = claude.foodPrompt(), { items, ranges } = claude.foodSchema().properties;
  assert.match(prompt, /everyday German/);
  assert.match(prompt, /- alcohol: pure alcohol \(ml x vol % x 0\.8/);
  assert.doesNotMatch(prompt, /sensor|pregnan/i);
  for (const id of ['carbs', 'sugar', 'protein', 'fat', 'alcohol', 'gi']) assert.ok(items.items.properties[id], id);
  assert.deepEqual(ranges.required, ['carbs', 'sugar', 'protein', 'fat', 'alcohol', 'gl']);
});

test('one more try when that can help', async () => {
  for (const first of [529, 500, 429, stream({}, { stop: 'schema_enforcement_failed' }), event('error', { error: { type: 'overloaded_error' } }), new TypeError('Failed to fetch'), stream({}, { cut: true })]) {
    play(first, stream({ ok: true }));
    assert.equal((await claude.estimateFood(login, soup)).answer.ok, true);
    assert.equal(calls.length, 2);
  }
});

test('errors say in German what to do, and are not repeated when that is pointless', async () => {
  const fails = async (reply, message, count = 1) => {
    play(...[reply, reply, reply]);
    await assert.rejects(claude.estimateFood(login, soup), message);
    assert.equal(calls.length, count);
  };
  await fails(401, /Schlüssel nicht an.*Einstellungen/);
  await fails(402, /Guthaben/);
  await fails(404, /Modell/);
  await fails(413, /zu groß/);
  await fails(400, /nicht verarbeiten: details/);
  await fails(529, /überlastet/, 2);
  await fails(stream({}, { stop: 'refusal' }), /anderes Foto/);
  await fails(stream({}, { stop: 'max_tokens' }), /abgeschnitten/);
  await fails(new TypeError('Failed to fetch'), { message: /Keine Verbindung.*gespeichert/, offline: true }, 2);
  await assert.rejects(claude.estimateFood({ ...login, key: '' }, soup), /braucht zuerst einen Schlüssel/);
});

test('cost', () => assert.equal(claude.cost('claude-opus-5-6', { input_tokens: 1e6, output_tokens: 1e5 }), 6));
