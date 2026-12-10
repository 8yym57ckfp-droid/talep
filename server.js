'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT || 10000);
const PANEL_BASE = String(process.env.EC_PAY_API_BASE_URL || '').trim().replace(/\/+$/, '');
const SANDBOX_KEY = String(process.env.EC_PAY_SANDBOX_API_KEY || '').trim();
const MAX_BODY = 10 * 1024;
const requestCounts = new Map();
function overLimit(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '');
  const ip = (forwarded.split(',').pop() || req.socket.remoteAddress || 'unknown').trim();
  const now = Date.now();
  const bucket = requestCounts.get(ip);
  if (!bucket || now - bucket.startedAt >= 60000) {
    requestCounts.set(ip, { startedAt: now, count: 1 });
    if (requestCounts.size > 5000) {
      for (const [key, value] of requestCounts) if (now - value.startedAt >= 60000) requestCounts.delete(key);
    }
    return false;
  }
  bucket.count += 1;
  return bucket.count > 30;
}

function send(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin'
  });
  res.end(body);
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (Buffer.byteLength(raw) > MAX_BODY) {
        reject(Object.assign(new Error('request_too_large'), { statusCode: 413 }));
        req.destroy();
      }
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch (_) { reject(Object.assign(new Error('invalid_json'), { statusCode: 400 })); }
    });
    req.on('error', reject);
  });
}
function configOk() {
  if (!PANEL_BASE || !SANDBOX_KEY) return false;
  try {
    const url = new URL(PANEL_BASE);
    return url.protocol === 'https:' || url.hostname === 'localhost';
  } catch (_) { return false; }
}
async function forward(pathname, method, payload) {
  if (!configOk()) throw Object.assign(new Error('sandbox_api_not_configured'), { statusCode: 503 });
  const response = await fetch(PANEL_BASE + pathname, {
    method,
    headers: {
      'Authorization': 'Bearer ' + SANDBOX_KEY,
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    },
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(12000)
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; }
  catch (_) { data = { error: 'panel_returned_non_json' }; }
  return { status: response.status, data };
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true, service: 'partner-sandbox-proxy' });

  const create = url.pathname.match(/^\/api\/sandbox\/(deposits|withdrawals)$/);
  if (create && req.method === 'POST') {
    if (overLimit(req)) return send(res, 429, { error: 'rate_limit_exceeded', message: 'Test istek sınırına ulaşıldı. Bir dakika sonra tekrar deneyin.' });
    try {
      const body = await readJson(req);
      const reference = String(body.reference || '').trim();
      const amount = Number(body.amount);
      const currency = String(body.currency || '').toUpperCase();
      if (!reference || reference.length > 120 || !Number.isFinite(amount) || amount <= 0 || amount > 100000000 || !['TRY', 'USDT'].includes(currency)) {
        return send(res, 400, { error: 'invalid_test_transaction', message: 'Referans, pozitif tutar ve TRY/USDT para birimi girin.' });
      }
      const result = await forward('/api/partner/sandbox/v1/' + create[1], 'POST', { reference, amount, currency });
      return send(res, result.status, result.data);
    } catch (error) {
      return send(res, error.statusCode || 502, { error: error.message === 'sandbox_api_not_configured' ? error.message : 'sandbox_panel_unavailable', message: error.statusCode === 413 ? 'İstek boyutu sınırı aşıldı.' : 'EC PAY sandbox servisine ulaşılamadı veya yapılandırma eksik.' });
    }
  }

  const status = url.pathname.match(/^\/api\/sandbox\/transactions\/(.+)$/);
  if (status && req.method === 'GET') {
    try {
      const reference = decodeURIComponent(status[1]);
      if (!reference || reference.length > 120) return send(res, 400, { error: 'invalid_reference' });
      const result = await forward('/api/partner/sandbox/v1/transactions/' + encodeURIComponent(reference), 'GET');
      return send(res, result.status, result.data);
    } catch (error) {
      return send(res, error.statusCode || 502, { error: error.message === 'sandbox_api_not_configured' ? error.message : 'sandbox_panel_unavailable', message: 'EC PAY sandbox durum servisine ulaşılamadı veya yapılandırma eksik.' });
    }
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method_not_allowed' });
  if (url.pathname !== '/' && url.pathname !== '/index.html') return send(res, 404, { error: 'not_found' });
  fs.readFile(path.join(__dirname, 'index.html'), (error, content) => {
    if (error) return send(res, 500, { error: 'page_unavailable' });
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin'
    });
    if (req.method === 'HEAD') return res.end();
    res.end(content);
  });
});
server.listen(PORT, '0.0.0.0', () => console.log('Sandbox proxy listening on ' + PORT));
