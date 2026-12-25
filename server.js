'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { analyze } = require('./lib/council');
const store = require('./lib/store');

const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY_BYTES = 64 * 1024;
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60_000;
const MAX_ACTIVE_CHECKS = 8;

const SECURITY_HEADERS = {
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
};

function parsePort(value) {
  if (value === undefined || value === '') return 3001;
  if (!/^\d+$/.test(String(value).trim())) return null;
  const port = Number.parseInt(value, 10);
  return port >= 0 && port <= 65_535 ? port : null;
}

function sendJson(req, res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    let settled = false;
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      if (settled) return; // Drain and discard the rest; never buffer it.
      size += Buffer.byteLength(chunk);
      if (size > MAX_BODY_BYTES) {
        settled = true;
        body = '';
        reject(Object.assign(new Error('Request body is too large.'), { status: 413 }));
        req.resume();
        return;
      }
      body += chunk;
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        resolve(JSON.parse(body || '{}'));
      } catch {
        reject(Object.assign(new Error('Request body must be valid JSON.'), { status: 400 }));
      }
    });
    req.on('error', (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

function serveStatic(req, res, pathname) {
  let requestedPath;
  try {
    requestedPath = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
  } catch {
    sendJson(req, res, 400, { error: 'Invalid path.' });
    return;
  }

  const filePath = path.resolve(PUBLIC_DIR, `.${requestedPath}`);
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(`${PUBLIC_DIR}${path.sep}`)) {
    sendJson(req, res, 403, { error: 'Forbidden.' });
    return;
  }

  fs.readFile(filePath, (error, contents) => {
    if (error) {
      sendJson(req, res, error.code === 'ENOENT' ? 404 : 500, { error: 'File not found.' });
      return;
    }
    const contentTypes = {
      '.css': 'text/css; charset=utf-8',
      '.html': 'text/html; charset=utf-8',
      '.ico': 'image/x-icon',
      '.js': 'text/javascript; charset=utf-8',
      '.svg': 'image/svg+xml',
    };
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'content-type': contentTypes[path.extname(filePath)] || 'application/octet-stream',
      'content-length': contents.length,
    });
    res.end(req.method === 'HEAD' ? undefined : contents);
  });
}

function createServer(options = {}) {
  const analyzeInput = options.analyze || analyze;
  const recordCheck = options.recordCheck || store.recordCheck;
  const getStats = options.getStats || store.getStats;
  const rateLimit = options.rateLimit ?? RATE_LIMIT;
  const maxActiveChecks = options.maxActiveChecks ?? MAX_ACTIVE_CHECKS;
  const hits = new Map();
  let activeChecks = 0;

  function rateLimited(req) {
    const now = Date.now();
    const key = req.socket.remoteAddress || 'unknown';
    const recent = (hits.get(key) || []).filter((time) => now - time < RATE_WINDOW_MS);
    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 10_000) {
      for (const [ip, times] of hits) {
        if (!times.some((time) => now - time < RATE_WINDOW_MS)) hits.delete(ip);
      }
    }
    return recent.length > rateLimit;
  }

  const server = http.createServer(async (req, res) => {
    let requestUrl;
    try {
      // A fixed base: a malformed Host header must never crash the server.
      requestUrl = new URL(req.url, 'http://localhost');
    } catch {
      sendJson(req, res, 400, { error: 'Invalid request target.' });
      return;
    }

    if (requestUrl.pathname === '/api/stats' && (req.method === 'GET' || req.method === 'HEAD')) {
      sendJson(req, res, 200, getStats());
      return;
    }

    if (requestUrl.pathname === '/api/check' && req.method === 'POST') {
      if (rateLimited(req)) {
        sendJson(req, res, 429, { error: 'Too many checks. Please wait a minute and try again.' }, { 'retry-after': '60' });
        return;
      }
      if (activeChecks >= maxActiveChecks) {
        sendJson(req, res, 503, { error: 'The checker is busy. Please try again in a moment.' }, { 'retry-after': '5' });
        return;
      }
      activeChecks += 1;
      try {
        const body = await readJson(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)
          || typeof body.input !== 'string' || !body.input.trim()) {
          sendJson(req, res, 400, { error: 'Please provide a non-empty input string.' });
          return;
        }
        if (body.input.length > 10_000) {
          sendJson(req, res, 413, { error: 'Input must be 10,000 characters or fewer.' });
          return;
        }

        const result = await analyzeInput(body.input);
        try {
          recordCheck({ input: body.input, ...result });
        } catch {
          // A storage failure must not fail the check itself.
        }
        sendJson(req, res, 200, result);
      } catch (error) {
        if (!res.headersSent) {
          sendJson(req, res, error.status || 500, {
            error: error.status ? error.message : 'The check could not be completed.',
          });
        }
      } finally {
        activeChecks -= 1;
      }
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(req, res, 405, { error: 'Method not allowed.' });
      return;
    }
    serveStatic(req, res, requestUrl.pathname);
  });

  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  return server;
}

if (require.main === module) {
  const port = parsePort(process.env.PORT);
  if (port === null) {
    console.error(`Invalid PORT "${process.env.PORT}". Set PORT to a whole number between 0 and 65535, for example PORT=3001.`);
    process.exit(1);
  }
  createServer().listen(port, '0.0.0.0', () => {
    console.log(`TAMENG is ready at http://localhost:${port}`);
  });
}

module.exports = { MAX_ACTIVE_CHECKS, RATE_LIMIT, createServer, parsePort };
