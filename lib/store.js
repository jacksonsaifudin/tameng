'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { redactSensitive } = require('./redact');

const DATA_DIR = path.join(__dirname, '..', 'data');
const CHECKS_FILE = path.join(DATA_DIR, 'checks.json');
const MAX_ENTRIES = 1000;

function checksFile(options = {}) {
  return options.file || CHECKS_FILE;
}

function readChecks(options = {}) {
  const file = checksFile(options);
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('Checks file is not a list');
    return parsed;
  } catch {
    // Keep the unreadable file instead of silently overwriting it.
    let backup = `${file}.corrupt`;
    if (fs.existsSync(backup)) backup = `${file}.corrupt-${Date.now()}`;
    try {
      fs.renameSync(file, backup);
    } catch {
      // If the backup cannot be made, still avoid crashing the checker.
    }
    return [];
  }
}

function recordCheck({ input, verdict, score, inputType }, options = {}) {
  const file = checksFile(options);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const checks = readChecks(options);
  checks.push({
    timestamp: new Date().toISOString(),
    type: inputType,
    verdict,
    score,
    summary: redactSensitive(input).replace(/\s+/g, ' ').slice(0, 240),
  });
  const trimmed = checks.slice(-MAX_ENTRIES);
  const temporaryFile = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(temporaryFile, `${JSON.stringify(trimmed, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temporaryFile, file);
}

function getStats(options = {}) {
  const checks = readChecks(options);
  return {
    totalChecks: checks.length,
    scamChecks: checks.filter((check) => check.verdict === 'SCAM').length,
  };
}

module.exports = { MAX_ENTRIES, getStats, readChecks, recordCheck, redactSensitive };
