import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { runRegressionTests } from './regressions.mjs';

const require = createRequire(import.meta.url);
const { analyze } = require('../lib/council.js');
const here = dirname(fileURLToPath(import.meta.url));
const cases = JSON.parse(await readFile(resolve(here, 'cases.json'), 'utf8'));

let passed = 0;
for (const testCase of cases) {
  const chainCheck = testCase.chain
    ? async () => {
      const fixture = {
        contract: { score: 40, evidence: [{ level: 'warning', text: 'Contract code was returned for this BSC address. The contract is not verified here; treat it as unverified, not as safe.' }] },
        wallet: { score: 35, evidence: [{ level: 'warning', text: 'The address appears to be a regular wallet. Its owner and history are not verified here; treat it as unverified, not as safe.' }] },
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

const regressions = await runRegressionTests();
const totalPassed = passed + regressions.passed;
const total = cases.length + regressions.total;
console.log(`\n${totalPassed}/${total} passed; ${total - totalPassed} failed.`);
if (totalPassed !== total) process.exitCode = 1;
