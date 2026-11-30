import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { analyze } = require('../lib/council.js');
const here = dirname(fileURLToPath(import.meta.url));
const cases = JSON.parse(await readFile(resolve(here, 'cases.json'), 'utf8'));

let passed = 0;
for (const testCase of cases) {
  const chainCheck = testCase.chain
    ? async () => {
      const fixture = {
        contract: { score: 18, evidence: [{ level: 'info', text: 'Contract code was returned for this BSC address. No ERC-20 name or symbol was returned. Contract age is not assessed.' }] },
        wallet: { score: 10, evidence: [{ level: 'info', text: 'The address has valid BSC address format and no contract code was returned; it appears to be a regular wallet.' }] },
        unverified: { score: 42, evidence: [{ level: 'warning', text: 'The address format is valid, but the BSC RPC could not verify it. Treat it as unverified, not as safe.' }] },
      };
      return fixture[testCase.chain];
    }
    : undefined;
  const result = await analyze(testCase.input, { chainCheck, getOpinions: async () => [] });
  const ok = result.verdict === testCase.expected;
  if (ok) passed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${testCase.name} — expected ${testCase.expected}, got ${result.verdict} (${result.score})`);
}

console.log(`\n${passed}/${cases.length} passed; ${cases.length - passed} failed.`);
if (passed < 10 || passed !== cases.length) process.exitCode = 1;
