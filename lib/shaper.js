// @ts-check

/**
 * Command shaper: turns the stream of moves from a flow into few, timely API commands.
 *
 * One shaper per nortif-rotate node (one rotator: an azimuth axis and, for an az/el rotator, an elevation axis
 * moved together as one command). Same rules as the Station Bridge (decision-142, NOR-279):
 * - Merge: a new target replaces a pending one, axis by axis: a move of one axis (an elevation from the dashboard
 *   gauge) keeps the other axis of a pending move, so an azimuth and an elevation picked within the interval go out
 *   together. A target within the deadband of the last one sent is dropped
 *   while that move can still be under way (within its deadline) or when the live position shows the rotator is
 *   there; otherwise it is sent again, so a move the Drive did not make is not lost.
 * - Rate: at most one move per `minIntervalMs`, so a token stays within 60 commands a minute (decision-053).
 * - Stop first: a stop clears any pending move and goes out at once, ignoring the interval and a 429 back-off.
 * - Deadline: a move older than `deadlineMs` is dropped, never sent late; the command carries the time left as
 *   `expires_in_s`, so the Drive refuses it too if it arrives late.
 * - 429: after Retry-After the shaper sends again; a refused move is retried unless a newer one replaced it.
 *
 * Pure state machine: the caller passes the time and calls `poll` at `nextWake()`.
 */

/**
 * A target: azimuth, elevation (az/el rotator), or both. At least one is set.
 * @typedef {{ az?: number, el?: number }} Target
 */

/**
 * @typedef {{ kind: 'stop' } | { kind: 'rotate', target: Target, expiresInS: number, requestedAt: number }} Action
 * @typedef {{ kind: 'send', action: Action } | { kind: 'expired', target: Target } | { kind: 'idle' }} PollResult
 * @typedef {{ deadbandDeg: number, minIntervalMs: number, deadlineMs: number }} ShaperConfig
 */

/** @type {ShaperConfig} */
const DEFAULTS = { deadbandDeg: 1, minIntervalMs: 2000, deadlineMs: 10_000 };

/**
 * Smallest angle between two azimuths.
 * @param {number} a
 * @param {number} b
 */
function azimuthDiff(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

class Shaper {
  /** @param {Partial<ShaperConfig>} [config] */
  constructor(config = {}) {
    /** @type {ShaperConfig} */
    this.cfg = { ...DEFAULTS, ...config };
    /** @type {{ target: Target, at: number } | null} */
    this.pending = null;
    this.stopPending = false;
    /** @type {number | null} */
    this.stopNotBefore = null;
    /** @type {{ target: Target, at: number } | null} */
    this.lastTarget = null;
    /** @type {number | null} */
    this.lastSentAt = null;
    /** @type {number | null} */
    this.blockedUntil = null;
  }

  /**
   * Every axis of `a` is set in `b` and within the deadband of it.
   * @param {Target} a
   * @param {Target} b
   */
  near(a, b) {
    if (a.az !== undefined && (b.az === undefined || azimuthDiff(a.az, b.az) >= this.cfg.deadbandDeg)) return false;
    if (a.el !== undefined && (b.el === undefined || Math.abs(a.el - b.el) >= this.cfg.deadbandDeg)) return false;
    return true;
  }

  /**
   * The flow asks for a target. `position` is the rotator's live position, if known.
   * @param {Target} target
   * @param {number} now
   * @param {Target} [position]
   * @returns {'queued' | 'merged'}
   */
  requestMove(target, now, position) {
    const last = this.lastTarget;
    const repeat =
      last !== null &&
      this.near(target, last.target) &&
      (now - last.at < this.cfg.deadlineMs || (position !== undefined && this.near(target, position)));
    if (this.pending === null && !this.stopPending && repeat) return 'merged';
    // Axis by axis: the new target's axes replace the pending ones, the others stay.
    const merged = this.pending === null ? { ...target } : { ...this.pending.target };
    if (target.az !== undefined) merged.az = target.az;
    if (target.el !== undefined) merged.el = target.el;
    this.pending = { target: merged, at: now };
    return 'queued';
  }

  /** The flow asks to stop: drops any pending move. */
  requestStop() {
    this.pending = null;
    this.lastTarget = null;
    this.stopPending = true;
  }

  /** Another command (a preset) moves the rotator: drop the pending move and forget the last target. */
  cancelMove() {
    this.pending = null;
    this.lastTarget = null;
  }

  /**
   * What to send at `now`, if anything.
   * @param {number} now
   * @returns {PollResult}
   */
  poll(now) {
    if (this.stopPending && (this.stopNotBefore === null || now >= this.stopNotBefore)) {
      this.stopPending = false;
      this.stopNotBefore = null;
      this.lastSentAt = now;
      return { kind: 'send', action: { kind: 'stop' } };
    }
    const pending = this.pending;
    if (pending === null) return { kind: 'idle' };
    const age = now - pending.at;
    if (age >= this.cfg.deadlineMs) {
      this.pending = null;
      return { kind: 'expired', target: pending.target };
    }
    const notBefore = this.notBefore();
    if (this.stopPending || (notBefore !== null && now < notBefore)) return { kind: 'idle' };
    this.pending = null;
    this.lastTarget = { target: pending.target, at: now };
    this.lastSentAt = now;
    const left = Math.ceil((this.cfg.deadlineMs - age) / 1000);
    return {
      kind: 'send',
      action: {
        kind: 'rotate',
        target: pending.target,
        expiresInS: Math.min(60, Math.max(1, left)),
        requestedAt: pending.at,
      },
    };
  }

  /**
   * Nortif Control answered 429 to `action`: wait `retryAfterMs`, then send it again unless replaced.
   * @param {Action} action
   * @param {number} retryAfterMs
   * @param {number} now
   */
  rateLimited(action, retryAfterMs, now) {
    const until = now + retryAfterMs;
    if (action.kind === 'stop') {
      if (this.pending === null) {
        this.stopPending = true;
        this.stopNotBefore = until;
      }
      return;
    }
    this.blockedUntil = until;
    this.lastTarget = null;
    if (this.pending === null && !this.stopPending) this.pending = { target: action.target, at: action.requestedAt };
  }

  /**
   * When `poll` should be called next, or null when there is nothing to do.
   * @param {number} now
   * @returns {number | null}
   */
  nextWake(now) {
    if (this.stopPending) return this.stopNotBefore ?? now;
    if (this.pending === null) return null;
    const at = this.pending.at;
    const notBefore = this.notBefore();
    return notBefore === null ? at : Math.min(notBefore, at + this.cfg.deadlineMs);
  }

  /** Earliest time the next move may go out, null when it may go out at once. */
  notBefore() {
    const interval = this.lastSentAt === null ? null : this.lastSentAt + this.cfg.minIntervalMs;
    if (interval !== null && this.blockedUntil !== null) return Math.max(interval, this.blockedUntil);
    return interval ?? this.blockedUntil;
  }
}

module.exports = { Shaper, azimuthDiff, DEFAULTS };
