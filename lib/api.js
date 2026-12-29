// @ts-check

const { randomUUID } = require('node:crypto');
const pkg = require('../package.json');

// Until Nortif Control's production launch only the staging hosts exist (api.nortif.com and control.nortif.com do
// not resolve yet, NOR-346). At launch, switch DEFAULT_BASE_URL and TOKENS_PAGE here and TOKENS_PAGE in
// nodes/nortif.html to api.nortif.com and control.nortif.com in one new version.

/** The Nortif Control API. Users never choose the address (see apiBaseUrl). */
const DEFAULT_BASE_URL = 'https://staging-api.nortif.com';

/**
 * The API address the nodes use: DEFAULT_BASE_URL. Only the environment variable NORTIF_API_URL on the
 * Node-RED host changes it, for Nortif development and staging tests; neither a flow nor the editor can.
 * Read on every call, so a test can point it at a fake Control.
 * @returns {string}
 */
function apiBaseUrl() {
  return process.env.NORTIF_API_URL || DEFAULT_BASE_URL;
}

/** Where users create API tokens. */
const TOKENS_PAGE = 'https://staging-control.nortif.com/account/tokens';

/** Time limit of one REST request. */
const REQUEST_TIMEOUT_MS = 15_000;

/**
 * An error answer of Nortif Control (RFC 9457 problem details), or no answer at all (`status` 0, code `network`).
 */
class NortifApiError extends Error {
  /**
   * @param {number} status HTTP status, 0 when there was no answer
   * @param {string} code stable code of the API (`unauthorized`, `too_many_requests`, `device_offline`...) or
   *   `network`
   * @param {string} message
   * @param {{ retryAfterMs?: number, requestId?: string }} [extra]
   */
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = 'NortifApiError';
    this.status = status;
    this.code = code;
    this.retryAfterMs = extra.retryAfterMs;
    this.requestId = extra.requestId;
  }
}

/**
 * Checks an API address: HTTPS, or HTTP only to this computer (tests, a local development Control).
 * @param {string} raw
 * @returns {URL}
 */
function parseBaseUrl(raw) {
  const url = new URL(raw || DEFAULT_BASE_URL);
  const host = url.hostname;
  const local = host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host.endsWith('.localhost');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new NortifApiError(0, 'insecure_url', 'The API address must start with https://');
  }
  if (url.username || url.password)
    throw new NortifApiError(0, 'insecure_url', 'The API address must not hold a password');
  url.search = '';
  url.hash = '';
  return url;
}

/**
 * Seconds or an HTTP date from `Retry-After`, as milliseconds.
 * @param {string | null} value
 * @returns {number | undefined}
 */
function parseRetryAfter(value) {
  if (!value) return undefined;
  if (/^\d+$/.test(value.trim())) return Number(value.trim()) * 1000;
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now());
}

/**
 * Turns an error answer into a NortifApiError.
 * @param {Response} res
 * @returns {Promise<NortifApiError>}
 */
async function toError(res) {
  let code = `http_${res.status}`;
  let message = `Nortif Control answered ${res.status}`;
  let requestId = res.headers.get('x-request-id') ?? undefined;
  try {
    const body = /** @type {any} */ (await res.json());
    if (body && typeof body.code === 'string') code = body.code;
    if (body && typeof body.title === 'string') message = body.detail ? `${body.title}: ${body.detail}` : body.title;
    if (body && typeof body.request_id === 'string') requestId = body.request_id;
  } catch {
    // Not problem details: keep the status.
  }
  return new NortifApiError(res.status, code, message, {
    retryAfterMs: parseRetryAfter(res.headers.get('retry-after')),
    requestId,
  });
}

/**
 * A command for `POST /v1/devices/{id}/commands` (`CommandRequest` in the OpenAPI document).
 * @typedef {{ name: 'rotate', args: { ch: 1 | 2, deg: number } | { targets: { ch: 1 | 2, deg: number }[] },
 *             expires_in_s?: number }
 *   | { name: 'stop', args?: { ch?: 1 | 2 }, expires_in_s?: number }
 *   | { name: 'goto_preset', args: { preset: string }, expires_in_s?: number }
 *   | { name: 'clear_fault', args?: { ch?: 1 | 2 }, expires_in_s?: number }} CommandRequest
 */

/**
 * Nortif Control REST client for the routes that accept personal API tokens (decision-053).
 * Requests and answers follow the public OpenAPI document; nothing here is invented on the Node-RED side.
 */
