#!/usr/bin/env node
// CrownForge Unified LAN Gateway (HTTP + HTTPS) & Two-Player Online Room Server
// Serves /api/room/* authoritatively AND reverse-proxies game frontend from Vite (127.0.0.1:57580)
// so other devices on the same LAN/Wi-Fi only need ONE URL (HTTPS enables WebGPU on remote devices!).
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { deckCopyError } from '../assets/shared/card-bundles.ts';
import {
  cancelPendingChoice,
  chooseHouse,
  createBattleState,
  discardHandCard,
  endTurn,
  fightWithCreature,
  playHandCard,
  reapWithCreature,
  renderPerspectiveText,
  resolveArchiveChoice,
  resolveMulligan,
  resolvePendingChoice,
  useArtifactAction,
  useCreatureAction,
} from '../assets/game/battle-engine.ts';

const HTTP_PORT = Number(process.env.CROWNFORGE_PVP_PORT || 57590);
const HTTPS_PORT = Number(process.env.CROWNFORGE_HTTPS_PORT || 57591);
const GAME_UPSTREAM_HOST = '127.0.0.1';
const GAME_UPSTREAM_PORT = Number(process.env.CROWNFORGE_GAME_PORT || 57580);
const ARGS = new Set(process.argv.slice(2));
const MODE = ARGS.has('--standalone')
  ? 'standalone'
  : ARGS.has('--engine')
    ? 'engine'
    : (process.env.CROWNFORGE_MODE || 'auto');

const rooms = new Map();

function randomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function flipSide(s) {
  if (s === 'player') return 'ai';
  if (s === 'ai') return 'player';
  return s;
}

function redactCards(list, ownerSide) {
  return list.map((_, i) => ({
    uid: `hidden-${ownerSide}-${i}`,
    owner: ownerSide,
    card: {
      number: '001',
      houseId: 'brobnar',
      house: '未知',
      houseEn: 'Hidden',
      name: '未知卡牌',
      nameEn: 'Hidden',
      type: '行动',
      amber: 0,
      power: null,
      armor: null,
      traits: [],
      rarity: '普通',
      effect: '',
      flavor: null,
      onAsmodeeSite: true,
    },
  }));
}

