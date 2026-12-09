'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 3000);
const ACCESS_CODE = process.env.DOBRAS_ACCESS_CODE || '';
const SESSION_SECRET = process.env.SESSION_SECRET || '';
const CSV_URL = process.env.SHEET_CSV_URL || 'https://docs.google.com/spreadsheets/d/e/2PACX-1vTd77MkT5hd6gzTkMfzX2BVWY5Hqqfo3NluQY58mnOklN8--hPVIoe2CfzkbttnucJKbnJFiaPEWSmR/pub?gid=1559964021&single=true&output=csv';
const SESSION_MS = 8 * 60 * 60 * 1000;
const failures = new Map();
const MAX_FAILURES = 5;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;

function normalize(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
}
function normalizeHeader(value) {
  return normalize(value).replace(/[^A-Z0-9]/g, '');
}
function parseClock(value) {
  const match = String(value ?? '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  const hour = Number(match[1]), minute = Number(match[2]), second = Number(match[3] || 0);
  if (hour > 23 || minute > 59 || second > 59) return null;
  return hour * 60 + minute + second / 60;
}
function parseDate(value) {
  const match = String(value ?? '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!match) return null;
  const day = Number(match[1]), month = Number(match[2]);
  let year = Number(match[3]);
  if (year < 100) year += 2000;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = ''; }
    else field += ch;
  }
  if (field.length || row.length) { row.push(field.replace(/\r$/, '')); rows.push(row); }
  return rows.filter(r => r.some(cell => String(cell).trim() !== ''));
}
function fieldIndex(headers, name) {
  const target = normalizeHeader(name);
  return headers.findIndex(h => normalizeHeader(h) === target);
}
function cell(row, indices, name) {
  const index = indices[name];
  return index < 0 ? '' : String(row[index] ?? '').trim();
}
function isLogisticsDestination(destination) {
  const value = normalize(destination);
  return /(?:^|[^A-Z0-9])(?:CD|GB)(?:$|[^A-Z0-9])/.test(value) ||
    /\b(?:GARAGEM|GARAGENS|GARAGE|TRANSFERENCIA|TRANSFERENCIAS|TRANSFER|REMANEJAMENTO|ABASTECIMENTO|MANUTENCAO|OFICINA|PATIO)\b/.test(value);
}
function isReposicao(destination) {
  return /GARAG[AE]?M|TELERIO|TELE\s*RIO|LASA|C&V|MANUTEN|TESTE DE DIRECAO|CD QUEIMADOS|COBRANCA DEVIDA/.test(normalize(destination));
}
function isReserva(destination) {
  return normalize(destination) === 'RESERVA';
}
function getEligibleDobras(csvText, period = 'all') {
  const rows = parseCsv(csvText);
  if (!rows.length) return [];
  const headers = rows.shift();
  const indices = Object.fromEntries([
    'DATA', 'MOTORISTA', 'VEICULO', 'DESTINO', 'SAIDA_VEICULO_CD', 'PONTO_ON_MOT', 'PONTO_OFF_MOT'
  ].map(name => [name, fieldIndex(headers, name)]));
  if (indices.DATA < 0 || indices.MOTORISTA < 0 || indices.DESTINO < 0 || indices.SAIDA_VEICULO_CD < 0 || indices.PONTO_ON_MOT < 0 || indices.PONTO_OFF_MOT < 0) {
    throw new Error('A aba precisa conter DATA, MOTORISTA, DESTINO, SAÍDA_VEÍCULO_CD, PONTO_ON_MOT. e PONTO_OFF_MOT.');
  }

  const days = new Map();
  for (const row of rows) {
    const rawDate = cell(row, indices, 'DATA');
    const date = parseDate(rawDate);
    const driver = cell(row, indices, 'MOTORISTA');
    const driverKey = normalize(driver);
    if (!date || !driverKey || (period !== 'all' && date.slice(0, 7) !== period)) continue;
    const key = `${driverKey}|${date}`;
    if (!days.has(key)) days.set(key, { name: driver.trim().toUpperCase(), date, starts: [], ends: [], departures: new Set() });
    const day = days.get(key);
    const on = parseClock(cell(row, indices, 'PONTO_ON_MOT'));
    const off = parseClock(cell(row, indices, 'PONTO_OFF_MOT'));
    if (on !== null) day.starts.push(on);
    if (off !== null) day.ends.push(off);

    const destination = cell(row, indices, 'DESTINO');
    const departure = parseClock(cell(row, indices, 'SAIDA_VEICULO_CD'));
    if (departure !== null && destination && !isReserva(destination) && !isReposicao(destination) && !isLogisticsDestination(destination)) {
      const plate = normalize(cell(row, indices, 'VEICULO'));
      const departureKey = `${departure}|${plate || normalize(destination)}`;
      day.departures.add(departureKey);
    }
  }

  const counts = new Map();
  for (const day of days.values()) {
    if (day.starts.length === 0 || day.ends.length === 0 || day.departures.size <= 1) continue;
    const start = Math.min(...day.starts);
    const ends = day.ends.map(value => value < start ? value + 1440 : value);
    const duration = Math.max(...ends) - start;
    if (duration <= 9 * 60 || duration > 24 * 60) continue;

    // A primeira saída é a viagem regular; cada saída produtiva adicional conta como uma dobra.
    const dailyDobras = day.departures.size - 1;
    const existing = counts.get(day.name) || {
      motorista: day.name,
      diasComDobra: 0,
      totalDobras: 0,
      dobrasPorDia: []
    };
    existing.diasComDobra++;
    existing.totalDobras += dailyDobras;
    existing.dobrasPorDia.push({ data: day.date, dobras: dailyDobras });
    counts.set(day.name, existing);
  }
  return [...counts.values()]
    .map(entry => ({ ...entry, dobrasPorDia: entry.dobrasPorDia.sort((a, b) => a.data.localeCompare(b.data)) }))
    .sort((a, b) => b.diasComDobra - a.diasComDobra || b.totalDobras - a.totalDobras || a.motorista.localeCompare(b.motorista, 'pt-BR'));
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}
function signSession(expiry, nonce) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(`${expiry}.${nonce}`).digest('base64url');
}
function createSession() {
  const expiry = Date.now() + SESSION_MS;
  const nonce = crypto.randomBytes(24).toString('base64url');
  return `${expiry}.${nonce}.${signSession(expiry, nonce)}`;
}
function validSession(cookieHeader = '') {
  const token = cookieHeader.split(';').map(part => part.trim()).find(part => part.startsWith('dobras_session='))?.slice('dobras_session='.length);
  if (!token) return false;
  const [expiry, nonce, signature] = token.split('.');
  if (!expiry || !nonce || !signature || !/^\d+$/.test(expiry) || Number(expiry) < Date.now()) return false;
  return safeEqual(signature, signSession(expiry, nonce));
}
function send(res, status, data, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(JSON.stringify(data));
}
function sendText(res, status, text, contentType = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
  res.end(text);
}
async function readJson(req, limit = 2048) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw new Error('Request body too large');
  }
  return JSON.parse(body || '{}');
}
function requestIp(req) {
  return req.socket.remoteAddress || 'unknown';
}
function blocked(ip) {
  const entry = failures.get(ip);
  if (!entry) return false;
  if (Date.now() - entry.start > FAILURE_WINDOW_MS) { failures.delete(ip); return false; }
  return entry.count >= MAX_FAILURES;
}
function addFailure(ip) {
  let entry = failures.get(ip);
  if (!entry || Date.now() - entry.start > FAILURE_WINDOW_MS) entry = { start: Date.now(), count: 0 };
  entry.count++;
  failures.set(ip, entry);
}
function clearFailure(ip) { failures.delete(ip); }
async function fetchDobras(period) {
  const response = await fetch(CSV_URL, { signal: AbortSignal.timeout(20000), headers: { 'User-Agent': 'PIBNI-driver-dashboard/1.0' } });
  if (!response.ok) throw new Error(`Não foi possível ler a planilha (${response.status}).`);
  return getEligibleDobras(await response.text(), period);
}
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
function serveStatic(req, res, pathname) {
  const requested = pathname === '/' ? '/index.html' : pathname;
  const normalized = path.posix.normalize(requested).replace(/^\/+/, '');
  if (normalized.startsWith('..') || normalized.includes('\\')) return sendText(res, 400, 'Bad request');
  const file = path.join(ROOT, normalized);
  if (!file.startsWith(ROOT + path.sep)) return sendText(res, 400, 'Bad request');
  fs.readFile(file, (error, data) => {
    if (error) return sendText(res, 404, 'Not found');
    res.writeHead(200, {
      'Content-Type': mime[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cache-Control': file.endsWith('.html') ? 'no-cache' : 'public, max-age=3600'
    });
    res.end(data);
  });
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (req.method === 'POST' && url.pathname === '/api/dobras/login') {
      if (!ACCESS_CODE || !SESSION_SECRET) return send(res, 503, { error: 'O acesso ainda não foi configurado no servidor.' });
      const ip = requestIp(req);
      if (blocked(ip)) return send(res, 429, { error: 'Muitas tentativas. Tente novamente em 15 minutos.' });
      const body = await readJson(req);
      if (typeof body.code !== 'string' || !safeEqual(body.code, ACCESS_CODE)) {
        addFailure(ip);
        return send(res, 401, { error: 'Código inválido.' });
      }
      clearFailure(ip);
      const cookie = `dobras_session=${createSession()}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${Math.floor(SESSION_MS / 1000)}`;
      return send(res, 200, { ok: true }, { 'Set-Cookie': cookie });
    }
    if (req.method === 'POST' && url.pathname === '/api/dobras/logout') {
      return send(res, 200, { ok: true }, { 'Set-Cookie': 'dobras_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0' });
    }
    if (req.method === 'GET' && url.pathname === '/api/dobras') {
      if (!ACCESS_CODE || !SESSION_SECRET) return send(res, 503, { error: 'O acesso ainda não foi configurado no servidor.' });
      if (!validSession(req.headers.cookie || '')) return send(res, 401, { error: 'Acesso restrito.' });
      const period = url.searchParams.get('period') || 'all';
      if (period !== 'all' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return send(res, 400, { error: 'Período inválido.' });
      const ranking = await fetchDobras(period);
      return send(res, 200, { period, ranking });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, 'Method not allowed');
    return serveStatic(req, res, decodeURIComponent(url.pathname));
  } catch (error) {
    const message = error?.message === 'Request body too large' ? error.message : 'Não foi possível carregar o comparativo agora.';
    const status = error?.message === 'Request body too large' ? 413 : 502;
    return send(res, status, { error: message });
  }
});

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => console.log(`Dashboard online na porta ${PORT}`));
}
module.exports = { getEligibleDobras, parseCsv, parseClock, parseDate, isLogisticsDestination, server };
