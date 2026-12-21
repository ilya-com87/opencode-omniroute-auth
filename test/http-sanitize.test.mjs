import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeChatPayload } from '../dist/src/http-sanitize.js';

for (const endpoint of ['chat/completions', 'responses']) {
  const url = `https://omni.example/v1/${endpoint}`;

  for (const key of ['apiMode', 'apimode', 'api_mode']) {
    test(`sanitizer strips top-level ${key} on /${endpoint} for any model`, () => {
      // Include virtual routes and an absent model: this is not model-specific.
      for (const model of ['codex/gpt-6.1-sol', 'claude/sonnet', 'gemini-pro', 'auto']) {
        for (const value of ['responses', 'chat', null, false]) {
          const expected = {
            model,
            input: 'hello',
            messages: [{ role: 'user', content: 'hello' }],
            stream: true,
            reasoning: { effort: 'high' },
            reasoning_effort: 'high',
            metadata: { apiMode: 'user-data', apimode: 'label', api_mode: 'label' },
            custom_gateway_option: { enabled: true },
          };
          const raw = JSON.stringify({ ...expected, [key]: value });
          assert.deepEqual(JSON.parse(sanitizeChatPayload(raw, url)), expected);
        }
      }
      assert.equal(sanitizeChatPayload(`{"${key}":"chat"}`, url), '{}');
    });
  }

  test(`sanitizer removes all spellings together on /${endpoint} and is idempotent`, () => {
    const expected = { model: 'codex/gpt-6.1-sol', input: 'hello' };
    const raw = JSON.stringify({
      ...expected, apiMode: 'responses', apimode: 'responses', api_mode: 'responses',
    });
    const sanitized = sanitizeChatPayload(raw, url);
    assert.deepEqual(JSON.parse(sanitized), expected);
    assert.equal(sanitizeChatPayload(sanitized, url), undefined);
  });

  test(`sanitizer preserves clean /${endpoint} payloads byte-for-byte`, () => {
    const raw = `{
      "model": "codex/gpt-6.1-sol",
      "stream": true,
      "metadata": { "apiMode": "user-data" },
      "tools": [{ "type": "function", "function": {
        "name": "select", "parameters": { "type": "object", "properties": {
          "apiMode": { "type": "string" },
          "apimode": { "type": "string" },
          "api_mode": { "type": "string" }
        }, "required": ["apiMode"], "additionalProperties": false }
      }}]
    }`;
    assert.equal(sanitizeChatPayload(raw, url), undefined);
    const expected = JSON.parse(raw);
    assert.deepEqual(
      JSON.parse(sanitizeChatPayload(JSON.stringify({ ...expected, apiMode: 'responses' }), url)),
      expected,
    );
  });

  test(`sanitizer passes through malformed or non-object /${endpoint} bodies`, () => {
    for (const raw of [undefined, '', '{', 'null', '[]', '"apiMode"', '42']) {
      assert.equal(sanitizeChatPayload(raw, url), undefined);
    }
  });
}

test('sanitizer leaves non-generation endpoints alone', () => {
  const raw = '{"apiMode":"responses"}';
  for (const path of ['models', 'combos', 'embeddings']) {
    assert.equal(sanitizeChatPayload(raw, `https://omni.example/v1/${path}`), undefined);
  }
});

test('apiMode removal composes with Claude title and Gemini schema sanitization', () => {
  const url = 'https://omni.example/v1/responses';
  const claude = JSON.parse(sanitizeChatPayload(JSON.stringify({
    model: 'claude/sonnet', apiMode: 'responses', reasoning_effort: 'high',
    instructions: 'You are a title generator. Create a thread title.',
  }), url));
  assert.deepEqual(claude, {
    model: 'claude/sonnet',
    instructions: 'You are a title generator. Create a thread title.',
  });

  const gemini = JSON.parse(sanitizeChatPayload(JSON.stringify({
    model: 'gemini-pro', apimode: 'responses',
    tools: [{ type: 'function', function: { name: 'lookup', parameters: {
      type: 'object', additionalProperties: false,
      properties: { apiMode: { type: 'string' } },
    } } }],
  }), 'https://omni.example/v1/chat/completions'));
  assert.deepEqual(gemini, {
    model: 'gemini-pro',
    tools: [{ type: 'function', function: { name: 'lookup', parameters: {
      type: 'object', properties: { apiMode: { type: 'string' } },
    } } }],
  });
});
