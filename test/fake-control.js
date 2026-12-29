// @ts-check

/**
 * A fake Nortif Control API for the tests: the token routes the nodes use, with the shapes of the public OpenAPI
 * document. Only for 127.0.0.1; IDs are made up.
 */

const http = require('node:http');
const { randomUUID } = require('node:crypto');

const TOKEN = 'nt_test_token_0123456789';
const STATION = '11111111-1111-4111-8111-111111111111';
const DRIVE = '22222222-2222-4222-8222-222222222222';
const SENSE = '33333333-3333-4333-8333-333333333333';

/** @param {number} position @param {string} [state] */
function telemetry(position, state = 'idle', target = null) {
  return {
    ts: new Date().toISOString(),
    rotators: [
      { ch: 1, state, position_deg: position, target_deg: target, current_a: 0 },
      { ch: 2, state: 'idle', position_deg: 10, target_deg: null, current_a: 0 },
    ],
  };
}

/** @param {number} [port] 0 for any free port */
function startFake(port = 0) {
  const state = {
    /** @type {{ body: any, idempotencyKey: string | undefined, at: number }[]} */
    commands: [],
    /** Every request, whatever its path or token. */
    requests: 0,
    liveRequests: 0,
    /** @type {(string | undefined)[]} Last-Event-ID of each live request. */
    lastEventIds: [],
    liveOpen: 0,
    maxLiveOpen: 0,
    /** Answer the next n commands with 429. */
    next429: 0,
    /** Drive firmware 0.1.54 or later: rotate with `targets`; older answers 409 conflict. */
    targetsSupported: true,
    /** @type {{ status: number, code: string } | null} Answer every command with this problem. */
    commandFail: null,
    retryAfterS: 1,
    /** Report accepted, then `finish`, for every command through the live stream. */
    autoComplete: true,
    /** Final status the Drive reports for every command. */
    finish: { status: 'done', code: /** @type {string | null} */ (null) },
    online: true,
    position: 100,
  };
  /** @type {Set<http.ServerResponse>} */
  const live = new Set();
  let eventId = 0;

  /** @param {http.ServerResponse} res @param {string} event @param {unknown} data */
  function write(res, event, data) {
    eventId += 1;
    res.write(`id: ${eventId}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  /** @param {string} event @param {unknown} data */
  function push(event, data) {
    for (const res of live) write(res, event, data);
  }

  /** @param {http.ServerResponse} res @param {number} status @param {string} code @param {Record<string, string>} [headers] */
  function problem(res, status, code, headers = {}) {
    res.writeHead(status, { 'content-type': 'application/problem+json', ...headers });
    res.end(JSON.stringify({ type: `https://docs.nortif.com/api/errors/${code}`, title: code, status, code }));
  }

  /** @param {http.ServerResponse} res @param {number} status @param {unknown} body */
  function json(res, status, body) {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  }

  const server = http.createServer((req, res) => {
    state.requests += 1;
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (req.headers.authorization !== `Bearer ${TOKEN}`) {
      if (url.pathname.endsWith('/live')) state.liveRequests += 1;
      problem(res, 401, 'unauthorized');
      return;
    }
    const p = url.pathname;
    if (req.method === 'GET' && p === '/v1/me') return json(res, 200, { name: 'Alex Smith', callsign: 'N0CALL' });
    if (req.method === 'GET' && p === '/v1/stations') {
      return json(res, 200, [{ id: STATION, name: 'Home', callsign: 'N0CALL', role: 'owner' }]);
    }
    if (req.method === 'GET' && p === `/v1/stations/${STATION}`) {
      return json(res, 200, { id: STATION, name: 'Home', callsign: 'N0CALL', role: 'owner' });
    }
    if (req.method === 'GET' && p === `/v1/stations/${STATION}/devices`) {
      return json(res, 200, [
        { id: DRIVE, uid: 'drv-a0b1c2d3e4f5', type: 'drive', online: state.online },
        { id: SENSE, uid: 'sns-000000000001', type: 'sense', online: true },
      ]);
    }
    if (req.method === 'GET' && p === `/v1/devices/${DRIVE}`) {
      return json(res, 200, { id: DRIVE, uid: 'drv-a0b1c2d3e4f5', name: 'Tower', online: state.online });
    }
    if (req.method === 'GET' && p === `/v1/devices/${DRIVE}/state`) {
      return json(res, 200, { device_id: DRIVE, online: state.online, telemetry: telemetry(state.position) });
    }
    if (req.method === 'GET' && p === `/v1/stations/${STATION}/live`) {
      state.liveRequests += 1;
      state.lastEventIds.push(/** @type {string | undefined} */ (req.headers['last-event-id']));
      state.liveOpen += 1;
      state.maxLiveOpen = Math.max(state.maxLiveOpen, state.liveOpen);
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      res.write(': hello\n\n');
      write(res, 'status', { type: 'status', device_id: DRIVE, online: state.online, fw_version: '0.1.60' });
      write(res, 'state', { type: 'state', device_id: DRIVE, state: telemetry(state.position) });
      live.add(res);
      req.on('close', () => {
        live.delete(res);
        state.liveOpen -= 1;
      });
      return;
    }
    if (req.method === 'POST' && p === `/v1/devices/${DRIVE}/commands`) {
      let raw = '';
      req.on('data', (c) => {
        raw += c;
      });
      req.on('end', () => {
        if (state.next429 > 0) {
          state.next429 -= 1;
          problem(res, 429, 'too_many_requests', { 'retry-after': String(state.retryAfterS) });
          return;
        }
        const body = JSON.parse(raw);
        if (state.commandFail) {
          problem(res, state.commandFail.status, state.commandFail.code);
          return;
        }
        if (!state.targetsSupported && body.args?.targets) {
          problem(res, 409, 'conflict');
          return;
        }
        const key = /** @type {string | undefined} */ (req.headers['idempotency-key']);
        state.commands.push({ body, idempotencyKey: key, at: Date.now() });
        const command = {
          id: randomUUID(),
          device_id: DRIVE,
          name: body.name,
          args: body.args ?? {},
          status: 'sent',
          code: null,
        };
        json(res, 202, command);
        if (state.autoComplete) {
          setTimeout(
            () => push('command', { type: 'command', device_id: DRIVE, command: { ...command, status: 'accepted' } }),
            20,
          );
          setTimeout(
            () => push('command', { type: 'command', device_id: DRIVE, command: { ...command, ...state.finish } }),
            40,
          );
        }
      });
      return;
    }
    problem(res, 404, 'not_found');
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const address = /** @type {import('node:net').AddressInfo} */ (server.address());
      resolve({
        url: `http://127.0.0.1:${address.port}`,
        state,
        push,
        telemetry,
        /** Ends every open live stream (the client must reconnect). */
        dropLive() {
          for (const res of live) res.end();
        },
        close() {
          for (const res of live) res.destroy();
          return new Promise((r) => server.close(() => r(undefined)));
        },
      });
    });
  });
}

module.exports = { startFake, TOKEN, STATION, DRIVE };
