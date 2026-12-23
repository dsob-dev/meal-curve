// What is sent to Claude, how the streamed answer is read, and what happens when it fails.
// Nothing here goes over the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as claude from '../js/claude.js';
import { MEASURES } from '../js/calc.js';

claude.setPause(1);
const login = { key: 'test-key', model: 'claude-opus-5-6' };
const photo = { type: 'image/jpeg', base64: 'QUJD' };

const event = (type, rest = {}) => `event: ${type}\ndata: ${JSON.stringify({ type, ...rest })}\n\n`;
const text = (index, s) => event('content_block_start', { index, content_block: { type: 'text', text: '' } }) + event('content_block_delta', { index, delta: { type: 'text_delta', text: s } });
const stream = (answer, { stop = 'end_turn', before = '', cut = false } = {}) => event('message_start', { message: { model: 'claude-opus-5-6', usage: { input_tokens: 1000, output_tokens: 1 } } })
  + event('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '' } }) + event('ping') + before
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
  const r = await claude.estimateFood(login, { photos: [photo, photo], note: 'only ate half' });
  const { url, headers, body } = calls[0];
  assert.equal(url, 'https://api.anthropic.com/v1/messages');
  assert.equal(headers['x-api-key'], 'test-key');
  assert.equal(headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.deepEqual(body.messages[0].content.map(c => c.type), ['image', 'image', 'text']);
  assert.deepEqual(body.messages[0].content[0].source, { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' });
  assert.match(body.messages[0].content[2].text, /only ate half/);
  assert.equal(body.output_config.format.type, 'json_schema');
  assert.equal(r.answer.title, 'Käsebrot', 'umlauts survive being cut in the middle');
  assert.deepEqual(r.usage, { input_tokens: 1000, output_tokens: 500 });
});

test('Haiku gets no fallback, because it has none', async () => {
  play(stream({}), stream({}));
  await claude.soWhat(login, {});
  await claude.soWhat({ ...login, model: 'claude-haiku-5-5' }, {});
  assert.equal(calls[0].body.fallbacks, 'default');
  assert.equal(calls[1].body.fallbacks, undefined);
  assert.equal(calls[1].headers['anthropic-beta'], undefined);
});

test('answer formats keep to what the API accepts', () => {
  const walk = s => {
    if (Array.isArray(s)) return s.forEach(walk);
    if (!s || typeof s !== 'object') return;
    for (const k of Object.keys(s)) assert.ok(!['minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'nullable', 'pattern'].includes(k), k);
    if (s.type === 'object') { assert.equal(s.additionalProperties, false); assert.deepEqual(s.required, Object.keys(s.properties)); Object.values(s.properties).forEach(walk); }
    if (s.items) walk(s.items);
  };
  [claude.foodSchema(), claude.readingsSchema(), claude.soWhatSchema()].forEach(walk);
});

test('a new measure is asked for without touching the prompt or the format', () => {
  MEASURES.push({ id: 'fibre', label: 'Fibre', unit: 'g', ask: 'dietary fibre' });
  try {
    assert.match(claude.foodPrompt(), /- fibre: dietary fibre, in g/);
    assert.ok(claude.foodSchema().properties.items.items.properties.fibre);
    assert.ok(claude.foodSchema().properties.ranges.properties.fibre);
  } finally { MEASURES.pop(); }
});

test('if another model had to step in, only its answer counts', async () => {
  play(stream({ from: 'second' }, { before: text(0, '{"from":"fir') + event('content_block_start', { index: 9, content_block: { type: 'fallback' } }) }));
  assert.equal((await claude.soWhat(login, {})).answer.from, 'second');
});

test('one more try when that can help', async () => {
  for (const first of [529, 500, 429, stream({}, { stop: 'schema_enforcement_failed' }), event('error', { error: { type: 'overloaded_error' } }), new TypeError('Load failed'), stream({}, { cut: true })]) {
    play(first, stream({ ok: true }));
    assert.equal((await claude.soWhat(login, {})).answer.ok, true);
    assert.equal(calls.length, 2);
  }
});

test('errors say what to do, and are not repeated when that is pointless', async () => {
  const fails = async (reply, message, count = 1) => {
    play(...[reply, reply, reply]);
    await assert.rejects(claude.soWhat(login, {}), message);
    assert.equal(calls.length, count);
  };
  await fails(401, /key.*Settings/);
  await fails(402, /no credit/);
  await fails(404, /model/);
  await fails(413, /too large/);
  await fails(400, /details/);
  await fails(529, /overloaded/, 2);
  await fails(stream({}, { stop: 'refusal' }), /declined/);
  await fails(stream({}, { stop: 'max_tokens' }), /cut off/);
  await fails(new TypeError('Load failed'), { message: /No connection/, offline: true }, 2);
  await fails(stream({}, { cut: true }), { message: /No connection/, offline: true }, 2);
  await assert.rejects(claude.soWhat({ ...login, key: '' }, {}), /needs a key/);
});

test('cost', () => {
  assert.equal(claude.cost('claude-opus-5-6', { input_tokens: 1e6, output_tokens: 1e5 }), 6);
});
