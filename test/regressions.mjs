import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect } from 'node:net';
import { spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const { checkUrl, extractUrls } = require('../lib/urlcheck.js');
const { checkMessage } = require('../lib/msgcheck.js');
const { redactSensitive, isBareSecret } = require('../lib/redact.js');
const { checkAddress } = require('../lib/chaincheck.js');
const { analyze } = require('../lib/council.js');
const store = require('../lib/store.js');
const { createServer, parsePort } = require('../server.js');
const bot = require('../bot/telegram.js');

let passed = 0;
let total = 0;
function check(name, condition) {
  total += 1;
  if (condition) passed += 1;
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}`);
}

function abiString(text) {
  const hex = Buffer.from(text, 'utf8').toString('hex');
  const length = (text.length).toString(16).padStart(64, '0');
  return `0x${'20'.padStart(64, '0')}${length}${hex.padEnd(Math.ceil(hex.length / 64) * 64, '0')}`;
}

function rpcStub({ code = '0x6000', name = '', symbol = '' } = {}) {
  return async (url, options) => {
    const body = JSON.parse(options.body);
    let result = code;
    if (body.method === 'eth_call') {
      result = abiString(body.params[0].data === '0x06fdde03' ? name : symbol);
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result }) };
  };
}

async function withServer(options, run) {
  const server = createServer(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    return await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

export async function runRegressionTests() {
  // URL extraction breadth and de-duplication
  const extracted = extractUrls('see example.ai and toko.id and shop.example.shop and x.gq and y.zip and z.monster');
  check('bare domains with broad TLDs extracted', ['example.ai', 'toko.id', 'shop.example.shop', 'x.gq', 'y.zip', 'z.monster'].every((d) => extracted.includes(d)));
  check('normalized duplicate URLs de-duplicated', extractUrls('www.example.com https://www.example.com/ EXAMPLE.com').length === 2);
  check('official brand subdomain has no brand signal', checkUrl('https://login.binance.com/').score < 35);

  // Message normalization
  check('newline-obfuscated secret request caught', checkMessage('send your\nseed\nphrase please').score >= 65);
  check('extra spaces normalized', checkMessage('send    your     seed     phrase').score >= 65);
  check('combined signals exceed the maximum single signal', checkMessage('Admin here, urgent: you won a prize, contact admin immediately').score > 55);

  // Redaction
  const hexKey = 'b'.repeat(64);
  const mnemonic = 'alpha, bravo, charlie, delta, echo, foxtrot, golf, hotel, india, juliet, kilo, lima';
  check('bare 64-hex redacted', !redactSensitive(`key ${hexKey} end`).includes(hexKey));
  check('comma mnemonic redacted', !redactSensitive(mnemonic).includes('bravo'));
  check('password value redacted', !redactSensitive('password: hunter2').includes('hunter2'));
  check('Indonesian labels redacted', !redactSensitive('kata sandi: rahasia123').includes('rahasia123')
    && !redactSensitive('frasa pemulihan: alpha bravo charlie').includes('bravo'));
  check('bare secret detection', isBareSecret(hexKey) && isBareSecret(mnemonic.replaceAll(',', '')) && !isBareSecret('hello world'));

  // AI request never carries the secret, and opinions stay out of evidence
  process.env.AI_BASE_URL = 'https://provider.example/v1';
  process.env.AI_API_KEY = 'test-key';
  let aiBody = '';
  const { getOpinions } = require('../lib/aicouncil.js');
  const opinions = await getOpinions(`my key is ${hexKey} and phrase ${mnemonic}`, async (url, options) => {
    aiBody = options.body;
    return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: 'Looks risky.' } }] }) };
  });
  check('secret redacted before AI request', !aiBody.includes(hexKey) && !aiBody.includes('bravo'));
  check('AI opinion labelled as opinion', opinions[0].label.includes('not verified evidence'));
  delete process.env.AI_BASE_URL;
  delete process.env.AI_API_KEY;
  const withAi = await analyze('hello there', { getOpinions: async () => opinions });
  check('AI opinion kept out of factual evidence', withAi.aiOpinions.length === 1
    && !withAi.evidence.some((item) => item.text.includes('Looks risky')));

  // Chain checks
  const wallet = await checkAddress('0x2222222222222222222222222222222222222222', { fetch: rpcStub({ code: '0x' }) });
  check('unknown wallet is unverified, not safe', wallet.score >= 35 && /unverified/i.test(wallet.evidence[0].text));
  const contract = await checkAddress('0x1111111111111111111111111111111111111111', { fetch: rpcStub({ name: 'Moon Cat', symbol: 'MCAT' }) });
  check('unknown contract is unverified, not safe', contract.score >= 35 && /unverified/i.test(contract.evidence[0].text));
  const fakeUsdt = await checkAddress('0x1111111111111111111111111111111111111111', { fetch: rpcStub({ name: 'Tether USD', symbol: 'USDT' }) });
  check('token imitating USDT is danger', fakeUsdt.score >= 65 && fakeUsdt.evidence[0].level === 'danger');
  const realUsdt = await checkAddress('0x55d398326f99059fF775485246999027B3197955', { fetch: rpcStub({ name: 'Tether USD', symbol: 'USDT' }) });
  check('official USDT contract identified', realUsdt.score < 35);
  const oversizedRpc = await checkAddress('0x1111111111111111111111111111111111111111', {
    fetch: async () => ({ ok: true, status: 200, text: async () => 'x'.repeat(300 * 1024) }),
  });
  check('oversized RPC response rejected as unverified', oversizedRpc.kind === 'unverified');

  // Addresses and many URLs inside a message
  let chainCalls = 0;
  const inMessage = await analyze(
    'send to 0x1111111111111111111111111111111111111111 or 0x2222222222222222222222222222222222222222 please',
    { getOpinions: async () => [], chainCheck: async () => { chainCalls += 1; return { score: 85, evidence: [{ level: 'danger', text: 'Impersonation.' }] }; } },
  );
  check('addresses inside a message are checked', chainCalls === 2 && inMessage.verdict === 'SCAM');
  const manyUrls = Array.from({ length: 15 }, (_, i) => `https://example${i}.com/`).join(' ');
  const capped = await analyze(`links: ${manyUrls}`, { getOpinions: async () => [] });
  check('evidence capped at 30', capped.evidence.length <= 30);

  // Store rotation and corrupt-file backup
  const dir = mkdtempSync(join(tmpdir(), 'tameng-store-'));
  const file = join(dir, 'checks.json');
  writeFileSync(file, JSON.stringify(Array.from({ length: 1005 }, () => ({ verdict: 'AMAN' }))));
  store.recordCheck({ input: `password: hunter2 ${hexKey}`, verdict: 'SCAM', score: 90, inputType: 'message' }, { file });
  const stored = JSON.parse(readFileSync(file, 'utf8'));
  check('store rotated to 1000 entries', stored.length === 1000);
  check('stored summary redacted', !JSON.stringify(stored).includes('hunter2') && !JSON.stringify(stored).includes(hexKey));
  writeFileSync(file, '{not json');
  store.recordCheck({ input: 'hello', verdict: 'AMAN', score: 0, inputType: 'message' }, { file });
  check('corrupt store backed up, not silently overwritten', existsSync(`${file}.corrupt`)
    && readFileSync(`${file}.corrupt`, 'utf8') === '{not json');

  // Server behavior
  check('invalid PORT rejected', parsePort('abc') === null && parsePort('70000') === null && parsePort('3001') === 3001);
  await withServer({ analyze: async () => ({ verdict: 'AMAN', score: 0, evidence: [], inputType: 'message', examiners: [] }), recordCheck: () => { throw new Error('disk full'); }, getStats: () => ({ totalChecks: 0, scamChecks: 0 }) }, async (base) => {
    const nullBody = await fetch(`${base}/api/check`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'null' });
    check('null JSON body returns 400', nullBody.status === 400);
    const okDespiteStore = await fetch(`${base}/api/check`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input: 'hello' }) });
    check('storage failure does not fail the check', okDespiteStore.status === 200);
    check('security headers present', (okDespiteStore.headers.get('content-security-policy') || '').includes("frame-ancestors 'none'")
      && okDespiteStore.headers.get('referrer-policy') === 'no-referrer');
    const head = await fetch(`${base}/`, { method: 'HEAD' });
    check('HEAD has headers and no body', head.status === 200 && (await head.text()) === '');
    const oversized = await fetch(`${base}/api/check`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input: 'x'.repeat(70 * 1024) }) });
    check('oversized body returns 413 without hanging', oversized.status === 413);
  });
  await withServer({ rateLimit: 2, analyze: async () => ({ verdict: 'AMAN', score: 0, evidence: [], inputType: 'message', examiners: [] }), recordCheck: () => {}, getStats: () => ({}) }, async (base) => {
    const post = () => fetch(`${base}/api/check`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input: 'hello' }) });
    await post(); await post();
    check('rate limit returns 429', (await post()).status === 429);
  });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  await withServer({ maxActiveChecks: 1, analyze: async () => { await gate; return { verdict: 'AMAN', score: 0, evidence: [], inputType: 'message', examiners: [] }; }, recordCheck: () => {}, getStats: () => ({}) }, async (base) => {
    const post = () => fetch(`${base}/api/check`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input: 'hello' }) });
    const first = post();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const second = await post();
    check('concurrency limit returns 503', second.status === 503);
    release();
    check('first check completes after release', (await first).status === 200);
  });

  const badPort = spawnSync(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url).pathname,
    env: { ...process.env, PORT: 'not-a-port' },
    encoding: 'utf8',
    timeout: 5000,
  });
  check('invalid PORT exits with a clear message', badPort.status === 1 && /Invalid PORT/.test(badPort.stderr));
  await withServer({ getStats: () => ({ totalChecks: 0, scamChecks: 0 }) }, async (base) => {
    const { port } = new URL(base);
    const response = await new Promise((resolve, reject) => {
      const socket = connect(Number(port), '127.0.0.1', () => {
        socket.end('GET /api/stats HTTP/1.1\r\nHost: [::1\r\nConnection: close\r\n\r\n');
      });
      let data = '';
      socket.on('data', (chunk) => { data += chunk; });
      socket.on('end', () => resolve(data));
      socket.on('error', reject);
    });
    check('malformed Host header does not crash the server', /^HTTP\/1\.1 (200|400)/.test(response));
  });

  // Telegram bot
  const sent = [];
  await bot.handleMessage(
    { caption: '/cek https://binance.top/', chat: { id: 1, type: 'private' }, message_id: 7, from: {} },
    { send: async (payload) => sent.push(payload) },
  );
  check('bot reads photo captions', sent.length === 1 && /sinyal risiko tinggi/.test(sent[0].text));
  const reply = bot.compactReply({
    verdict: 'SCAM', score: 90,
    evidence: [
      { level: 'info', text: 'info one' }, { level: 'danger', text: 'danger one' },
      { level: 'warning', text: 'warning one' }, { level: 'danger', text: 'danger two' },
    ],
  });
  check('bot reply prioritizes danger, max 3, heuristic wording',
    reply.indexOf('danger one') < reply.indexOf('warning one') && !reply.includes('info one')
    && reply.includes('sinyal risiko tinggi') && reply.includes('bukan vonis mutlak'));
  let handled = 0;
  const offset = await bot.processUpdates(
    [{ update_id: 10, edited_message: { text: 'hi' } }, { update_id: 11, message: { text: 'yo' } }],
    0,
    async () => { handled += 1; },
  );
  check('edited messages handled and offset advances', handled === 2 && offset === 12);
  let failedOffset = 0;
  try {
    failedOffset = await bot.processUpdates([{ update_id: 20, message: { text: 'boom' } }], 5, async () => { throw new Error('nope'); });
  } catch { /* expected */ }
  check('offset does not advance past a failed handler', failedOffset === 0);

  return { passed, total };
}
