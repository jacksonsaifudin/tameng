'use strict';

function getModels() {
  const configured = (process.env.AI_MODELS || process.env.AI_MODEL || 'gpt-4o-mini')
    .split(',').map((model) => model.trim()).filter(Boolean);
  return configured.slice(0, 3);
}

function redactForModel(input) {
  return input
    .replace(/\b0x[a-fA-F0-9]{64}\b/g, '[REDACTED PRIVATE KEY]')
    .replace(/\b(seed phrase|recovery phrase|mnemonic)\b[^.!?\n]*/gi, '$1 [REDACTED]');
}

async function getOpinions(input, fetchImpl = fetch) {
  const baseUrl = process.env.AI_BASE_URL;
  const apiKey = process.env.AI_API_KEY;
  if (!baseUrl || !apiKey) return [];

  const endpoint = /\/chat\/completions\/?$/.test(baseUrl)
    ? baseUrl
    : `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const safeInput = redactForModel(input).slice(0, 8000);
  return Promise.all(getModels().map(async (model) => {
    try {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          temperature: 0,
          max_tokens: 160,
          messages: [
            { role: 'system', content: 'You are one independent fraud-risk reviewer. Identify only evidence visible in the supplied text. Do not say a wallet or link is safe based on missing data. Reply in at most two short sentences.' },
            { role: 'user', content: `Review this potentially suspicious community message, link, or address. The final decision is made by human moderators.\n\n${safeInput}` },
          ],
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) return { model, opinion: `AI reviewer unavailable (HTTP ${response.status}).` };
      const payload = await response.json();
      const opinion = payload.choices?.[0]?.message?.content;
      return { model, opinion: typeof opinion === 'string' ? opinion.trim().slice(0, 500) : 'AI reviewer returned no opinion.' };
    } catch {
      return { model, opinion: 'AI reviewer unavailable.' };
    }
  }));
}

module.exports = { getOpinions };