function buildPerspectiveView(state, viewerKey, recentFx) {
  const swap = viewerKey === 'p2';
  const mapSide = (s) => (swap ? flipSide(s) : s);

  const meSrc = swap ? state.players.ai : state.players.player;
  const oppSrc = swap ? state.players.player : state.players.ai;

  const mapPlayer = (src, targetSide, redactPrivate) => ({
    ...src,
    side: targetSide,
    hand: redactPrivate ? redactCards(src.hand, targetSide) : src.hand.map((c) => ({ ...c, owner: mapSide(c.owner) })),
    archive: redactPrivate ? redactCards(src.archive, targetSide) : src.archive.map((c) => ({ ...c, owner: mapSide(c.owner) })),
    deck: redactCards(src.deck, targetSide),
    discard: src.discard.map((c) => ({ ...c, owner: mapSide(c.owner) })),
    battleline: src.battleline.map((cr) => ({
      ...cr,
      owner: mapSide(cr.owner),
      upgrades: cr.upgrades.map((u) => ({ ...u, owner: mapSide(u.owner) })),
    })),
    artifacts: src.artifacts.map((a) => ({ ...a, owner: mapSide(a.owner) })),
  });

  const mappedFx = recentFx.map((evt) => {
    if (evt.kind === 'damage' || evt.kind === 'heal' || evt.kind === 'destroy') {
      return { ...evt, targetSide: mapSide(evt.targetSide) };
    }
    if (evt.kind === 'fight-clash') {
      return { ...evt, attackerSide: mapSide(evt.attackerSide), defenderSide: mapSide(evt.defenderSide) };
    }
    if (evt.kind === 'amber-gain') {
      return { ...evt, toSide: mapSide(evt.toSide) };
    }
    if (evt.kind === 'amber-capture' || evt.kind === 'projectile' || evt.kind === 'zone-fly' || evt.kind === 'control-steal') {
      return { ...evt, fromSide: mapSide(evt.fromSide), toSide: mapSide(evt.toSide) };
    }
    if (
      evt.kind === 'summon' ||
      evt.kind === 'forge-shard' ||
      evt.kind === 'amber-lose' ||
      evt.kind === 'reap-burst' ||
      evt.kind === 'card-activate' ||
      evt.kind === 'aoe-wave' ||
      evt.kind === 'stun-fx' ||
      evt.kind === 'purge-vortex' ||
      evt.kind === 'chain-fx' ||
      evt.kind === 'check-alert' ||
      evt.kind === 'unforge-shard' ||
      evt.kind === 'draw-cards' ||
      evt.kind === 'deck-top-fx' ||
      evt.kind === 'deck-shuffle-fx'
    ) {
      return { ...evt, side: mapSide(evt.side) };
    }
    return evt;
  });

  const isMyActive = mapSide(state.activeSide) === 'player';
  const viewerSide = swap ? 'ai' : 'player';
  const loc = (txt) => renderPerspectiveText(txt, viewerSide);

  return {
    ...state,
    activeSide: mapSide(state.activeSide),
    firstPlayer: mapSide(state.firstPlayer),
    winner: state.winner ? mapSide(state.winner) : null,
    mulliganDone: {
      player: meSrc === state.players.player ? state.mulliganDone.player : state.mulliganDone.ai,
      ai: oppSrc === state.players.player ? state.mulliganDone.player : state.mulliganDone.ai,
    },
    pending: isMyActive && state.pending
      ? {
          ...state.pending,
          prompt: loc(state.pending.prompt),
          discardOwnerSide: state.pending.discardOwnerSide ? mapSide(state.pending.discardOwnerSide) : undefined,
        }
      : null,
    lastForgedEvent: state.lastForgedEvent
      ? { ...state.lastForgedEvent, side: mapSide(state.lastForgedEvent.side) }
      : null,
    lastVisualEvent: state.lastVisualEvent
      ? {
          ...state.lastVisualEvent,
          side: mapSide(state.lastVisualEvent.side),
          title: loc(state.lastVisualEvent.title),
          subtitle: loc(state.lastVisualEvent.subtitle),
        }
      : null,
    players: {
      player: mapPlayer(meSrc, 'player', false),
      ai: mapPlayer(oppSrc, 'ai', true),
    },
    fxQueue: mappedFx,
    log: state.log.map((l) => ({
      ...l,
      side: l.side === 'system' ? 'system' : mapSide(l.side),
      text: loc(l.text),
    })),
  };
}

function broadcastRoom(room, recentFx = []) {
  room.seq += 1;
  for (const key of ['p1', 'p2']) {
    const client = room.clients[key];
    if (!client) continue;
    const payload = {
      kind: 'room-update',
      code: room.code,
      status: room.status,
      seq: room.seq,
      myKey: key,
      state: room.state ? buildPerspectiveView(room.state, key, recentFx) : null,
    };
    try {
      client.write(`data: ${JSON.stringify(payload)}\n\n`);
    } catch {
      room.clients[key] = null;
    }
  }
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) reject(new Error('Body too large'));
    });
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(obj));
}

const STANDALONE_DIR = path.resolve(process.cwd(), 'standalone-dist');
const RELEASE_DIR = path.resolve(process.cwd(), 'release');

function pickStaticRoot() {
  const hasStandalone = fs.existsSync(path.join(STANDALONE_DIR, 'index.html'));
  const hasRelease = fs.existsSync(path.join(RELEASE_DIR, 'index.html'));
  if (MODE === 'standalone') return hasStandalone ? STANDALONE_DIR : null;
  if (MODE === 'engine') return hasRelease ? RELEASE_DIR : null;
  if (hasStandalone) return STANDALONE_DIR;
  if (hasRelease) return RELEASE_DIR;
  return null;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.wgsl': 'text/plain; charset=utf-8',
  '.bin': 'application/octet-stream',
  '.pack': 'application/octet-stream',
  '.fui': 'application/octet-stream',
};

