// @ts-check

const { SseParser } = require('./sse');
const { NortifApiError } = require('./api');

/** Reconnect pauses: 1 s doubling to 30 s, as the Station Bridge. */
const BACKOFF_MIN_MS = 1000;
const BACKOFF_MAX_MS = 30_000;
/** Nortif Control sends a comment every 20 s; a stream silent for this long is considered dead. */
const IDLE_TIMEOUT_MS = 65_000;

/**
 * State of the link to the live stream.
 * - `connecting`: opening or reopening the stream
 * - `live`: receiving
 * - `unreachable`: no answer from Nortif Control, retrying
 * - `rate_limited`: 429, waiting for Retry-After
 * - `unauthorized`: the token is missing, expired or revoked; not retried
 * - `forbidden`: the token may not read this station; not retried
 * - `not_found`: no such station for this token; not retried
 * @typedef {'connecting' | 'live' | 'unreachable' | 'rate_limited' | 'unauthorized' | 'forbidden' | 'not_found'}
 *   LinkState
 */

/**
 * What subscribers receive.
 * @typedef {{ type: 'link', link: LinkState, error?: string, retryInMs?: number }
 *   | { type: 'status', deviceId: string, online: boolean, fwVersion: string | null | undefined, data: any }
 *   | { type: 'state', deviceId: string, telemetry: any, data: any }
 *   | { type: 'command', deviceId: string, command: any, data: any }
 *   | { type: 'removed', deviceId: string, data: any }
 *   | { type: 'other', event: string, deviceId: string | undefined, data: any }} LiveMessage
 */

/**
 * The last known facts about one Drive, from the stream.
 * @typedef {{ online?: boolean, fwVersion?: string | null, telemetry?: any }} DriveCache
 */

/**
 * One live stream of a station, shared by every node of one nortif-account node.
 *
 * Opened when the first subscriber arrives and closed after the last one leaves, so a token never holds more
 * streams than the stations in use (Nortif Control allows 2 per token). It reconnects with back-off and
 * Last-Event-ID; Nortif Control answers a reconnect with a fresh snapshot of every Drive.
 */
class StationStream {
  /**
   * @param {{ client: InstanceType<typeof import('./api').ControlClient>, stationId: string,
   *           log?: { warn: (m: string) => void, debug?: (m: string) => void } }} options
   */
  constructor(options) {
    this.client = options.client;
    this.stationId = options.stationId;
    this.log = options.log;
    /** @type {Set<(m: LiveMessage) => void>} */
    this.listeners = new Set();
    /** @type {Map<string, DriveCache>} */
    this.drives = new Map();
    /** @type {LiveMessage & { type: 'link' }} */
    this.link = { type: 'link', link: 'connecting' };
    this.running = false;
    /** @type {AbortController | null} */
    this.abort = null;
    /** @type {(() => void) | null} */
    this.wake = null;
    /** @type {string | undefined} */
    this.lastEventId = undefined;
    /** @type {Promise<void> | null} */
    this.loop = null;
    /** Incremented on every start and stop: a read loop of an older generation ends. */
    this.generation = 0;
  }

