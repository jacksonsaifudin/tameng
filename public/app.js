'use strict';

const input = document.querySelector('#suspicious-input');
const checkButton = document.querySelector('#check-button');
const formError = document.querySelector('#form-error');
const resultCard = document.querySelector('#result-card');
const examples = {
  safe: 'https://www.binance.com/',
  phishing: 'https://binance-login-support.click/verify-wallet',
  message: 'URGENT: You have won a free crypto giveaway! Send 1 BNB now and get double your money. Claim your prize immediately: http://tinyurl.com/claim-bonus',
};

document.querySelectorAll('[data-example]').forEach((button) => {
  button.addEventListener('click', () => {
    input.value = examples[button.dataset.example];
    updateCharacterCount();
    input.focus();
  });
});

function updateCharacterCount() {
  document.querySelector('#character-count').textContent = `${input.value.length.toLocaleString()} / 10,000`;
}
input.addEventListener('input', updateCharacterCount);

function renderResult(result) {
  resultCard.hidden = false;
  resultCard.dataset.verdict = result.verdict;
  document.querySelector('#verdict-heading').textContent = result.verdict;
  document.querySelector('#verdict-symbol').textContent = result.verdict === 'SCAM' ? '!' : result.verdict === 'WASPADA' ? '!' : '✓';
  document.querySelector('#risk-score').textContent = `${result.score} / 100`;
  document.querySelector('#risk-fill').style.width = `${result.score}%`;
  document.querySelector('#input-type-label').textContent = (result.inputType || 'input').toUpperCase();
  const summary = result.verdict === 'SCAM'
    ? 'Several high-risk signals were found. Pause before clicking, sending funds, or sharing information.'
    : result.verdict === 'WASPADA'
      ? 'Some signals need a closer look. Verify through a trusted, independent channel before acting.'
      : 'No strong scam signals were found by these checks. This is not a guarantee that the content is safe.';
  document.querySelector('#result-summary').textContent = summary;

  const evidenceList = document.querySelector('#evidence-list');
  evidenceList.replaceChildren();
  for (const item of result.evidence || []) {
    const row = document.createElement('li');
    const dot = document.createElement('span');
    dot.className = `evidence-dot ${item.level || ''}`;
    dot.setAttribute('aria-hidden', 'true');
    const content = document.createElement('span');
    content.append(document.createTextNode(item.text));
    if (item.source) {
      const source = document.createElement('span');
      source.className = 'evidence-source';
      source.textContent = item.source;
      content.append(source);
    }
    row.append(dot, content);
    evidenceList.append(row);
  }

  const aiBox = document.querySelector('#ai-opinions');
  const aiList = document.querySelector('#ai-opinion-list');
  aiList.replaceChildren();
  const opinions = result.aiOpinions || [];
  aiBox.hidden = opinions.length === 0;
  for (const item of opinions) {
    const row = document.createElement('li');
    const content = document.createElement('span');
    content.append(document.createTextNode(item.opinion));
    const source = document.createElement('span');
    source.className = 'evidence-source';
    source.textContent = `${item.label || 'AI opinion (not verified evidence)'} · ${item.model}`;
    content.append(source);
    row.append(content);
    aiList.append(row);
  }

  const examinerList = document.querySelector('#examiner-list');
  examinerList.replaceChildren();
  for (const examiner of result.examiners || []) {
    const pill = document.createElement('span');
    pill.className = 'examiner-pill';
    pill.textContent = `${examiner.name}${Number.isFinite(examiner.score) ? ` · ${examiner.score}/100` : ''}`;
    examinerList.append(pill);
  }
  resultCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

checkButton.addEventListener('click', async () => {
  formError.hidden = true;
  if (!input.value.trim()) {
    formError.textContent = 'Paste a link, address, or message to get started.';
    formError.hidden = false;
    input.focus();
    return;
  }
  checkButton.disabled = true;
  checkButton.querySelector('span:first-child').textContent = 'Checking…';
  try {
    const response = await fetch('/api/check', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: input.value }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'The check could not be completed.');
    renderResult(payload);
    loadStats();
  } catch (error) {
    formError.textContent = error.message || 'Unable to reach TAMENG. Please try again.';
    formError.hidden = false;
  } finally {
    checkButton.disabled = false;
    checkButton.querySelector('span:first-child').textContent = 'Check for scams';
  }
});

async function loadStats() {
  try {
    const response = await fetch('/api/stats');
    if (!response.ok) return;
    const stats = await response.json();
    document.querySelector('#total-checks').textContent = Number(stats.totalChecks || 0).toLocaleString();
    document.querySelector('#scam-checks').textContent = Number(stats.scamChecks || 0).toLocaleString();
  } catch {
    // Stats are informative; the checker works if this endpoint is temporarily unavailable.
  }
}
loadStats();