const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.wasm', '.svg', '.wgsl']);

function serveStaticDir(req, res, pathname, rootDir) {
  const safePath = path.normalize(decodeURIComponent(pathname === '/' ? '/index.html' : pathname)).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(rootDir, safePath);
  if (!filePath.startsWith(rootDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    const idx = path.join(filePath, 'index.html');
    if (fs.existsSync(idx)) filePath = idx;
    else {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
  }
  let ext = path.extname(filePath).toLowerCase();
  // ForgeAX production builds store UI companion assets with a trailing `.bin` (e.g. `crown-3.svg.bin`, `001.webp.bin`).
  // Browsers require `Content-Type: image/svg+xml` to render SVGs in <img> tags!
  if (ext === '.bin') {
    const innerExt = path.extname(filePath.slice(0, -4)).toLowerCase();
    if (innerExt && MIME_TYPES[innerExt]) ext = innerExt;
  }
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);
  const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' });
    res.end();
    return;
  }
  const isCode = ext === '.html' || ext === '.js' || ext === '.mjs' || ext === '.css';
  const headers = {
    'Content-Type': contentType,
    'ETag': etag,
    'Cache-Control': isCode ? 'no-cache, no-store, must-revalidate' : 'no-cache',
  };
  if (rootDir === RELEASE_DIR) {
    headers['Cross-Origin-Opener-Policy'] = 'same-origin';
    headers['Cross-Origin-Embedder-Policy'] = 'require-corp';
    headers['Cross-Origin-Resource-Policy'] = 'cross-origin';
  }
  const acceptEnc = String(req.headers['accept-encoding'] || '');
  if (COMPRESSIBLE_EXTS.has(ext) && acceptEnc.includes('gzip')) {
    headers['Content-Encoding'] = 'gzip';
    headers['Vary'] = 'Accept-Encoding';
    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(zlib.createGzip({ level: 6 })).pipe(res);
  } else {
    headers['Content-Length'] = fs.statSync(filePath).size;
    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(res);
  }
}

function proxyToGameFrontend(req, res, pathname) {
  const staticRoot = pickStaticRoot();
  if (staticRoot) {
    serveStaticDir(req, res, pathname, staticRoot);
    return;
  }
  if (MODE === 'standalone') {
    sendJson(res, 503, { ok: false, error: '尚未构建独立版，请先运行: node scripts/build-standalone.mjs' });
    return;
  }
  const headers = { ...req.headers, host: `${GAME_UPSTREAM_HOST}:${GAME_UPSTREAM_PORT}` };
  const upstream = http.request(
    {
      hostname: GAME_UPSTREAM_HOST,
      port: GAME_UPSTREAM_PORT,
      path: req.url || '/',
      method: req.method || 'GET',
      headers,
    },
    (upRes) => {
      const outHeaders = { ...upRes.headers };
      if (!outHeaders['cross-origin-opener-policy']) outHeaders['cross-origin-opener-policy'] = 'same-origin';
      if (!outHeaders['cross-origin-embedder-policy']) outHeaders['cross-origin-embedder-policy'] = 'require-corp';
      res.writeHead(upRes.statusCode || 200, outHeaders);
      upRes.pipe(res);
    },
  );
  upstream.on('error', (err) => {
    sendJson(res, 502, { ok: false, error: `游戏前端服务未就绪 (${GAME_UPSTREAM_HOST}:${GAME_UPSTREAM_PORT}): ${err.message}` });
  });
  req.pipe(upstream);
}

