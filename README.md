# TAMENG

**Community-first scam defense.** TAMENG checks suspicious links, BNB Chain addresses, and messages commonly shared in Telegram groups. It combines local URL and message heuristics with an optional BNB Smart Chain RPC check and optional AI reviewers. Every verdict includes readable evidence; group administrators keep the final decision.

## The problem

Online communities are frequent targets for fake administrators, wallet-draining links, fraudulent giveaways, and requests for recovery phrases. Members often need to make a decision before they can verify the claims.

## The solution

Paste a URL, BNB Chain address, or message into the checker. TAMENG returns **AMAN** (low signal), **WASPADA** (caution), or **SCAM** (high risk), a 0–100 risk score, and evidence grouped by examiner. A verdict is a set of signals, not a guarantee or an automatic moderation action.

> **Read this first:** the score is a heuristic. **AMAN is not a guarantee of safety**, and an unknown wallet or contract is reported as unverified, never as safe. Do not transfer funds or send a seed phrase based on this result. Never enter a private key, recovery phrase, or password into the checker.

## Run locally

Requirements: Node.js 22 or later. No npm install or third-party runtime packages are needed.

```sh
node server.js
```

Open <http://localhost:3001>. Set `PORT` to choose another port.

Run the offline test suite with:

```sh
node test/run.mjs
```

The suite checks local analysis and uses deterministic chain fixtures, so tests do not depend on public RPC availability.

## API

`POST /api/check` accepts JSON `{ "input": "..." }` and returns a result including `verdict`, `score`, and `evidence`:

```sh
curl -X POST http://localhost:3001/api/check \
  -H 'content-type: application/json' \
  -d '{"input":"https://example.com"}'
```

`GET /api/stats` returns simple totals for checks and SCAM verdicts.

Checks are stored locally in `data/checks.json` (the most recent 1,000 entries) as timestamp, input type, verdict, score, and a short redacted summary. Sensitive-looking recovery-phrase, private-key, and password patterns are censored before storage. Keep this file on trusted systems and do not put secrets in inputs.

## Optional AI council

AI opinions are **optional and disabled by default**. They stay off unless the operator sets both `AI_BASE_URL` and `AI_API_KEY`. When enabled, the redacted input text is sent to that AI provider, so only enable it with a provider you trust. The base URL should be the endpoint root of an OpenAI-compatible chat-completions service (for example, `https://provider.example/v1`). Configure one model with `AI_MODEL`, or up to three comma-separated model names with `AI_MODELS`:

```sh
AI_BASE_URL='https://provider.example/v1' \
AI_API_KEY='your-key' \
AI_MODELS='model-one,model-two,model-three' \
node server.js
```

AI opinions are labelled separately from the factual evidence; they are opinions, not verified evidence, and they do not change the score or replace local checks or the human decision. Private-key, recovery-phrase, and password patterns are redacted before the optional AI request.

## Optional Telegram bot

Create a bot with Telegram's BotFather, then run the long-polling bot in a separate process. No webhook or database is used:

```sh
TELEGRAM_BOT_TOKEN='your-token' node bot/telegram.js
```

Use `/cek <text|link|address>` in a direct conversation or group. In groups, the bot automatically replies only when a message containing a link or BNB Chain address shows high-risk signals, and it phrases that as a heuristic signal rather than an absolute verdict. Grant only the Telegram permissions needed to read and reply to group messages.

## Scope and limitations

- URL checks look for punycode/internationalized hostnames, known-brand lookalikes, common shorteners, selected TLDs, phishing terms, downloadable executable extensions, and insecure login paths. They do not visit or resolve the destination.
- The BSC check uses the public RPC at `https://bsc-mainnet.public.blastapi.io` to inspect address format and bytecode and, where available, token name/symbol metadata. An unknown wallet or contract is **unverified** (WASPADA), a contract imitating a well-known token name or symbol from a different address is flagged as high risk, and RPC failure is also unverified — never proof of safety. Contract age, owner, and behavior are not assessed.
- Message checks look for selected scam patterns and check links found in the message. Local rules can miss new scams or flag unusual legitimate content.
- `data/checks.json` is local JSON storage; it is not an external database. The application has no moderation authority.

## Screenshots

![TAMENG checker home](docs/shot-1-home.png)

![Scam URL verdict with evidence](docs/shot-2-scam-url.png)

![Contract check result; an unknown contract is unverified, not safe](docs/shot-3-safe-contract.png)

The contract screenshot shows the checker layout. Under the current rules an unknown contract is reported as unverified (WASPADA), not as safe.

![Scam message verdict](docs/shot-4-scam-message.png)

## License

MIT. See [LICENSE](LICENSE).
