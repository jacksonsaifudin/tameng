'use strict';

const { analyze } = require('../lib/council');

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const API_URL = TOKEN ? `https://api.telegram.org/bot${TOKEN}` : '';
const LINK_OR_ADDRESS = /(?:https?:\/\/|www\.|\b[a-z\d-]+\.(?:com|net|org|io|co|app|xyz|site|online|info|me|dev|finance|click|top|link|live|work|icu)\b|\b0x[a-fA-F0-9]{40}\b)/i;

async function telegram(method, payload) {
  const response = await fetch(`${API_URL}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(35_000),
  });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(`Telegram ${method} failed`);
  return data.result;
}

function compactReply(result) {
  const topEvidence = result.evidence.slice(0, 2).map((item) => `• ${item.text}`).join('\n');
  return `TAMENG: ${result.verdict} · risk ${result.score}/100\n${topEvidence}\n\nUse human judgment before acting.`.slice(0, 3800);
}

async function handleMessage(message) {
  if (!message?.text || message.from?.is_bot) return;
  const trimmed = message.text.trim();
  const command = trimmed.match(/^\/cek(?:@[a-z0-9_]+)?(?:\s+([\s\S]+))?$/i);
  if (command) {
    const input = (command[1] || '').trim();
    if (!input) {
      await telegram('sendMessage', {
        chat_id: message.chat.id,
        reply_to_message_id: message.message_id,
        text: 'Send /cek followed by a link, BNB Chain address, or suspicious message.',
      });
      return;
    }
    const result = await analyze(input);
    await telegram('sendMessage', {
      chat_id: message.chat.id,
      reply_to_message_id: message.message_id,
      text: compactReply(result),
      disable_web_page_preview: true,
    });
    return;
  }

  if (message.chat.type !== 'private' && LINK_OR_ADDRESS.test(trimmed)) {
    const result = await analyze(trimmed);
    if (result.verdict === 'SCAM') {
      await telegram('sendMessage', {
        chat_id: message.chat.id,
        reply_to_message_id: message.message_id,
        text: `⚠️ TAMENG flagged this as SCAM (risk ${result.score}/100).\n${result.evidence.slice(0, 2).map((item) => `• ${item.text}`).join('\n')}\nPlease verify with a group admin before interacting.`,
        disable_web_page_preview: true,
      });
    }
  }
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
      const updates = await telegram('getUpdates', { offset, timeout: 25, allowed_updates: ['message'] });
      for (const update of updates) {
        offset = update.update_id + 1;
        try {
          await handleMessage(update.message);
        } catch (error) {
          console.error('Could not process a Telegram message:', error.message);
        }
      }
    } catch (error) {
      console.error('Telegram polling error:', error.message);
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
}

if (require.main === module) main();

module.exports = { compactReply, handleMessage };
