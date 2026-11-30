'use strict';

const RPC_URL = 'https://bsc-mainnet.public.blastapi.io';
const ADDRESS_PATTERN = /^0x[a-fA-F0-9]{40}$/;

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
  const payload = await response.json();
  if (payload.error) throw new Error(payload.error.message || 'RPC error');
  return payload.result;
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
        score: 10,
        kind: 'wallet',
        evidence: [{ level: 'info', text: 'The address has valid BSC address format and no contract code was returned; it appears to be a regular wallet.' }],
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

    const tokenDetails = name || symbol
      ? ` Token metadata returned${name ? ` name “${name.slice(0, 64)}”` : ''}${name && symbol ? ' and' : ''}${symbol ? ` symbol “${symbol.slice(0, 24)}”` : ''}.`
      : ' No ERC-20 name or symbol was returned.';
    return {
      score: 18,
      kind: 'contract',
      evidence: [{ level: 'info', text: `Contract code was returned for this BSC address.${tokenDetails} Contract age is not assessed.` }],
    };
  } catch {
    return {
      score: 42,
      kind: 'unverified',
      evidence: [{ level: 'warning', text: 'The address format is valid, but the BSC RPC could not verify it. Treat it as unverified, not as safe.' }],
    };
  }
}

module.exports = { ADDRESS_PATTERN, checkAddress, decodeAbiText, decodeBytes32 };
