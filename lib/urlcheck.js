'use strict';

const { domainToASCII } = require('node:url');

const SHORTENERS = new Set([
  'bit.ly', 'buff.ly', 'cutt.ly', 'is.gd', 'lnkd.in', 'rebrand.ly', 'shorturl.at',
  't.co', 'tiny.cc', 'tinyurl.com', 'rb.gy',
]);
const SUSPICIOUS_TLDS = new Set(['.click', '.country', '.gq', '.icu', '.link', '.live', '.monster', '.rest', '.top', '.work', '.zip']);
const BRANDS = ['apple', 'binance', 'coinbase', 'discord', 'google', 'ledger', 'metamask', 'microsoft', 'opensea', 'paypal', 'telegram', 'trustwallet'];
const PHISHING_WORDS = new Set(['airdrop', 'claim', 'connect', 'login', 'reward', 'secure', 'seed', 'verify', 'wallet']);
const EXECUTABLE_EXTENSIONS = new Set(['.apk', '.bat', '.dmg', '.exe', '.hta', '.iso', '.js', '.msi', '.scr', '.zip']);

function editDistance(left, right) {
  const row = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= right.length; j += 1) {
      const above = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (left[i - 1] === right[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[right.length];
}

function parseUrl(value) {
  const trimmed = value.trim();
  const candidate = /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    return parsed;
  } catch {
    return null;
  }
}

function extractUrls(text) {
  const matches = text.match(/(?:https?:\/\/|www\.)[^\s<>"']+|\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|net|org|io|co|app|xyz|site|online|info|me|dev|finance|click|top|link|live|work|icu)\b(?:\/[^\s<>"']*)?/gi) || [];
  return [...new Set(matches.map((item) => item.replace(/[),.!?;:]+$/, '')))];
}

function checkUrl(value) {
  const parsed = parseUrl(value);
  if (!parsed) {
    return { score: 55, evidence: [{ level: 'warning', text: 'The link could not be parsed as a valid web address.' }] };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  const asciiHost = domainToASCII(hostname).toLowerCase();
  const labels = asciiHost.split('.');
  const registrableLabel = labels.length > 1 ? labels.at(-2) : labels[0];
  const evidence = [];
  let score = 0;
  const add = (points, level, text) => {
    score += points;
    evidence.push({ level, text });
  };

  if (hostname !== asciiHost || labels.some((label) => label.startsWith('xn--'))) {
    add(35, 'warning', 'The hostname contains internationalized or punycode characters that can resemble other domains.');
  }

  const suspiciousBrand = BRANDS.find((brand) => {
    if (registrableLabel === brand) return false;
    if (registrableLabel.includes(brand)) return true;
    return editDistance(registrableLabel, brand) <= (brand.length > 6 ? 2 : 1);
  });
  if (suspiciousBrand) {
    add(55, 'danger', `The domain name looks similar to ${suspiciousBrand}, but is not its exact domain.`);
  }

  if (SHORTENERS.has(asciiHost)) {
    add(35, 'warning', 'This is a URL shortener, so the final destination is not visible here.');
  }

  const tld = `.${labels.at(-1)}`;
  if (SUSPICIOUS_TLDS.has(tld)) {
    add(18, 'warning', `The link uses the less common ${tld} top-level domain.`);
  }

  const pathAndQuery = `${parsed.pathname} ${parsed.search} ${parsed.hash}`.toLowerCase();
  const foundKeywords = [...PHISHING_WORDS].filter((word) => new RegExp(`(?:^|[^a-z])${word}(?:$|[^a-z])`, 'i').test(pathAndQuery));
  if (foundKeywords.length) {
    add(Math.min(24, foundKeywords.length * 12), foundKeywords.length > 1 ? 'warning' : 'info', `The URL path or query contains phishing-related term${foundKeywords.length > 1 ? 's' : ''}: ${foundKeywords.join(', ')}.`);
  }

  const extension = pathAndQuery.split(/[?#\s]/, 1)[0].slice(pathAndQuery.split(/[?#\s]/, 1)[0].lastIndexOf('.')).toLowerCase();
  if (EXECUTABLE_EXTENSIONS.has(extension)) {
    add(35, 'danger', `The link appears to point to a downloadable ${extension} file.`);
  }

  if (parsed.protocol !== 'https:' && /login|verify|wallet|account|signin|sign-in/i.test(pathAndQuery)) {
    add(40, 'danger', 'A login- or account-related path is served without HTTPS encryption.');
  } else if (parsed.protocol !== 'https:') {
    add(8, 'warning', 'The link does not use HTTPS encryption.');
  }

  if (evidence.length === 0) {
    evidence.push({ level: 'positive', text: 'No suspicious URL signals were found by the local checks.' });
  }
  return { score: Math.min(100, score), evidence, url: parsed.href, hostname: asciiHost };
}

module.exports = { checkUrl, editDistance, extractUrls, parseUrl };
