'use strict';

const urlcheck = require('./urlcheck');
const { ADDRESS_PATTERN, checkAddress } = require('./chaincheck');
const { checkMessage } = require('./msgcheck');
const { getOpinions } = require('./aicouncil');

function verdictFor(score) {
  if (score >= 65) return 'SCAM';
  if (score >= 35) return 'WASPADA';
  return 'AMAN';
}

function looksLikeUrl(input) {
  return /^\s*(?:https?:\/\/|www\.)/i.test(input) || /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/:?#]|$)/i.test(input.trim());
}

async function analyze(input, options = {}) {
  const text = input.trim();
  const evidence = [];
  const examiners = [];
  let inputType;
  let score;

  if (ADDRESS_PATTERN.test(text) || /^0x[a-fA-F0-9]{0,40}$/.test(text)) {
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
    const messageExaminer = { name: 'Message check', score: message.score, evidence: message.evidence };
    examiners.push(messageExaminer);
    evidence.push(...message.evidence.map((item) => ({ ...item, source: 'Message check' })));

    const linkResults = message.urls.map((url) => ({ url, result: urlcheck.checkUrl(url) }));
    if (linkResults.length) {
      const linkScore = Math.max(...linkResults.map(({ result }) => result.score));
      examiners.push({
        name: 'URL check',
        score: linkScore,
        evidence: linkResults.flatMap(({ url, result }) => result.evidence.map((item) => ({ ...item, url }))),
      });
      for (const { url, result } of linkResults) {
        evidence.push(...result.evidence.map((item) => ({ ...item, source: 'URL check', url })));
      }
    }

    const componentScores = [message.score, ...linkResults.map(({ result }) => result.score)];
    score = componentScores.reduce((combined, component) => {
      if (combined === 0) return component;
      return Math.min(100, combined + component * (1 - combined / 100) * 0.72);
    }, 0);
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const result = { verdict: verdictFor(score), score, evidence, inputType, examiners };

  const opinions = await (options.getOpinions || getOpinions)(text, options.fetch);
  if (opinions.length) {
    result.aiOpinions = opinions;
    const aiEvidence = opinions.map(({ model, opinion }) => ({ level: 'info', source: `AI reviewer (${model})`, text: opinion }));
    result.evidence.push(...aiEvidence);
    result.examiners.push(...opinions.map(({ model, opinion }) => ({ name: `AI reviewer (${model})`, score: null, evidence: [{ level: 'info', text: opinion }] })));
  }
  return result;
}

module.exports = { analyze, verdictFor };
