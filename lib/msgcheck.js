'use strict';

const { extractUrls } = require('./urlcheck');

const SECRET = '(?:seed phrase|recovery phrase|private key|secret key|frasa pemulihan|kata sandi dompet|kunci privat)';
const ASK = '(?:send|share|reply|provide|enter|paste|give|reveal|kirim|kirimkan|bagikan|berikan|masukkan|tuliskan|sebutkan)';

const PATTERNS = [
  {
    regex: new RegExp(`\\b${SECRET}\\b.{0,45}\\b${ASK}\\b|\\b${ASK}\\b.{0,45}\\b${SECRET}\\b`, 'i'),
    points: 100, level: 'danger',
    text: 'The message asks someone to disclose a seed phrase, recovery phrase, or private key. Never share these secrets with anyone.',
  },
  {
    regex: /\b(double|triple|multiply|2x|3x)\b.{0,35}\b(money|crypto|coins?|bnb|eth|bitcoin|investment|funds?)\b|\b(send|transfer)\b.{0,30}\b(get|receive)\b.{0,15}\b(double|triple|2x|3x)\b|\b(kirim|transfer)\b.{0,40}\b(kembali|balik|dapat|terima)\b.{0,25}\b(dua kali lipat|tiga kali lipat|2x|3x)\b|\b(dua kali lipat|tiga kali lipat)\b.{0,30}\b(kirim|transfer|modal|uang|bnb|eth|crypto|kripto)\b|\b(dijamin untung|untung (pasti|dijamin)|profit (pasti|dijamin)|jaminan untung|pasti untung)\b/i,
    points: 75, level: 'danger',
    text: 'The message promises unusually large, multiplied, or guaranteed returns for sending money or crypto.',
  },
  {
    regex: /\b(you('ve| have)? won|winner|free giveaway|claim your prize|congratulations.{0,20}won|exclusive airdrop)\b|\b(selamat\b.{0,30}\b(menang|terpilih|mendapatkan hadiah)|menang(kan)? hadiah|hadiah\b.{0,25}\bklaim|klaim (sekarang|hadiah|bonus)|giveaway gratis|airdrop gratis)\b/i,
    points: 55, level: 'warning',
    text: 'The message makes an unsolicited prize, giveaway, or airdrop claim.',
  },
  {
    regex: /\b(admin|moderator|support|staff|official)\b.{0,35}\b(dm|message|contact|verify|send|share|hubungi|kirim|verifikasi)\b|\b(dm|message|contact|hubungi)\b.{0,25}\b(admin|moderator|support|staff)\b/i,
    points: 38, level: 'warning',
    text: 'The message uses an administrator or support identity to direct someone to take action.',
  },
  {
    regex: /\b(act now|immediately|within \d+ (minutes?|hours?)|last chance|limited time|urgent|expires? today)\b|\b(segera|sekarang juga|buruan|terbatas|hari ini saja|dalam \d+ (menit|jam)|kesempatan terakhir|jangan sampai ketinggalan)\b/i,
    points: 35, level: 'warning',
    text: 'The message uses urgency or a deadline to pressure the reader.',
  },
];

function normalizeMessage(text) {
  let normalized = String(text)
    .replace(/[​-‍﻿]/g, '')
    .toLowerCase()
    .replace(/\bseedphrase\b/g, 'seed phrase')
    .replace(/\brecoveryphrase\b/g, 'recovery phrase')
    .replace(/\bprivatekey\b/g, 'private key')
    .replace(/\bfrasapemulihan\b/g, 'frasa pemulihan')
    .replace(/\bkatasandi\b/g, 'kata sandi')
    .replace(/\s+/g, ' ')
    .trim();

  // Educational warnings are the opposite of a request: remove those clauses
  // before pattern matching so "never send your seed phrase" stays clean,
  // while a separate real request elsewhere in the message still matches.
  normalized = normalized
    .replace(/\b(never|do not|don't|dont|jangan(?: pernah)?|tidak akan pernah|nggak akan pernah)\b[^.!?]{0,60}?\b(seed phrase|recovery phrase|private key|frasa pemulihan|kata sandi dompet|kunci privat)\b/g, ' ')
    .replace(/\b(admin|moderator|support|staff|kami)\b[^.!?]{0,30}?\b(never|will never|tidak akan pernah|nggak akan pernah)\b[^.!?]{0,60}?\b(seed phrase|recovery phrase|private key|frasa pemulihan|kata sandi dompet|kunci privat)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return normalized;
}

function combineScores(points) {
  const sorted = [...points].sort((a, b) => b - a);
  if (!sorted.length) return 0;
  const rest = sorted.slice(1).reduce((sum, value) => sum + value, 0);
  return Math.min(100, Math.round(sorted[0] + rest * 0.25));
}

function checkMessage(text) {
  const normalized = normalizeMessage(text);
  const matched = [];
  const evidence = [];
  for (const pattern of PATTERNS) {
    if (pattern.regex.test(normalized)) {
      matched.push(pattern.points);
      evidence.push({ level: pattern.level, text: pattern.text });
    }
  }

  const urls = extractUrls(text);
  if (urls.length) {
    evidence.push({ level: 'info', text: `${urls.length} link${urls.length === 1 ? '' : 's'} found in the message and checked separately.` });
  }
  if (evidence.length === 0) {
    evidence.push({ level: 'positive', text: 'No common scam-message patterns were found by the local checks.' });
  }
  return { score: combineScores(matched), evidence, urls };
}

module.exports = { checkMessage, combineScores, normalizeMessage };
