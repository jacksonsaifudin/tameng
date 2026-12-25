'use strict';

const { domainToASCII } = require('node:url');
const { isIP } = require('node:net');

const SHORTENERS = new Set([
  'bit.ly', 'buff.ly', 'cutt.ly', 'is.gd', 'lnkd.in', 'rebrand.ly', 'shorturl.at',
  't.co', 'tiny.cc', 'tinyurl.com', 'rb.gy',
]);
const SUSPICIOUS_TLDS = new Set(['.click', '.country', '.gq', '.icu', '.link', '.live', '.monster', '.rest', '.top', '.work', '.zip']);
const OFFICIAL_DOMAINS = {
  apple: ['apple.com'],
  binance: ['binance.com'],
  coinbase: ['coinbase.com'],
  discord: ['discord.com'],
  google: ['google.com'],
  ledger: ['ledger.com'],
  metamask: ['metamask.io'],
  microsoft: ['microsoft.com'],
  opensea: ['opensea.io'],
  paypal: ['paypal.com'],
  telegram: ['telegram.org'],
  trustwallet: ['trustwallet.com'],
};
const BRANDS = Object.keys(OFFICIAL_DOMAINS);
const COMMON_WORDS = new Set(['pineapple', 'discard', 'apples', 'googles', 'ledgers', 'discords']);
const PHISHING_WORDS = new Set(['airdrop', 'claim', 'connect', 'login', 'reward', 'secure', 'seed', 'verify', 'wallet']);
const EXECUTABLE_EXTENSIONS = new Set(['.apk', '.bat', '.dmg', '.exe', '.hta', '.iso', '.js', '.msi', '.scr', '.zip']);
const DANGEROUS_SCHEMES = new Set(['javascript:', 'data:', 'vbscript:', 'file:']);
const KNOWN_TLDS = [
  'com', 'net', 'org', 'io', 'co', 'app', 'xyz', 'site', 'online', 'info', 'me', 'dev',
  'finance', 'click', 'top', 'link', 'live', 'work', 'icu', 'ai', 'id', 'shop', 'gq',
  'zip', 'monster', 'rest', 'country', 'store', 'tech', 'fun', 'pro', 'vip', 'cc', 'tv',
  'gg', 'ly', 'to', 'su', 'ru', 'cn', 'biz', 'club', 'space', 'website', 'host', 'page',
  'world', 'today', 'life', 'digital', 'network', 'systems', 'solutions', 'agency',
  'capital', 'exchange', 'market', 'trade', 'trading', 'crypto', 'token', 'wallet',
  'support', 'help', 'center', 'zone', 'best', 'one', 'run', 'win', 'bet', 'casino',
  'loan', 'money', 'cash', 'pay', 'bank', 'secure', 'security', 'login', 'account',
];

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
  const trimmed = String(value).trim();
  const scheme = trimmed.match(/^([a-z][a-z\d+.-]*):/i);
  if (scheme && !/^https?$/i.test(scheme[1]) && !scheme[1].includes('.')) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.replace(/^\[|\]$/g, '');
    if (!host || (!host.includes('.') && !isIP(host))) return null;
    return parsed;
  } catch {
    return null;
  }
}

function normalizeUrl(value) {
  const parsed = parseUrl(value);
  if (!parsed) return String(value).trim().toLowerCase();
  parsed.hostname = parsed.hostname.toLowerCase();
  return parsed.href;
}

