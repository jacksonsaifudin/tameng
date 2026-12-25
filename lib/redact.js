'use strict';

const MNEMONIC_LENGTHS = new Set([12, 15, 18, 21, 24]);
const SECRET_LABEL = '(?:seed\\s*phrase|recovery\\s*phrase|mnemonic|frasa\\s+pemulihan|private\\s*key|secret\\s*key|kunci\\s+privat|kata\\s+sandi(?:\\s+dompet)?|password|sandi)';

const STOPWORDS = new Set(['the', 'and', 'is', 'are', 'you', 'your', 'this', 'that', 'with', 'for', 'dan', 'yang', 'ini', 'itu', 'kamu', 'anda', 'untuk', 'dari', 'akan', 'tidak', 'jangan']);

function redactMnemonicRuns(text) {
  return text.replace(/\b[a-z]{2,}(?:[\s,]+[a-z]{2,})+\b/gi, (run) => {
    const tokens = [...run.matchAll(/[a-z]{2,}/gi)].map((match) => ({
      word: match[0].toLowerCase(),
      start: match.index,
      end: match.index + match[0].length,
    }));
    // A recovery phrase may sit inside a longer sentence; look for a window
    // of a valid phrase length with no ordinary stopwords, or comma-separated.
    for (const length of [24, 21, 18, 15, 12]) {
      for (let start = 0; start + length <= tokens.length; start += 1) {
        const window = tokens.slice(start, start + length);
        const slice = run.slice(window[0].start, window.at(-1).end);
        const commaSeparated = (slice.match(/,/g) || []).length >= length - 2;
        if (commaSeparated || window.every(({ word }) => !STOPWORDS.has(word))) {
          return `${run.slice(0, window[0].start)}[REDACTED RECOVERY PHRASE]${run.slice(window.at(-1).end)}`;
        }
      }
    }
    return run;
  });
}

function redactSensitive(input) {
  let text = String(input ?? '');
  // A labelled secret runs to the end of its sentence or line.
  text = text.replace(new RegExp(`\\b(${SECRET_LABEL})\\b\\s*(?:is|adalah|:|=)?\\s*[^\\n.!?]*`, 'gi'), (match, label) => {
    // Keep short educational mentions such as "never share your seed phrase"
    // readable when nothing follows the label.
    const rest = match.slice(label.length).replace(/^\s*(?:is|adalah|:|=)?\s*/i, '');
    return rest ? `${label} [REDACTED]` : match;
  });
  text = text.replace(/\b(?:0x)?[a-fA-F0-9]{64}\b/g, '[REDACTED PRIVATE KEY]');
  text = redactMnemonicRuns(text);
  return text;
}

function isBareSecret(input) {
  const text = String(input ?? '').trim();
  if (/^(?:0x)?[a-fA-F0-9]{64}$/.test(text)) return true;
  const words = text.split(/[\s,]+/).filter(Boolean);
  return MNEMONIC_LENGTHS.has(words.length) && words.every((word) => /^[a-z]{2,}$/.test(word));
}

module.exports = { isBareSecret, redactSensitive };
