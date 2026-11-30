'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const CHECKS_FILE = path.join(DATA_DIR, 'checks.json');

function readChecks() {
  try {
    const parsed = JSON.parse(fs.readFileSync(CHECKS_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function redactSensitive(input) {
  return input
    .replace(/\b0x[a-fA-F0-9]{64}\b/g, '[REDACTED PRIVATE KEY]')
    .replace(/\b(seed phrase|recovery phrase|mnemonic)\b[^.!?\n]*/gi, '$1 [REDACTED]')
    .replace(/\b(private key|secret key|password)\b\s*(?:is|:|=)?\s*[^\s,;.!?]+/gi, '$1 [REDACTED]')
    .replace(/\b(?:[a-z]{2,}\s+){11,23}[a-z]{2,}\b/gi, '[POSSIBLE RECOVERY PHRASE REDACTED]');
}

function recordCheck({ input, verdict, score, inputType }) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const checks = readChecks();
  checks.push({
    timestamp: new Date().toISOString(),
    type: inputType,
    verdict,
    score,
    summary: redactSensitive(input).replace(/\s+/g, ' ').slice(0, 240),
  });
  const temporaryFile = `${CHECKS_FILE}.tmp`;
  fs.writeFileSync(temporaryFile, `${JSON.stringify(checks, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temporaryFile, CHECKS_FILE);
}

function getStats() {
  const checks = readChecks();
  return {
    totalChecks: checks.length,
    scamChecks: checks.filter((check) => check.verdict === 'SCAM').length,
  };
}

module.exports = { getStats, recordCheck, redactSensitive };
