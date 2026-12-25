'use strict';

const { readJsonLimited } = require('./httpjson');

const RPC_URL = 'https://bsc-mainnet.public.blastapi.io';
const ADDRESS_PATTERN = /^0x[a-fA-F0-9]{40}$/;

// Well-known BSC token contracts. A contract borrowing one of these names or
// symbols from any other address is treated as an impersonation attempt.
const KNOWN_TOKENS = [
  { name: 'tether usd', symbol: 'usdt', address: '0x55d398326f99059ff775485246999027b3197955' },
  { name: 'usd coin', symbol: 'usdc', address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d' },
  { name: 'binance usd', symbol: 'busd', address: '0xe9e7cea3dedca5984780bafc599bd69add087d56' },
  { name: 'wrapped bnb', symbol: 'wbnb', address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c' },
  { name: 'binance-peg btc', symbol: 'btcb', address: '0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9c' },
  { name: 'binance-peg eth', symbol: 'eth', address: '0x2170ed0880ac9a755fd29b2688956bd959f933f8' },
  { name: 'pancakeswap token', symbol: 'cake', address: '0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82' },
];
const IMITATED_NAMES = new Set([
  'tether', 'tether usd', 'usd coin', 'binance usd', 'wrapped bnb', 'bnb', 'binance coin',
  'bitcoin', 'ethereum', 'pancakeswap', 'pancakeswap token', 'shiba inu', 'dogecoin',
]);
const IMITATED_SYMBOLS = new Set([
  'usdt', 'usdc', 'busd', 'wbnb', 'bnb', 'btcb', 'btc', 'eth', 'cake', 'shib', 'doge',
]);

function decodeAbiText(data) {
  if (typeof data !== 'string' || !/^0x[0-9a-f]+$/i.test(data) || data.length < 130) return '';
  const hex = data.slice(2);
  const length = Number.parseInt(hex.slice(64, 128), 16);
  if (Number.isFinite(length) && length >= 0 && length <= (hex.length - 128) / 2) {
    return Buffer.from(hex.slice(128, 128 + length * 2), 'hex').toString('utf8').replace(/\0/g, '').trim();
  }
  return Buffer.from(hex.slice(0, 64), 'hex').toString('utf8').replace(/\0/g, '').trim();
}

function decodeBytes32(data) {
  if (typeof data !== 'string' || !/^0x[0-9a-f]{64}$/i.test(data)) return '';
  return Buffer.from(data.slice(2), 'hex').toString('utf8').replace(/\0/g, '').trim();
}

async function rpc(method, params, fetchImpl = fetch) {
  const response = await fetchImpl(RPC_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`RPC returned HTTP ${response.status}`);
  const payload = await readJsonLimited(response);
  if (payload.error) throw new Error(payload.error.message || 'RPC error');
  return payload.result;
}

function impersonation(address, name, symbol) {
  const lowerAddress = address.toLowerCase();
  const known = KNOWN_TOKENS.find((token) => token.address === lowerAddress);
  if (known) return { known };
  const normalizedName = name.trim().toLowerCase().replace(/\s+/g, ' ');
  const normalizedSymbol = symbol.trim().toLowerCase();
  if (IMITATED_NAMES.has(normalizedName) || IMITATED_SYMBOLS.has(normalizedSymbol)) {
    return { imitated: symbol || name };
  }
  return {};
}

async function checkAddress(address, options = {}) {
  if (!ADDRESS_PATTERN.test(address)) {
    return {
      score: 55,
      kind: 'invalid',
      evidence: [{ level: 'warning', text: 'This does not match the 42-character hexadecimal format of a BSC address.' }],
    };
  }

  try {
    const fetchImpl = options.fetch || fetch;
    const code = await rpc('eth_getCode', [address, 'latest'], fetchImpl);
    if (typeof code !== 'string' || !/^0x[0-9a-f]*$/i.test(code)) throw new Error('Unexpected code response');
    if (code === '0x' || /^0x0+$/i.test(code)) {
      return {
        score: 35,
        kind: 'wallet',
        evidence: [{ level: 'warning', text: 'The address has valid BSC address format and no contract code was returned, so it appears to be a regular wallet. Its owner and history are not verified here; treat it as unverified, not as safe.' }],
      };
    }

    let name = '';
    let symbol = '';
    try {
      const [nameData, symbolData] = await Promise.all([
        rpc('eth_call', [{ to: address, data: '0x06fdde03' }, 'latest'], fetchImpl),
        rpc('eth_call', [{ to: address, data: '0x95d89b41' }, 'latest'], fetchImpl),
      ]);
      name = decodeAbiText(nameData) || decodeBytes32(nameData);
      symbol = decodeAbiText(symbolData) || decodeBytes32(symbolData);
    } catch {
      // Many contracts do not implement the optional ERC-20 metadata methods.
    }

    const { known, imitated } = impersonation(address, name, symbol);
    if (imitated) {
      return {
        score: 85,
        kind: 'contract',
        evidence: [{ level: 'danger', text: `This contract calls itself “${(name || symbol).slice(0, 64)}”${symbol ? ` (${symbol.slice(0, 24)})` : ''}, imitating a well-known token, but it is not that token's official BSC contract address. Do not buy or approve it based on the name.` }],
      };
    }
    if (known) {
      return {
        score: 15,
        kind: 'contract',
        evidence: [{ level: 'info', text: `This matches the well-known BSC contract for ${known.symbol.toUpperCase()}. That identifies the contract only; it says nothing about the person or link that shared it.` }],
      };
    }

    const tokenDetails = name || symbol
      ? ` Token metadata returned${name ? ` name “${name.slice(0, 64)}”` : ''}${name && symbol ? ' and' : ''}${symbol ? ` symbol “${symbol.slice(0, 24)}”` : ''}.`
      : ' No ERC-20 name or symbol was returned.';
    return {
      score: 40,
      kind: 'contract',
      evidence: [{ level: 'warning', text: `Contract code was returned for this BSC address.${tokenDetails} The contract is not verified here: its owner, age, and behavior were not assessed, so treat it as unverified, not as safe.` }],
    };
  } catch {
    return {
      score: 42,
      kind: 'unverified',
      evidence: [{ level: 'warning', text: 'The address format is valid, but the BSC RPC could not verify it. Treat it as unverified, not as safe.' }],
    };
  }
}

module.exports = { ADDRESS_PATTERN, checkAddress, decodeAbiText, decodeBytes32, impersonation };
