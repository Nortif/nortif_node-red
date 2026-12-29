// @ts-check

/**
 * Nortif nodes for Node-RED: nortif-account (config), nortif-state, nortif-rotate and nortif-get.
 * Every request goes to the public Nortif Control API with the personal API token of the account node.
 */

const { ControlClient, NortifApiError, apiBaseUrl } = require('../lib/api');
const { StationStream, rotatorOf } = require('../lib/live');
const { Shaper } = require('../lib/shaper');
const { createHash } = require('node:crypto');
const pkg = require('../package.json');

/** @typedef {InstanceType<typeof ControlClient>} Client */
/** @typedef {InstanceType<typeof StationStream>} Stream */

/** Command statuses after which nothing changes any more. */
const FINAL_STATUSES = new Set(['done', 'failed', 'rejected', 'expired', 'device_offline']);

/** Node-RED's placeholder for a password credential that is set but not shown in the editor. */
const PASSWORD_PLACEHOLDER = '__PWRD__';

/** @param {any} RED */
module.exports = (RED) => {
  /** Live streams by API address, token hash and station, shared by the account nodes. */
  /** @type {Map<string, Stream>} */
  const sharedStreams = new Map();

  const userAgent = () => {
    let red = '';
    try {
      red = ` node-red/${RED.version()}`;
    } catch {
      // Older runtimes or the test helper.
    }
    return `nortif-node-red/${pkg.version}${red}`;
  };

  /** @param {string} key @param {Record<string, unknown>} [vars] */
  const t = (key, vars) => RED._(`nortif.${key}`, vars);

  /**
   * Node status for a link state of the live stream.
   * @param {import('../lib/live').LinkState} link
   */
  function linkStatus(link) {
    switch (link) {
      case 'live':
        return { fill: 'green', shape: 'dot', text: t('status.live') };
      case 'connecting':
        return { fill: 'yellow', shape: 'ring', text: t('status.connecting') };
      case 'rate_limited':
        return { fill: 'yellow', shape: 'ring', text: t('status.rateLimited') };
      case 'unreachable':
        return { fill: 'red', shape: 'ring', text: t('status.unreachable') };
      case 'unauthorized':
        return { fill: 'red', shape: 'dot', text: t('status.unauthorized') };
      case 'forbidden':
        return { fill: 'red', shape: 'dot', text: t('status.forbidden') };
      case 'not_found':
        return { fill: 'red', shape: 'dot', text: t('status.notFound') };
      default:
        return {};
    }
  }

  /**
   * A short text for an API error, never with the token.
   * @param {unknown} e
   */
  function errorText(e) {
    if (e instanceof NortifApiError) {
      if (e.status === 401) return t('error.unauthorized');
      if (e.status === 403) return t('error.forbidden');
      if (e.status === 429) return t('error.rateLimited');
      if (e.code === 'device_offline') return t('error.deviceOffline');
      if (e.code === 'network') return t('error.unreachable');
      return `${e.message} (${e.code})`;
    }
    return e instanceof Error ? e.message : String(e);
  }

  // ---------------------------------------------------------------------------------------------- nortif-account

  /** @this {any} @param {any} config */
  function NortifAccountNode(config) {
    RED.nodes.createNode(this, config);
    this.name = config.name;
    // The address never comes from the flow: an older flow may still hold a `url`, which is ignored.
    this.url = apiBaseUrl();
    const token = this.credentials?.token;
    /** @type {Client | null} */
    this.client = null;
    /** @type {string | null} */
    this.configError = null;
    if (!token) {
      this.configError = t('error.noToken');
    } else {
      try {
        this.client = new ControlClient({ baseUrl: this.url, token, userAgent: userAgent() });
      } catch (e) {
        this.configError = errorText(e);
      }
    }
    /** @type {Set<Stream>} */
    const used = new Set();

    /**
     * The live stream of a station, shared with every account node that has the same API address and token, so
     * two account nodes with one token never open more streams than one would. Opened by its first subscriber.
     * @param {string} stationId
     * @returns {Stream | null}
     */
    this.stream = (stationId) => {
      const client = this.client;
      if (!client) return null;
      const key = `${client.baseUrl.href}|${createHash('sha256').update(client.token).digest('hex')}|${stationId}`;
      let s = sharedStreams.get(key);
      if (!s) {
        s = new StationStream({
          client,
          stationId,
          log: { warn: (m) => this.warn(m), debug: (m) => this.debug(m) },
        });
        sharedStreams.set(key, s);
      }
      used.add(s);
      return s;
    };

    this.on('close', (/** @type {() => void} */ done) => {
      // The nodes using a stream unsubscribe when they close; a stream with no listener left is closed here.
      setImmediate(() => {
        Promise.all([...used].filter((s) => s.listeners.size === 0).map((s) => s.stop())).finally(() => {
          used.clear();
          done();
        });
      });
    });
  }

  RED.nodes.registerType('nortif-account', NortifAccountNode, {
    credentials: { token: { type: 'password' } },
  });

  /**
   * Editor helper: lists the account, stations, Drives and a Drive's details for the dialogs. Uses the token
   * typed in the dialog, or the one stored for a deployed account node. Never returns the token.
   */
  RED.httpAdmin.post(
    '/nortif-account/query',
    RED.auth.needsPermission('nortif-account.write'),
    async (/** @type {any} */ req, /** @type {any} */ res) => {
      const body = req.body || {};
      let token = typeof body.token === 'string' && body.token !== PASSWORD_PLACEHOLDER ? body.token.trim() : '';
      if (!token && typeof body.id === 'string') token = RED.nodes.getCredentials(body.id)?.token || '';
      if (!token) {
        res.json({ error: { code: 'no_token', message: t('error.noToken') } });
        return;
      }
      try {
        // Never an address from the request: it would let the editor send a stored token anywhere.
        const client = new ControlClient({ baseUrl: apiBaseUrl(), token, userAgent: userAgent() });
        let result;
        switch (body.what) {
          case 'me':
            result = await client.me();
            break;
          case 'stations':
            result = await client.stations();
            break;
          case 'devices': {
            // Only Drives take requests; their names come from the Drive detail (at most 10, to save requests).
            const list = /** @type {any[]} */ (await client.stationDevices(String(body.stationId || '')));
            const drives = list.filter((d) => d.type === 'drive');
            result = await Promise.all(
              drives.map(async (d, i) => {
                if (i >= 10) return { id: d.id, uid: d.uid, online: d.online, name: null };
                const detail = await client.device(d.id).catch(() => null);
                return { id: d.id, uid: d.uid, online: d.online, name: detail?.name ?? null };
              }),
            );
            break;
          }
          case 'device':
            result = await client.device(String(body.deviceId || ''));
            break;
          default:
            res.status(400).json({ error: { code: 'bad_request', message: 'Unknown query' } });
            return;
        }
        res.json({ result });
      } catch (e) {
        const status = e instanceof NortifApiError ? e.status : 0;
        const code = e instanceof NortifApiError ? e.code : 'error';
        res.json({ error: { status, code, message: errorText(e) } });
      }
    },
  );

  /**
   * The account node, with a usable client, or an error text.
   * @param {string} accountId
   */
  function accountOf(accountId) {
    const account = RED.nodes.getNode(accountId);
    if (!account) return { error: t('error.noAccount') };
    if (!account.client) return { error: account.configError || t('error.noToken') };
    return { account };
  }

  // ------------------------------------------------------------------------------------------------ nortif-state

  /** @this {any} @param {any} config */
  function NortifStateNode(config) {
    RED.nodes.createNode(this, config);
    const node = this;
    const deviceId = String(config.device || '');
    const channels = config.channel === 'all' ? [1, 2] : [Number(config.channel) === 2 ? 2 : 1];
    const deadband = Math.max(0, Number(config.deadband ?? 1) || 0);
    const every = config.send === 'all';
    const topic = config.topic || '';

    const { account, error } = accountOf(config.account);
    if (!account) {
      node.status({ fill: 'red', shape: 'dot', text: error });
      return;
    }
    if (!config.station || !deviceId) {
      node.status({ fill: 'red', shape: 'dot', text: t('error.noDrive') });
      return;
    }
    const stream = account.stream(config.station);
    let online = /** @type {boolean | undefined} */ (undefined);
    /** @type {any} */
    let telemetry;
    /** @type {Map<number, { online: boolean | undefined, state: string | undefined, position: number | null | undefined, target: number | null | undefined }>} */
    const last = new Map();

    /** @param {number} ch @param {boolean} force */
    function emit(ch, force) {
      const r = rotatorOf(telemetry, ch);
      // Wait for the Drive's first report, unless it is offline (then its last report may never come).
      if (telemetry === undefined && online !== false) return;
      const now = {
        online,
        state: r?.state,
        position: r ? r.position_deg : undefined,
        target: r ? (r.target_deg ?? null) : undefined,
      };
      const prev = last.get(ch);
      const moved =
        prev === undefined ||
        (now.position == null) !== (prev.position == null) ||
        (now.position != null && prev.position != null && Math.abs(now.position - prev.position) >= deadband);
      const changed =
        prev === undefined ||
        prev.online !== now.online ||
        prev.state !== now.state ||
        prev.target !== now.target ||
        moved;
      if (!force && !changed) return;
      if (moved || prev === undefined) last.set(ch, now);
      else last.set(ch, { ...now, position: prev.position });
      const state = r?.state ?? null;
      node.send({
        topic: topic || `nortif/${deviceId}/${ch}`,
        payload: {
          device_id: deviceId,
          ch,
          online: online ?? null,
          state,
          moving: state === 'moving_cw' || state === 'moving_ccw' || state === 'stopping',
          fault: state === 'fault',
          position_deg: r?.position_deg ?? null,
          target_deg: r?.target_deg ?? null,
        },
        telemetry: telemetry ?? null,
      });
    }

    const unsubscribe = stream.subscribe((/** @type {import('../lib/live').LiveMessage} */ m) => {
      if (m.type === 'link') {
        if (m.link !== 'live') node.status(linkStatus(m.link));
        else node.status(online === false ? offlineStatus() : linkStatus('live'));
        if (m.link === 'unauthorized' || m.link === 'forbidden') node.error(m.error || linkStatus(m.link).text);
        return;
      }
      if (!('deviceId' in m) || m.deviceId !== deviceId) return;
      if (m.type === 'status') {
        online = m.online;
        node.status(online ? linkStatus('live') : offlineStatus());
        for (const ch of channels) emit(ch, false);
      } else if (m.type === 'state') {
        telemetry = m.telemetry;
        for (const ch of channels) emit(ch, every);
      } else if (m.type === 'removed') {
        online = false;
        node.status({ fill: 'red', shape: 'dot', text: t('status.removed') });
      }
    });

    function offlineStatus() {
      return { fill: 'grey', shape: 'dot', text: t('status.offline') };
    }

    node.on('close', () => unsubscribe());
  }

  RED.nodes.registerType('nortif-state', NortifStateNode);

  // ----------------------------------------------------------------------------------------------- nortif-rotate

  /**
   * What a message asks nortif-rotate to do.
   * @param {any} payload
   * @returns {{ kind: 'move', az?: number, el?: number } | { kind: 'stop' } | { kind: 'preset', preset: string }
   *   | { kind: 'clear_fault' } | { kind: 'invalid', reason: string }}
   */
  function parseRotate(payload) {
    if (typeof payload === 'number' || (typeof payload === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(payload))) {
      return { kind: 'move', az: Number(payload) };
    }
    if (typeof payload === 'string') {
      const word = payload.trim().toLowerCase();
      if (word === 'stop') return { kind: 'stop' };
      if (word === 'clear_fault') return { kind: 'clear_fault' };
      return { kind: 'invalid', reason: t('error.badPayload') };
    }
    if (payload && typeof payload === 'object') {
      const command = typeof payload.command === 'string' ? payload.command.toLowerCase() : undefined;
      if (command === 'stop') return { kind: 'stop' };
      if (command === 'clear_fault') return { kind: 'clear_fault' };
      if (command === 'preset' || command === 'goto_preset' || (command === undefined && 'preset' in payload)) {
        const preset = String(payload.preset ?? '').trim();
        if (!preset || preset.length > 16) return { kind: 'invalid', reason: t('error.badPreset') };
        return { kind: 'preset', preset };
      }
      if (command === undefined || command === 'rotate' || command === 'move') {
        const az = payload.azimuth ?? payload.az;
        const el = payload.elevation ?? payload.el;
        const hasAz = !(az === undefined || az === null || az === '');
        const hasEl = !(el === undefined || el === null || el === '');
        if (!hasAz && !hasEl) return { kind: 'invalid', reason: t('error.badPayload') };
        // An elevation alone moves only the elevation rotator (the dashboard elevation gauge sends it).
        return {
          kind: 'move',
          ...(hasAz ? { az: Number(az) } : {}),
          ...(hasEl ? { el: Number(el) } : {}),
        };
      }
    }
    return { kind: 'invalid', reason: t('error.badPayload') };
  }

  /** @this {any} @param {any} config */
  function NortifRotateNode(config) {
    RED.nodes.createNode(this, config);
    const node = this;
    const deviceId = String(config.device || '');
    /** @type {1 | 2} */
    const azCh = Number(config.azimuthChannel) === 2 ? 2 : 1;
    /** @type {1 | 2 | null} */
    const elCh =
      config.elevationChannel === '1' || config.elevationChannel === '2'
        ? /** @type {1|2} */ (Number(config.elevationChannel))
        : null;
    const shaper = new Shaper({
      deadbandDeg: Math.max(0, Number(config.deadband ?? 1) || 0),
      minIntervalMs: Math.max(1, Number(config.interval ?? 2) || 2) * 1000,
      deadlineMs: Math.min(60, Math.max(1, Number(config.deadline ?? 10) || 10)) * 1000,
    });

    const { account, error } = accountOf(config.account);
    if (!account) {
      node.status({ fill: 'red', shape: 'dot', text: error });
      node.on('input', (/** @type {any} */ _msg, /** @type {any} */ _send, /** @type {(e?: unknown) => void} */ done) =>
        done(new Error(error)),
      );
      return;
    }
    if (!config.station || !deviceId) {
      node.status({ fill: 'red', shape: 'dot', text: t('error.noDrive') });
      node.on('input', (/** @type {any} */ _msg, /** @type {any} */ _send, /** @type {(e?: unknown) => void} */ done) =>
        done(new Error(t('error.noDrive'))),
      );
      return;
    }
    /** @type {Client} */
    const client = account.client;
    const stream = account.stream(config.station);
    /** Commands this node sent, by ID, waiting for their final status from the live stream. */
    const sent = new Map();
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    let closed = false;
    let sending = false;
    // Set when the Drive refused a move of both rotators in one command (firmware before 0.1.54).
    let onePerRotator = false;

    const unsubscribe = stream.subscribe((/** @type {import('../lib/live').LiveMessage} */ m) => {
      if (m.type === 'link') {
        if (m.link !== 'live') node.status(linkStatus(m.link));
        return;
      }
      if (m.type !== 'command' || m.deviceId !== deviceId) return;
      const id = m.command?.id;
      if (!id || !sent.has(id)) return;
      report(m.command);
    });

    /** @param {any} command */
    function report(command) {
      node.send([null, { topic: config.topic || `nortif/${deviceId}`, payload: command }]);
      if (FINAL_STATUSES.has(command.status)) {
        sent.delete(command.id);
        // A newer move replaced this one on the Drive: normal when moves follow each other, and the newer
        // move reports its own progress, so the status is left as it is.
        if (command.status === 'failed' && command.code === 'superseded') return;
        if (command.status === 'done') node.status({ fill: 'green', shape: 'dot', text: t('status.done') });
        else
          node.status({
            fill: 'red',
            shape: 'ring',
            text: `${command.status}${command.code ? `: ${command.code}` : ''}`,
          });
      }
      // Keep the list short if the stream misses a final status.
      if (sent.size > 50) sent.delete(sent.keys().next().value);
    }

    /** Position of the rotator from the live stream, for the shaper's deadband: the axes that are known. */
    function position() {
      const telemetry = stream.drive(deviceId)?.telemetry;
      const az = rotatorOf(telemetry, azCh)?.position_deg;
      const el = elCh === null ? undefined : rotatorOf(telemetry, elCh)?.position_deg;
      /** @type {import('../lib/shaper').Target} */
      const p = {};
      if (typeof az === 'number') p.az = az;
      if (typeof el === 'number') p.el = el;
      return p.az === undefined && p.el === undefined ? undefined : p;
    }

    /** Status text of a move: `→ 120°`, `→ 120° / 30°`, or the elevation alone. @param {import('../lib/shaper').Target} target */
    function moveText(target) {
      if (target.az === undefined) return t('status.toElevation', { el: target.el });
      return target.el === undefined ? `→ ${target.az}°` : `→ ${target.az}° / ${target.el}°`;
    }

    /**
     * Sends one command and reports the answer.
     * @param {import('../lib/api').CommandRequest} command
     */
    async function post(command) {
      const accepted = await client.sendCommand(deviceId, command);
      sent.set(accepted.id, true);
      node.send([{ topic: config.topic || `nortif/${deviceId}`, payload: accepted }, null]);
      return accepted;
    }

    function schedule() {
      clearTimeout(timer);
      if (closed || sending) return;
      const now = Date.now();
      const wake = shaper.nextWake(now);
      if (wake === null) return;
      timer = setTimeout(tick, Math.max(0, wake - now));
    }

    /**
     * The commands of an action: one, or one per rotator once the Drive refused a move of both in one command.
     * @param {import('../lib/shaper').Action} action
     * @returns {import('../lib/api').CommandRequest[]}
     */
    function commandsOf(action) {
      if (action.kind === 'stop') return [{ name: 'stop', args: elCh === null ? { ch: azCh } : {} }];
      /** @type {{ ch: 1 | 2, deg: number }[]} */
      const targets = [];
      // The elevation alone is only queued when the node has an elevation rotator.
      if (action.target.az !== undefined) targets.push({ ch: azCh, deg: action.target.az });
      if (action.target.el !== undefined && elCh !== null) targets.push({ ch: elCh, deg: action.target.el });
      if (targets.length > 1 && !onePerRotator) {
        return [{ name: 'rotate', args: { targets }, expires_in_s: action.expiresInS }];
      }
      return targets.map((one) => ({ name: 'rotate', args: one, expires_in_s: action.expiresInS }));
    }

    async function tick() {
      if (closed || sending) return;
      const now = Date.now();
      const r = shaper.poll(now);
      if (r.kind === 'expired') {
        node.warn(t('warn.expired', { target: moveText(r.target).replace(/^→ /, '') }));
        schedule();
        return;
      }
      if (r.kind !== 'send') {
        schedule();
        return;
      }
      const action = r.action;
      let commands = commandsOf(action);
      /** @type {import('../lib/api').CommandRequest | undefined} */
      let current;
      sending = true;
      try {
        if (action.kind === 'rotate') {
          node.status({ fill: 'blue', shape: 'dot', text: moveText(action.target) });
        } else {
          node.status({ fill: 'blue', shape: 'dot', text: t('status.stopping') });
        }
        try {
          for (current of commands) await post(current);
        } catch (e) {
          // Drive firmware before 0.1.54 answers 409 to `targets`: send one rotate per rotator from now on.
          const refused =
            e instanceof NortifApiError &&
            e.status === 409 &&
            e.code !== 'device_offline' &&
            commands.some((c) => c.args !== undefined && 'targets' in c.args);
          if (!refused) throw e;
          onePerRotator = true;
          commands = commandsOf(action);
          for (current of commands) await post(current);
        }
      } catch (e) {
        if (e instanceof NortifApiError && e.status === 429) {
          shaper.rateLimited(action, e.retryAfterMs ?? 5000, Date.now());
          node.status({ fill: 'yellow', shape: 'ring', text: t('status.rateLimited') });
        } else {
          node.status({ fill: 'red', shape: 'ring', text: errorText(e) });
          node.error(errorText(e), { payload: current });
        }
      } finally {
        sending = false;
      }
      schedule();
    }

    node.on(
      'input',
      async (
        /** @type {any} */ msg,
        /** @type {(m: any) => void} */ _send,
        /** @type {(e?: unknown) => void} */ done,
      ) => {
        const req = parseRotate(msg.payload);
        if (req.kind === 'invalid') {
          done(new Error(req.reason));
          return;
        }
        if (req.kind === 'move') {
          if (
            (req.az !== undefined && !Number.isFinite(req.az)) ||
            (req.el !== undefined && !Number.isFinite(req.el))
          ) {
            done(new Error(t('error.badPayload')));
            return;
          }
          if (req.el !== undefined && elCh === null) {
            done(new Error(t('error.noElevation')));
            return;
          }
          if (req.el !== undefined && (req.el < 0 || req.el > 180)) {
            done(new Error(t('error.badElevation')));
            return;
          }
          /** @type {import('../lib/shaper').Target} */
          const target = {};
          // An azimuth outside 0-360 is the same direction: -10 is 350.
          if (req.az !== undefined) target.az = Math.round((((req.az % 360) + 360) % 360) * 100) / 100;
          if (req.el !== undefined) target.el = req.el;
          shaper.requestMove(target, Date.now(), position());
          schedule();
          done();
          return;
        }
        if (req.kind === 'stop') {
          shaper.requestStop();
          // Stop goes first, even while another command is being sent.
          if (sending) {
            done();
            return;
          }
          clearTimeout(timer);
          await tick();
          done();
          return;
        }
        // Presets and clear fault are sent at once; they are rare and not merged.
        shaper.cancelMove();
        /** @type {import('../lib/api').CommandRequest} */
        const command =
          req.kind === 'preset'
            ? { name: 'goto_preset', args: { preset: req.preset } }
            : { name: 'clear_fault', args: elCh === null ? { ch: azCh } : {} };
        try {
          await post(command);
          done();
        } catch (e) {
          node.status({ fill: 'red', shape: 'ring', text: errorText(e) });
          done(new Error(errorText(e)));
        }
      },
    );

    node.on('close', () => {
      closed = true;
      clearTimeout(timer);
      unsubscribe();
    });
  }

  RED.nodes.registerType('nortif-rotate', NortifRotateNode);

  // -------------------------------------------------------------------------------------------------- nortif-get

  /** @this {any} @param {any} config */
  function NortifGetNode(config) {
    RED.nodes.createNode(this, config);
    const { account, error } = accountOf(config.account);
    if (!account) this.status({ fill: 'red', shape: 'dot', text: error });

    this.on(
      'input',
      async (
        /** @type {any} */ msg,
        /** @type {(m: any) => void} */ send,
        /** @type {(e?: unknown) => void} */ done,
      ) => {
        if (!account) {
          done(new Error(error));
          return;
        }
        /** @type {Client} */
        const client = account.client;
        const stationId = String(msg.station_id || config.station || '');
        const deviceId = String(msg.device_id || config.device || '');
        const what = String(msg.what || config.what || 'device');
        try {
          let result;
          switch (what) {
            case 'me':
              result = await client.me();
              break;
            case 'stations':
              result = await client.stations();
              break;
            case 'station':
              if (!stationId) throw new Error(t('error.noStation'));
              result = await client.station(stationId);
              break;
            case 'devices':
              if (!stationId) throw new Error(t('error.noStation'));
              result = await client.stationDevices(stationId);
              break;
            case 'device':
              if (!deviceId) throw new Error(t('error.noDrive'));
              result = await client.device(deviceId);
              break;
            case 'state':
              if (!deviceId) throw new Error(t('error.noDrive'));
              result = await client.deviceState(deviceId);
              break;
            default:
              throw new Error(t('error.badWhat'));
          }
          this.status({});
          msg.payload = result;
          send(msg);
          done();
        } catch (e) {
          this.status({ fill: 'red', shape: 'ring', text: errorText(e) });
          done(e instanceof NortifApiError ? new Error(errorText(e)) : e);
        }
      },
    );
  }

  RED.nodes.registerType('nortif-get', NortifGetNode);
};