async function handleRequest(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://localhost:${HTTP_PORT}`);

  if (req.method === 'GET' && url.pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, rooms: rooms.size, httpPort: HTTP_PORT, httpsPort: HTTPS_PORT });
  }

  if (req.method === 'POST' && url.pathname === '/api/room/create') {
    try {
      const { deck } = await readJson(req);
      if (!deck || !Array.isArray(deck.cards) || deck.cards.length !== 36) {
        return sendJson(res, 400, { ok: false, error: '无效的 36 张牌库' });
      }
      const error = deckCopyError(deck.cards);
      if (error) return sendJson(res, 400, { ok: false, error });
      let code = randomCode();
      while (rooms.has(code)) code = randomCode();
      const token = crypto.randomBytes(12).toString('hex');
      const room = {
        code,
        status: 'waiting',
        seq: 0,
        tokens: { p1: token, p2: null },
        decks: { p1: deck, p2: null },
        clients: { p1: null, p2: null },
        state: null,
        createdAt: Date.now(),
      };
      rooms.set(code, room);
      return sendJson(res, 200, { ok: true, code, token, side: 'p1', status: 'waiting' });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: String(e) });
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/room/join') {
    try {
      const { code, deck } = await readJson(req);
      const norm = String(code || '').trim().toUpperCase();
      const room = rooms.get(norm);
      if (!room) return sendJson(res, 404, { ok: false, error: `未找到房间码「${norm}」` });
      if (room.status !== 'waiting') return sendJson(res, 409, { ok: false, error: '该房间已满或正在对局中' });
      if (!deck || !Array.isArray(deck.cards) || deck.cards.length !== 36) {
        return sendJson(res, 400, { ok: false, error: '无效的 36 张牌库' });
      }
      const error = deckCopyError(deck.cards);
      if (error) return sendJson(res, 400, { ok: false, error });
      const token = crypto.randomBytes(12).toString('hex');
      room.tokens.p2 = token;
      room.decks.p2 = deck;
      room.status = 'playing';
      const firstSide = Math.random() < 0.5 ? 'player' : 'ai';
      room.state = createBattleState(room.decks.p1, room.decks.p2, firstSide, 'pvp');
      const fx = room.state.fxQueue.splice(0, room.state.fxQueue.length);
      broadcastRoom(room, fx);
      return sendJson(res, 200, {
        ok: true,
        code: room.code,
        token,
        side: 'p2',
        status: 'playing',
        state: buildPerspectiveView(room.state, 'p2', fx),
      });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: String(e) });
    }
  }

  if (req.method === 'GET' && url.pathname === '/api/room/stream') {
    const code = (url.searchParams.get('code') || '').trim().toUpperCase();
    const token = url.searchParams.get('token') || '';
    const room = rooms.get(code);
    if (!room) return sendJson(res, 404, { ok: false, error: '房间不存在' });
    const key = room.tokens.p1 === token ? 'p1' : room.tokens.p2 === token ? 'p2' : null;
    if (!key) return sendJson(res, 403, { ok: false, error: '无效房间凭证' });

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });
    room.clients[key] = res;

    const snap = {
      kind: 'room-update',
      code: room.code,
      status: room.status,
      seq: room.seq,
      myKey: key,
      state: room.state ? buildPerspectiveView(room.state, key, []) : null,
    };
    res.write(`data: ${JSON.stringify(snap)}\n\n`);

    const keepAlive = setInterval(() => {
      try { res.write(': ping\n\n'); } catch { clearInterval(keepAlive); }
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      if (room.clients[key] === res) room.clients[key] = null;
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/room/action') {
    try {
      const { code, token, cmd, val, flank } = await readJson(req);
      const room = rooms.get(String(code || '').trim().toUpperCase());
      if (!room || !room.state) return sendJson(res, 404, { ok: false, error: '房间或对局不存在' });
      const key = room.tokens.p1 === token ? 'p1' : room.tokens.p2 === token ? 'p2' : null;
      if (!key) return sendJson(res, 403, { ok: false, error: '无效凭证' });

      const actorSide = key === 'p1' ? 'player' : 'ai';
      const s = room.state;

      if (cmd === 'rematch') {
        const firstSide = Math.random() < 0.5 ? 'player' : 'ai';
        room.state = createBattleState(room.decks.p1, room.decks.p2, firstSide, 'pvp');
        const fx = room.state.fxQueue.splice(0, room.state.fxQueue.length);
        broadcastRoom(room, fx);
        return sendJson(res, 200, { ok: true });
      }

      if (cmd === 'mulligan') {
        resolveMulligan(s, val === 'redraw', actorSide);
      } else {
        if (s.activeSide !== actorSide) {
          return sendJson(res, 409, { ok: false, error: '当前不是你的回合' });
        }
        if (cmd === 'choose-house') chooseHouse(s, val);
        else if (cmd === 'archive-choice') resolveArchiveChoice(s, val === 'take');
        else if (cmd === 'pending') resolvePendingChoice(s, val);
        else if (cmd === 'cancel-pending') cancelPendingChoice(s);
        else if (cmd === 'play-hand') playHandCard(s, actorSide, val, flank);
        else if (cmd === 'discard-hand') discardHandCard(s, actorSide, val);
        else if (cmd === 'reap') reapWithCreature(s, actorSide, val);
        else if (cmd === 'fight') fightWithCreature(s, actorSide, val, flank);
        else if (cmd === 'creature-action') useCreatureAction(s, actorSide, val);
        else if (cmd === 'artifact-action') useArtifactAction(s, actorSide, val);
        else if (cmd === 'end-turn') endTurn(s);
      }

      const fx = s.fxQueue.splice(0, s.fxQueue.length);
      broadcastRoom(room, fx);
      return sendJson(res, 200, { ok: true });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: String(e) });
    }
  }

  // All non-API paths serve the static production release (or fallback to dev proxy)
  proxyToGameFrontend(req, res, url.pathname);
}