class ControlClient {
  /**
   * @param {{ baseUrl?: string, token: string, userAgent?: string, fetch?: typeof fetch }} options
   */
  constructor(options) {
    this.baseUrl = parseBaseUrl(options.baseUrl ?? DEFAULT_BASE_URL);
    this.token = options.token;
    this.userAgent = options.userAgent ?? `nortif-node-red/${pkg.version}`;
    this.fetchImpl = options.fetch ?? fetch;
  }

  /**
   * @param {string} path below the API address, starting with /v1/
   * @returns {string}
   */
  url(path) {
    return `${this.baseUrl.origin}${this.baseUrl.pathname.replace(/\/+$/, '')}${path}`;
  }

  /** @returns {Record<string, string>} */
  headers() {
    if (!this.token) throw new NortifApiError(401, 'unauthorized', 'No API token set');
    return {
      authorization: `Bearer ${this.token}`,
      accept: 'application/json',
      'user-agent': this.userAgent,
    };
  }

  /**
   * @param {'GET' | 'POST'} method
   * @param {string} path
   * @param {{ body?: unknown, headers?: Record<string, string> }} [options]
   * @returns {Promise<any>}
   */
  async request(method, path, options = {}) {
    /** @type {Record<string, string>} */
    const headers = { ...this.headers(), ...options.headers };
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    let res;
    try {
      res = await this.fetchImpl(this.url(path), {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        redirect: 'error',
      });
    } catch (e) {
      throw new NortifApiError(0, 'network', `Cannot reach Nortif Control (${describe(e)})`);
    }
    if (!res.ok) throw await toError(res);
    if (res.status === 204) return null;
    return res.json();
  }

  /** The token's owner: name and callsign. */
  me() {
    return this.request('GET', '/v1/me');
  }

  /** The stations the token may use. */
  stations() {
    return this.request('GET', '/v1/stations');
  }

  /** @param {string} stationId */
  station(stationId) {
    return this.request('GET', `/v1/stations/${encodeURIComponent(stationId)}`);
  }

  /** @param {string} stationId */
  stationDevices(stationId) {
    return this.request('GET', `/v1/stations/${encodeURIComponent(stationId)}/devices`);
  }

  /** @param {string} deviceId */
  device(deviceId) {
    return this.request('GET', `/v1/devices/${encodeURIComponent(deviceId)}`);
  }

  /** @param {string} deviceId */
  deviceState(deviceId) {
    return this.request('GET', `/v1/devices/${encodeURIComponent(deviceId)}/state`);
  }

  /**
   * Sends a command; answers the command with status `sent`.
   * @param {string} deviceId
   * @param {CommandRequest} command
   * @param {string} [idempotencyKey] reuse it to retry the same command
   */
  sendCommand(deviceId, command, idempotencyKey = randomUUID()) {
    return this.request('POST', `/v1/devices/${encodeURIComponent(deviceId)}/commands`, {
      body: command,
      headers: { 'idempotency-key': idempotencyKey },
    });
  }

  /**
   * Opens `GET /v1/stations/{id}/live` (Server-Sent Events) and answers the response once its headers arrive.
   * @param {string} stationId
   * @param {{ lastEventId?: string, signal: AbortSignal }} options
   * @returns {Promise<Response>}
   */
  async openLive(stationId, options) {
    /** @type {Record<string, string>} */
    const headers = { ...this.headers(), accept: 'text/event-stream' };
    if (options.lastEventId) headers['last-event-id'] = options.lastEventId;
    let res;
    try {
      res = await this.fetchImpl(this.url(`/v1/stations/${encodeURIComponent(stationId)}/live`), {
        headers,
        signal: options.signal,
        redirect: 'error',
      });
    } catch (e) {
      throw new NortifApiError(0, 'network', `Cannot reach Nortif Control (${describe(e)})`);
    }
    if (!res.ok) throw await toError(res);
    return res;
  }

  /**
   * @param {string} deviceId
   * @param {string} commandId
   */
  command(deviceId, commandId) {
    return this.request('GET', `/v1/devices/${encodeURIComponent(deviceId)}/commands/${encodeURIComponent(commandId)}`);
  }
}

/**
 * A short reason for a failed request, without the URL (never the token: it is only in a header).
 * @param {unknown} e
 */
function describe(e) {
  if (e instanceof Error) {
    const cause = /** @type {any} */ (e).cause;
    if (e.name === 'TimeoutError') return 'timed out';
    if (cause && typeof cause.code === 'string') return cause.code;
    return e.message;
  }
  return String(e);
}

module.exports = {
  ControlClient,
  NortifApiError,
  DEFAULT_BASE_URL,
  apiBaseUrl,
  TOKENS_PAGE,
  parseBaseUrl,
  parseRetryAfter,
  describe,
};
