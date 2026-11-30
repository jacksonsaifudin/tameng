'use strict';

const { extractUrls } = require('./urlcheck');

const PATTERNS = [
  { regex: /\b(double|triple|multiply|2x|3x)\b.{0,35}\b(money|crypto|coins?|bnb|eth|bitcoin|investment|funds?)\b|\b(send|transfer)\b.{0,30}\b(get|receive)\b.{0,15}\b(double|triple|2x|3x)\b/i, points: 75, level: 'danger', text: 'The message promises unusually large or multiplied returns for sending money or crypto.' },
  { regex: /\b(seed phrase|recovery phrase|private key|secret key)\b.{0,45}\b(send|share|reply|provide|enter|paste|give|reveal)\b|\b(send|share|reply|provide|enter|paste|give|reveal)\b.{0,45}\b(seed phrase|recovery phrase|private key|secret key)\b/i, points: 100, level: 'danger', text: 'The message asks someone to disclose a seed phrase or private key. Never share these secrets.' },
  { regex: /\b(admin|moderator|support|staff|official)\b.{0,35}\b(dm|message|contact|verify|send|share)\b|\b(dm|message|contact)\b.{0,25}\b(admin|moderator|support|staff)\b/i, points: 38, level: 'warning', text: 'The message uses an administrator or support identity to direct someone to take action.' },
  { regex: /\b(you('ve| have)? won|winner|free giveaway|claim your prize|congratulations.{0,20}won|exclusive airdrop)\b/i, points: 55, level: 'warning', text: 'The message makes an unsolicited prize, giveaway, or airdrop claim.' },
  { regex: /\b(act now|immediately|within \d+ (minutes?|hours?)|last chance|limited time|urgent|expires? today)\b/i, points: 35, level: 'warning', text: 'The message uses urgency or a deadline to pressure the reader.' },
];

function checkMessage(text) {
  let score = 0;
  const evidence = [];
  for (const pattern of PATTERNS) {
    if (pattern.regex.test(text)) {
      score = Math.max(score, pattern.points);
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
  return { score, evidence, urls };
}

module.exports = { checkMessage };
