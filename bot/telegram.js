'use strict';

const { analyze } = require('../lib/council');
const { extractUrls } = require('../lib/urlcheck');
const { readJsonLimited } = require('../lib/httpjson');

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const API_URL = TOKEN ? `https://api.telegram.org/bot${TOKEN}` : '';
const MAX_INPUT_LENGTH = 10_000;
const LEVEL_ORDER = { danger: 0, warning: 1, info: 2, positive: 3 };

async function telegram(method, payload) {
  const response = await fetch(`${API_URL}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(35_000),
  });
  const data = await readJsonLimited(response);
  if (!response.ok || !data.ok) throw new Error(`Telegram ${method} failed`);
  return data.result;
}

function topEvidence(result, limit = 3) {
  return [...(result.evidence || [])]
    .sort((a, b) => (LEVEL_ORDER[a.level] ?? 2) - (LEVEL_ORDER[b.level] ?? 2))
    .slice(0, limit)
    .map((item) => `• ${item.text}`)
    .join('\n');
}

function compactReply(result) {
  const heading = result.verdict === 'SCAM'
    ? `TAMENG: sinyal risiko tinggi (skor heuristik ${result.score}/100)`
    : `TAMENG: ${result.verdict} · skor heuristik ${result.score}/100`;
  return `${heading}\n${topEvidence(result)}\n\nSkor ini heuristik, bukan vonis mutlak. AMAN bukan jaminan aman; jangan transfer atau kirim frasa pemulihan berdasarkan hasil ini.`.slice(0, 3800);
}

function messageText(message) {
  return message?.text || message?.caption || '';
}

function hasLinkOrAddress(text) {
  return extractUrls(text).length > 0 || /\b0x[a-fA-F0-9]{40}\b/.test(text);
}

async function handleMessage(message, deps = {}) {
  const analyzeInput = deps.analyze || analyze;
  const send = deps.send || ((payload) => telegram('sendMessage', payload));
  const rawText = messageText(message);
  if (!rawText || message.from?.is_bot) return;
  const trimmed = rawText.trim().slice(0, MAX_INPUT_LENGTH);
  const command = trimmed.match(/^\/cek(?:@[a-z0-9_]+)?(?:\s+([\s\S]+))?$/i);
  if (command) {
    const input = (command[1] || '').trim().slice(0, MAX_INPUT_LENGTH);
    if (!input) {
      await send({
        chat_id: message.chat.id,
        reply_to_message_id: message.message_id,
        text: 'Send /cek followed by a link, BNB Chain address, or suspicious message.',
      });
      return;
    }
    const result = await analyzeInput(input);
    await send({
      chat_id: message.chat.id,
      reply_to_message_id: message.message_id,
      text: compactReply(result),
      disable_web_page_preview: true,
    });
    return;
  }

  if (message.chat.type !== 'private' && hasLinkOrAddress(trimmed)) {
    const result = await analyzeInput(trimmed);
    if (result.verdict === 'SCAM') {
      await send({
        chat_id: message.chat.id,
        reply_to_message_id: message.message_id,
        text: `⚠️ TAMENG menemukan sinyal risiko tinggi (skor heuristik ${result.score}/100), bukan vonis mutlak.\n${topEvidence(result)}\nMinta admin grup memverifikasi sebelum berinteraksi. Jangan transfer atau kirim frasa pemulihan berdasarkan hasil ini.`,
        disable_web_page_preview: true,
      });
    }
  }
}

// Advance the offset only after a handler succeeds, so a failed update is
// retried instead of being silently dropped.
async function processUpdates(updates, offset, handler = handleMessage) {
  let nextOffset = offset;
  for (const update of updates) {
    await handler(update.message || update.edited_message);
    nextOffset = update.update_id + 1;
  }
  return nextOffset;
}

async function main() {
  if (!TOKEN) {
    console.error('Set TELEGRAM_BOT_TOKEN to enable the optional Telegram bot.');
    process.exitCode = 1;
    return;
  }

  console.log('TAMENG Telegram bot is polling.');
  let offset = 0;
  while (true) {
    try {
      const updates = await telegram('getUpdates', {
        offset,
        timeout: 25,
        allowed_updates: ['message', 'edited_message'],
      });
      offset = await processUpdates(updates, offset);
    } catch (error) {
      console.error('Telegram polling error:', error.message);
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
}

if (require.main === module) main();

module.exports = { compactReply, handleMessage, hasLinkOrAddress, messageText, processUpdates, topEvidence };