function extractUrls(text) {
  const tlds = KNOWN_TLDS.join('|');
  const pattern = new RegExp(
    `(?:javascript|data|vbscript|file):[^\\s<>"']+`
    + `|(?:https?:\\/\\/|www\\.)[^\\s<>"']+`
    + `|\\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(?:${tlds})\\b(?:\\/[^\\s<>"']*)?`,
    'gi',
  );
  const matches = String(text).match(pattern) || [];
  const seen = new Set();
  const urls = [];
  for (const match of matches) {
    const cleaned = match.replace(/[),.!?;:'"]+$/, '');
    const key = normalizeUrl(cleaned);
    if (seen.has(key)) continue;
    seen.add(key);
    urls.push(cleaned);
  }
  return urls;
}

function isOfficialHost(hostname) {
  return Object.values(OFFICIAL_DOMAINS).flat()
    .some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
}

function brandSignal(hostname, labels, userinfo) {
  if (isOfficialHost(hostname)) return null;
  const registrable = labels.length > 1 ? labels.at(-2) : labels[0];
  const subdomainLabels = labels.slice(0, -2);

  for (const brand of BRANDS) {
    if (userinfo && (userinfo.includes(brand) || OFFICIAL_DOMAINS[brand].some((d) => userinfo.includes(d)))) {
      return { brand, points: 70, text: `The link hides the real destination behind “${brand}” in the part before the @ sign. The actual site is ${hostname}, not ${brand}.` };
    }
    if (subdomainLabels.some((label) => label === brand || label.split('-').includes(brand))) {
      return { brand, points: 70, text: `“${brand}” appears only as a subdomain label; the actual site is ${hostname}, not the official ${brand} domain.` };
    }
    if (registrable === brand) {
      return { brand, points: 65, text: `The domain uses the ${brand} name with a different ending (${hostname}); it is not the official ${brand} domain.` };
    }
    const tokens = registrable.split('-');
    if (tokens.includes(brand)
      || (registrable.startsWith(brand) && registrable.length > brand.length && !COMMON_WORDS.has(registrable))) {
      return { brand, points: 60, text: `The domain name borrows the ${brand} name (${hostname}) but is not the official ${brand} domain.` };
    }
    if (!COMMON_WORDS.has(registrable)
      && Math.abs(registrable.length - brand.length) <= 2
      && editDistance(registrable, brand) <= (brand.length > 6 ? 2 : 1)) {
      return { brand, points: 55, text: `The domain name looks similar to ${brand}, but is not its exact domain.` };
    }
  }
  return null;
}

function checkUrl(value) {
  const trimmed = String(value).trim();
  const schemeMatch = trimmed.match(/^([a-z][a-z\d+.-]*):/i);
  if (schemeMatch && DANGEROUS_SCHEMES.has(`${schemeMatch[1].toLowerCase()}:`)) {
    return {
      score: 90,
      evidence: [{ level: 'danger', text: `This is a ${schemeMatch[1].toLowerCase()}: link, not a normal web address. It can run code or hide content; do not open it.` }],
      url: trimmed,
      hostname: '',
    };
  }

  const parsed = parseUrl(trimmed);
  if (!parsed) {
    return { score: 55, evidence: [{ level: 'warning', text: 'The link could not be parsed as a valid web address.' }] };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  const asciiHost = domainToASCII(hostname).toLowerCase();
  const labels = asciiHost.split('.');
  const evidence = [];
  let score = 0;
  const add = (points, level, text) => {
    score += points;
    evidence.push({ level, text });
  };

  if (hostname !== asciiHost || labels.some((label) => label.startsWith('xn--'))) {
    add(35, 'warning', 'The hostname contains internationalized or punycode characters that can resemble other domains.');
  }

  let userinfo = '';
  try {
    userinfo = decodeURIComponent(`${parsed.username} ${parsed.password}`).toLowerCase();
  } catch {
    userinfo = `${parsed.username} ${parsed.password}`.toLowerCase();
  }
  const brand = brandSignal(asciiHost, labels, userinfo.trim());
  if (brand) add(brand.points, 'danger', brand.text);
  else if (parsed.username || parsed.password) {
    add(40, 'warning', 'The link contains a username before the @ sign, which can disguise the real destination.');
  }

  if ([...SHORTENERS].some((shortener) => asciiHost === shortener || asciiHost.endsWith(`.${shortener}`))) {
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

  const pathOnly = parsed.pathname.toLowerCase();
  const extension = pathOnly.includes('.') ? pathOnly.slice(pathOnly.lastIndexOf('.')) : '';
  const hostExtensionLabel = labels.slice(0, -1).find((label) => EXECUTABLE_EXTENSIONS.has(`.${label}`));
  if (EXECUTABLE_EXTENSIONS.has(extension)) {
    add(35, 'danger', `The link appears to point to a downloadable ${extension} file.`);
  } else if (hostExtensionLabel) {
    add(35, 'danger', `The hostname contains “.${hostExtensionLabel}”, which can disguise a downloadable file as a website name.`);
  }

  const loginLike = /login|verify|wallet|account|signin|sign-in|masuk|verifikasi/i.test(pathAndQuery);
  if (isIP(hostname)) {
    add(loginLike ? 70 : 35, loginLike ? 'danger' : 'warning',
      loginLike
        ? 'A login- or account-related page is served from a raw IP address instead of a named website.'
        : 'The link uses a raw IP address instead of a named website, so the operator is hard to verify.');
  }

  if (parsed.protocol !== 'https:' && loginLike) {
    add(40, 'danger', 'A login- or account-related path is served without HTTPS encryption.');
  } else if (parsed.protocol !== 'https:') {
    add(8, 'warning', 'The link does not use HTTPS encryption.');
  }

  if (evidence.length === 0) {
    evidence.push({ level: 'positive', text: 'No suspicious URL signals were found by the local checks.' });
  }
  return { score: Math.min(100, score), evidence, url: parsed.href, hostname: asciiHost };
}

module.exports = { checkUrl, editDistance, extractUrls, normalizeUrl, parseUrl };