  /**
   * Adds a listener. It first receives the link state and the cached status and state of every Drive.
   * @param {(m: LiveMessage) => void} listener
   * @returns {() => void} removes the listener
   */
  subscribe(listener) {
    this.listeners.add(listener);
    safeCall(listener, this.link);
    for (const [deviceId, d] of this.drives) {
      if (d.online !== undefined) {
        safeCall(listener, { type: 'status', deviceId, online: d.online, fwVersion: d.fwVersion, data: null });
      }
      if (d.telemetry !== undefined) {
        safeCall(listener, { type: 'state', deviceId, telemetry: d.telemetry, data: null });
      }
    }
    if (!this.running) this.start();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.stop();
    };
  }

  /**
   * The cached facts about a Drive.
   * @param {string} deviceId
   * @returns {DriveCache | undefined}
   */
  drive(deviceId) {
    return this.drives.get(deviceId);
  }

  start() {
    this.generation += 1;
    this.running = true;
    this.loop = this.run(this.generation);
  }

  /** Closes the stream; resolves once the read loop has ended. */
  async stop() {
    this.generation += 1;
    this.running = false;
    this.abort?.abort();
    this.wake?.();
    const loop = this.loop;
    this.loop = null;
    if (loop) await loop;
  }

  /** @param {LiveMessage} m */
  emit(m) {
    for (const l of [...this.listeners]) safeCall(l, m);
  }

  /**
   * @param {LinkState} link
   * @param {{ error?: string, retryInMs?: number }} [extra]
   */
  setLink(link, extra = {}) {
    if (this.link.link === link && this.link.error === extra.error) return;
    this.link = { type: 'link', link, ...extra };
    this.emit(this.link);
  }

  /** @param {number} ms */
  sleep(ms) {
    /** @type {() => void} */
    let done = () => {};
    return new Promise((resolve) => {
      const t = setTimeout(() => done(), ms);
      done = () => {
        clearTimeout(t);
        resolve(undefined);
      };
      this.wake = done;
    }).finally(() => {
      if (this.wake === done) this.wake = null;
    });
  }

  /** @param {number} generation */
  async run(generation) {
    const alive = () => this.generation === generation;
    let backoff = BACKOFF_MIN_MS;
    while (alive()) {
      this.setLink('connecting');
      const abort = new AbortController();
      this.abort = abort;
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let idle;
      const resetIdle = () => {
        clearTimeout(idle);
        idle = setTimeout(() => abort.abort(), IDLE_TIMEOUT_MS);
      };
      let wait = backoff;
      try {
        const res = await this.client.openLive(this.stationId, { lastEventId: this.lastEventId, signal: abort.signal });
        if (!alive()) {
          abort.abort();
          break;
        }
        resetIdle();
        this.setLink('live');
        backoff = BACKOFF_MIN_MS;
        const parser = new SseParser(
          (e) => {
            if (!alive()) return;
            if (e.id !== undefined) this.lastEventId = e.id;
            this.handle(e.event, e.data);
          },
          (ms) => {
            backoff = Math.min(Math.max(ms, BACKOFF_MIN_MS), BACKOFF_MAX_MS);
          },
        );
        const decoder = new TextDecoder();
        if (res.body) {
          for await (const chunk of /** @type {AsyncIterable<Uint8Array>} */ (res.body)) {
            resetIdle();
            parser.push(decoder.decode(chunk, { stream: true }));
          }
        }
        wait = backoff;
        if (alive()) this.setLink('unreachable', { error: 'The live stream ended', retryInMs: wait });
      } catch (e) {
        if (!alive()) break;
        const err = e instanceof NortifApiError ? e : new NortifApiError(0, 'network', describeAbort(e));
        if (err.status === 401) {
          this.setLink('unauthorized', { error: err.message });
          break;
        }
        if (err.status === 403) {
          this.setLink('forbidden', { error: err.message });
          break;
        }
        if (err.status === 404) {
          this.setLink('not_found', { error: err.message });
          break;
        }
        if (err.status === 429) {
          wait = Math.max(err.retryAfterMs ?? BACKOFF_MAX_MS, BACKOFF_MIN_MS);
          this.setLink('rate_limited', { error: err.message, retryInMs: wait });
        } else {
          wait = backoff;
          this.setLink('unreachable', { error: err.message, retryInMs: wait });
        }
      } finally {
        clearTimeout(idle);
        if (this.abort === abort) this.abort = null;
      }
      if (!alive()) break;
      this.log?.debug?.(`Nortif live stream of station ${this.stationId}: reconnecting in ${wait} ms`);
      await this.sleep(wait);
      backoff = Math.min(backoff * 2, BACKOFF_MAX_MS);
    }
    if (alive()) this.running = false;
  }

  /**
   * @param {string} event
   * @param {string} raw
   */
  handle(event, raw) {
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      this.log?.warn(`Nortif live stream: an event "${event}" with invalid JSON was ignored`);
      return;
    }
    const deviceId = typeof data?.device_id === 'string' ? data.device_id : undefined;
    switch (event) {
      case 'status': {
        if (!deviceId) return;
        const d = this.cacheOf(deviceId);
        d.online = data.online === true;
        if ('fw_version' in data) d.fwVersion = data.fw_version;
        this.emit({ type: 'status', deviceId, online: d.online, fwVersion: d.fwVersion, data });
        return;
      }
      case 'state': {
        if (!deviceId) return;
        const d = this.cacheOf(deviceId);
        d.telemetry = data.state ?? null;
        this.emit({ type: 'state', deviceId, telemetry: d.telemetry, data });
        return;
      }
      case 'command':
        if (!deviceId || !data.command) return;
        this.emit({ type: 'command', deviceId, command: data.command, data });
        return;
      case 'removed':
        if (!deviceId) return;
        this.drives.delete(deviceId);
        this.emit({ type: 'removed', deviceId, data });
        return;
      default:
        this.emit({ type: 'other', event, deviceId, data });
    }
  }

  /** @param {string} deviceId */
  cacheOf(deviceId) {
    let d = this.drives.get(deviceId);
    if (!d) {
      d = {};
      this.drives.set(deviceId, d);
    }
    return d;
  }
}

/** @param {unknown} e */
function describeAbort(e) {
  if (e instanceof Error && e.name === 'AbortError') return 'The live stream stopped answering';
  return e instanceof Error ? e.message : String(e);
}

/**
 * A listener that throws must not stop the others or the stream.
 * @param {(m: LiveMessage) => void} listener
 * @param {LiveMessage} m
 */
function safeCall(listener, m) {
  try {
    listener(m);
  } catch {
    // The node reports its own errors.
  }
}

/**
 * The rotators of a Drive's telemetry (`telemetry.rotators[]`: ch, state, position_deg, target_deg).
 * @param {any} telemetry
 * @param {number} ch
 * @returns {{ ch: number, state: string, position_deg: number | null, target_deg: number | null } | undefined}
 */
function rotatorOf(telemetry, ch) {
  const list = Array.isArray(telemetry?.rotators) ? telemetry.rotators : [];
  return list.find((/** @type {any} */ r) => r && r.ch === ch);
}

module.exports = { StationStream, rotatorOf, BACKOFF_MIN_MS, BACKOFF_MAX_MS, IDLE_TIMEOUT_MS };
