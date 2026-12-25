'use strict';

const MAX_RESPONSE_BYTES = 256 * 1024;

async function readTextLimited(response, maxBytes = MAX_RESPONSE_BYTES) {
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('Response body is too large');
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  if (typeof response.text === 'function') {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw new Error('Response body is too large');
    return text;
  }
  throw new Error('Response body is not readable');
}

async function readJsonLimited(response, maxBytes = MAX_RESPONSE_BYTES) {
  if (typeof response.text === 'function' || response.body) {
    return JSON.parse(await readTextLimited(response, maxBytes));
  }
  if (typeof response.json === 'function') {
    const payload = await response.json();
    if (Buffer.byteLength(JSON.stringify(payload), 'utf8') > maxBytes) throw new Error('Response body is too large');
    return payload;
  }
  throw new Error('Response body is not readable');
}

module.exports = { MAX_RESPONSE_BYTES, readJsonLimited, readTextLimited };
