'use strict';

const urlcheck = require('./urlcheck');
const { ADDRESS_PATTERN, checkAddress } = require('./chaincheck');
const { checkMessage, combineScores } = require('./msgcheck');
const { getOpinions } = require('./aicouncil');
const { isBareSecret } = require('./redact');

const MAX_URLS = 10;
const MAX_ADDRESSES = 3;
const MAX_EVIDENCE = 30;
const LEVEL_ORDER = { danger: 0, warning: 1, info: 2, positive: 3 };

function verdictFor(score) {
  if (score >= 65) return 'SCAM';
  if (score >= 35) return 'WASPADA';
  return 'AMAN';
}

function looksLikeUrl(input) {
  const text = input.trim();
  if (/\s/.test(text)) return false;
  return /^(?:https?:\/\/|www\.|javascript:|data:|vbscript:|file:)/i.test(text)
    || /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/:?#]|$)/i.test(text);
}

function capEvidence(evidence) {
  return [...evidence]
    .sort((a, b) => (LEVEL_ORDER[a.level] ?? 2) - (LEVEL_ORDER[b.level] ?? 2))
    .slice(0, MAX_EVIDENCE);
}

async function analyze(input, options = {}) {
  const text = String(input).trim();
  const evidence = [];
  const examiners = [];
  let inputType;
  let score;

  if (isBareSecret(text)) {
    inputType = 'secret';
    score = 95;
    const item = {
      level: 'danger',
      text: 'This looks like a private key or recovery phrase. Do not share it with anyone, do not paste it into websites or chats, and move funds to a new wallet if it has been exposed.',
    };
    evidence.push({ ...item, source: 'Secret check' });
    examiners.push({ name: 'Secret check', score, evidence: [item] });
  } else if (ADDRESS_PATTERN.test(text) || /^0x[a-fA-F0-9]{0,40}$/.test(text)) {
    inputType = 'address';
    const chain = await (options.chainCheck || checkAddress)(text, options.chainOptions);
    score = chain.score;
    evidence.push(...chain.evidence.map((item) => ({ ...item, source: 'BSC chain check' })));
    examiners.push({ name: 'BSC chain check', score: chain.score, evidence: chain.evidence });
  } else if (looksLikeUrl(text)) {
    inputType = 'url';
    const result = urlcheck.checkUrl(text);
    score = result.score;
    evidence.push(...result.evidence.map((item) => ({ ...item, source: 'URL check' })));
    examiners.push({ name: 'URL check', score: result.score, evidence: result.evidence });
  } else {
    inputType = 'message';
    const message = checkMessage(text);
    examiners.push({ name: 'Message check', score: message.score, evidence: message.evidence });
    evidence.push(...message.evidence.map((item) => ({ ...item, source: 'Message check' })));
    const componentScores = [message.score];

    const urls = message.urls.slice(0, MAX_URLS);
    if (urls.length) {
      const linkResults = urls.map((url) => ({ url, result: urlcheck.checkUrl(url) }));
      const linkScore = Math.max(...linkResults.map(({ result }) => result.score));
      componentScores.push(linkScore);
      examiners.push({
        name: 'URL check',
        score: linkScore,
        evidence: capEvidence(linkResults.flatMap(({ url, result }) => result.evidence.map((item) => ({ ...item, url })))),
      });
      for (const { url, result } of linkResults) {
        evidence.push(...result.evidence.map((item) => ({ ...item, source: 'URL check', url })));
      }
    }

    const addresses = [...new Set(text.match(/\b0x[a-fA-F0-9]{40}\b/g) || [])].slice(0, MAX_ADDRESSES);
    if (addresses.length) {
      const chainCheck = options.chainCheck || checkAddress;
      const chainResults = [];
      for (const address of addresses) {
        // Sequential on purpose: a message should not fan out into many RPC calls.
        chainResults.push({ address, result: await chainCheck(address, options.chainOptions) });
      }
      const chainScore = Math.max(...chainResults.map(({ result }) => result.score));
      componentScores.push(chainScore);
      examiners.push({
        name: 'BSC chain check',
        score: chainScore,
        evidence: capEvidence(chainResults.flatMap(({ address, result }) => result.evidence.map((item) => ({ ...item, address })))),
      });
      for (const { address, result } of chainResults) {
        evidence.push(...result.evidence.map((item) => ({ ...item, source: 'BSC chain check', address })));
      }
    }

    score = combineScores(componentScores);
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const result = {
    verdict: verdictFor(score),
    score,
    evidence: capEvidence(evidence),
    inputType,
    examiners,
  };

  const opinions = await (options.getOpinions || getOpinions)(text, options.fetch);
  if (opinions.length) {
    // AI opinions stay separate from the factual evidence list.
    result.aiOpinions = opinions.map((item) => ({
      label: 'AI opinion (not verified evidence)',
      ...item,
    }));
  }
  return result;
}

module.exports = { MAX_ADDRESSES, MAX_EVIDENCE, MAX_URLS, analyze, capEvidence, looksLikeUrl, verdictFor };