function getLanIps() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const list of Object.values(nets)) {
    for (const ni of list || []) {
      if (ni.family === 'IPv4' && !ni.internal) ips.push(ni.address);
    }
  }
  return ips;
}

function ensureSelfSignedCert(ips) {
  const dir = '/tmp/crownforge-tls';
  fs.mkdirSync(dir, { recursive: true });
  const keyPath = `${dir}/key.pem`;
  const certPath = `${dir}/cert.pem`;
  if (!fs.existsSync(keyPath) || !fs.existsSync(certPath)) {
    const san = ['DNS:localhost', 'IP:127.0.0.1', ...ips.map((ip) => `IP:${ip}`)].join(',');
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
      '-keyout', keyPath, '-out', certPath, '-days', '30',
      '-subj', '/CN=CrownForge LAN',
      '-addext', `subjectAltName=${san}`,
    ], { stdio: 'ignore' });
  }
  return { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
}

const ips = getLanIps();
const activeRoot = pickStaticRoot();
const modeLabel = activeRoot === STANDALONE_DIR
  ? 'Standalone (Engine-Free, HTTP direct)'
  : activeRoot === RELEASE_DIR
    ? 'ForgeAX Engine Release (HTTPS WebGPU-ready)'
    : `Dev Proxy -> ${GAME_UPSTREAM_HOST}:${GAME_UPSTREAM_PORT}`;

const httpServer = http.createServer(handleRequest);
httpServer.listen(HTTP_PORT, '0.0.0.0', () => {
  console.log(`CrownForge Gateway + PvP Server [${modeLabel}]`);
  console.log(`  Local HTTP: http://127.0.0.1:${HTTP_PORT}/`);
  for (const ip of ips) console.log(`  LAN HTTP:   http://${ip}:${HTTP_PORT}/`);
});

try {
  const tls = ensureSelfSignedCert(ips);
  const httpsServer = https.createServer(tls, handleRequest);
  httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
    for (const ip of ips) console.log(`  LAN HTTPS:  https://${ip}:${HTTPS_PORT}/`);
  });
} catch (err) {
  console.error('HTTPS setup skipped:', err);
}
