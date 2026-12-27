// @ts-check

// What a Nortif widget knows, read from the messages of nortif state (a rotator's state) and nortif get (a station's
// details). The widget node keeps it and attaches it to every message as msg.nortif: Dashboard 2 replays only the
// last message to a page that opens or reloads, and a state message would otherwise hide the station position.
// The browser bundle imports this file too, so both sides read the messages the same way.

/**
 * @typedef {{ position: number | null, target: number | null, online: boolean | null }} Rotator
 * @typedef {{ latitude: number, longitude: number }} Station
 * @typedef {{ rotator: Rotator | null, station: Station | null }} View
 */

/** @param {unknown} v */
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * The rotator state of a nortif state payload, or null when the payload is something else.
 * @param {any} payload
 * @returns {Rotator | null}
 */
function rotatorOf(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  if (!('position_deg' in payload) && !('online' in payload)) return null;
  if ('latitude' in payload) return null;
  return {
    position: num(payload.position_deg),
    target: num(payload.target_deg),
    online: typeof payload.online === 'boolean' ? payload.online : null,
  };
}

/**
 * The position of a nortif get station payload, or null when it is something else or has no valid position.
 * @param {any} payload
 * @returns {Station | null}
 */
function stationOf(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const latitude = num(payload.latitude);
  const longitude = num(payload.longitude);
  if (latitude === null || longitude === null) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

/** @returns {View} */
const empty = () => ({ rotator: null, station: null });

/**
 * The view after a message: a rotator state replaces the rotator, a station replaces the station; anything else
 * leaves the view as it was.
 * @param {View | null | undefined} view
 * @param {any} payload
 * @returns {View}
 */
function absorb(view, payload) {
  const v = view ?? empty();
  const rotator = rotatorOf(payload);
  if (rotator) return { ...v, rotator };
  const station = stationOf(payload);
  if (station) return { ...v, station };
  return v;
}

/**
 * The view a browser draws from a message: the node's snapshot when the message carries one, otherwise what the
 * message itself says, added to the view it had.
 * @param {View | null | undefined} view
 * @param {any} msg
 * @returns {View}
 */
function viewOf(view, msg) {
  const snap = msg?.nortif;
  if (snap && typeof snap === 'object' && 'rotator' in snap && 'station' in snap) {
    return { rotator: snap.rotator ?? null, station: snap.station ?? null };
  }
  return absorb(view, msg?.payload);
}

module.exports = { rotatorOf, stationOf, absorb, viewOf, empty };
