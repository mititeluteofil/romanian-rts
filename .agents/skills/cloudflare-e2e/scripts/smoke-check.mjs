#!/usr/bin/env node
/**
 * Deterministic live smoke test for the isolated Cloudflare E2E Worker.
 * Checks:
 *  1. Static game HTML served at `/` (HTTP 200)
 *  2. `/relay` rejects non-WebSocket HTTP requests with 426
 *  3. Two real WebSocket peers join a fresh MatchRoom Durable Object,
 *     exchange a lockstep turn with matching state hashes, and receive
 *     the merged turn packet with `desync === false`.
 *
 * Usage:
 *   node .agents/skills/cloudflare-e2e/scripts/smoke-check.mjs [baseUrl]
 */

const baseUrl = (
  process.argv[2] ||
  process.env.E2E_BASE_URL ||
  'https://romanian-rts-e2e.mititelu-teofil.workers.dev'
).replace(/\/+$/, '');

function assertSafeE2eUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    console.error('Refusing to run smoke test against invalid URL:', rawUrl);
    process.exit(1);
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'romanian-rts.mititelu-teofil.workers.dev' || host.startsWith('romanian-rts.')) {
    console.error('Refusing to run smoke test against live production Worker URL:', rawUrl);
    process.exit(1);
  }
}

assertSafeE2eUrl(baseUrl);

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function checkHttp() {
  const t0 = performance.now();
  const res = await fetch(`${baseUrl}/`);
  const html = await res.text();
  const httpMs = Math.round(performance.now() - t0);
  assert(res.status === 200, `GET / expected 200, got ${res.status}`);
  assert(html.includes('id="game"'), 'GET / response missing #game container');
  console.log(`PASS GET / -> 200 (${html.length} bytes, ${httpMs} ms)`);

  const relayRes = await fetch(`${baseUrl}/relay?room=smoke-http`);
  const relayText = await relayRes.text();
  assert(relayRes.status === 426, `GET /relay expected 426, got ${relayRes.status}`);
  assert(
    relayText.includes('WebSocket upgrade'),
    `GET /relay unexpected body: ${relayText}`,
  );
  console.log(`PASS GET /relay -> 426 (${relayText})`);
}

function openPeer(wsUrl, roomId, player, create) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const inbox = [];
    let waiter = null;

    let opened = false;
    let closedErr = null;

    const failWaiter = (err) => {
      if (!closedErr) closedErr = err;
      if (waiter) {
        const w = waiter;
        waiter = null;
        clearTimeout(w.t);
        w.rej(err);
      }
    };

    const timer = setTimeout(() => {
      ws.close();
      reject(new Error(`Timeout opening WebSocket for ${player}`));
    }, 10_000);

    ws.addEventListener('open', () => {
      opened = true;
      clearTimeout(timer);
      ws.send(JSON.stringify({ type: 'join', roomId, player, seed: 1600, create }));
      resolve({
        ws,
        nextMessage(predicate, timeoutMs = 10_000) {
          const idx = inbox.findIndex(predicate);
          if (idx >= 0) return Promise.resolve(inbox.splice(idx, 1)[0]);
          if (closedErr) return Promise.reject(closedErr);
          return new Promise((res, rej) => {
            const t = setTimeout(() => {
              waiter = null;
              rej(new Error(`Timeout waiting for message on ${player}`));
            }, timeoutMs);
            waiter = { predicate, res, rej, t };
          });
        },
        close() {
          try {
            ws.close();
          } catch {
            // ignore
          }
        },
      });
    });

    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (waiter && waiter.predicate(msg)) {
        const w = waiter;
        waiter = null;
        clearTimeout(w.t);
        w.res(msg);
      } else {
        inbox.push(msg);
      }
    });

    ws.addEventListener('error', (err) => {
      const wsErr = new Error(`WebSocket error for ${player}: ${err?.message ?? 'unknown'}`);
      clearTimeout(timer);
      if (!opened) reject(wsErr);
      else failWaiter(wsErr);
    });

    ws.addEventListener('close', (ev) => {
      const wsErr = new Error(`WebSocket closed for ${player} (code=${ev.code}, reason=${ev.reason || 'none'})`);
      clearTimeout(timer);
      if (!opened) reject(wsErr);
      else failWaiter(wsErr);
    });
  });
}

async function checkDurableObjectLockstep() {
  const roomId = `E2E${Date.now().toString(36).toUpperCase().slice(-6)}`;
  const wsUrl = `${baseUrl.replace(/^http/, 'ws')}/relay?room=${encodeURIComponent(roomId)}`;

  const p1 = await openPeer(wsUrl, roomId, 'HostVoievod', true);
  let p2;
  try {
    const w1 = await p1.nextMessage((m) => m.type === 'welcome');
    assert(w1.you === 'HostVoievod', `Unexpected host welcome: ${JSON.stringify(w1)}`);

    p2 = await openPeer(wsUrl, roomId, 'GuestVoievod', false);
    const w2 = await p2.nextMessage((m) => m.type === 'welcome');
    assert(w2.you === 'GuestVoievod', `Unexpected guest welcome: ${JSON.stringify(w2)}`);

    const joined = await p1.nextMessage(
      (m) => m.type === 'joined' && Array.isArray(m.players) && m.players.length === 2,
    );
    assert(joined.seed === 1600, `Expected seed 1600, got ${joined.seed}`);
    assert(
      joined.players.includes('HostVoievod') && joined.players.includes('GuestVoievod'),
      `Unexpected players list: ${JSON.stringify(joined.players)}`,
    );

    // Host starts the match so MatchRoom accepts lockstep turn packets.
    p1.ws.send(
      JSON.stringify({
        type: 'start',
        settings: { peaceful: false, difficulty: 'normal', mapScale: 1, includeOltenia: false },
      }),
    );
    const [s1, s2] = await Promise.all([
      p1.nextMessage((m) => m.type === 'start'),
      p2.nextMessage((m) => m.type === 'start'),
    ]);
    assert(s1.seed === 1600 && s2.seed === 1600, 'Start seed mismatch');

    const t0 = performance.now();
    p1.ws.send(JSON.stringify({ type: 'turn', turn: 2, cmds: [], hash: 123456 }));
    p2.ws.send(JSON.stringify({ type: 'turn', turn: 2, cmds: [], hash: 123456 }));

    const [t1, t2] = await Promise.all([
      p1.nextMessage((m) => m.type === 'turn' && m.turn === 2),
      p2.nextMessage((m) => m.type === 'turn' && m.turn === 2),
    ]);
    const rttMs = Math.round(performance.now() - t0);

    assert(t1.desync === false && t2.desync === false, 'Expected desync === false');
    console.log(
      `PASS WS /relay?room=${roomId} -> 2-peer MatchRoom lobby+start+turn synced (desync=false, ${rttMs} ms)`,
    );
  } finally {
    p1.close();
    p2?.close();
  }
}

async function main() {
  console.log(`Running Cloudflare E2E smoke check against ${baseUrl}`);
  await checkHttp();
  await checkDurableObjectLockstep();
  console.log('ALL CLOUDFLARE E2E SMOKE CHECKS PASSED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
