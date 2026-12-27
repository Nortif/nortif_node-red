// @ts-check
// Drawing and pointer logic of the Nortif widgets, kept out of the .vue files so it can be tested without a browser.
// Same formulas as Nortif Control (packages/ui/src/Rose.tsx, apps/control/src/map/views.ts and geo.ts).

import { geoAzimuthalEquidistant, geoCircle } from 'd3-geo';

const RAD = Math.PI / 180;
const EARTH_RADIUS_KM = 6371.0088;
/** Half the Earth's circumference: the edge of the polar globe is the antipode. */
export const HALF_KM = Math.PI * EARTH_RADIUS_KM;

/** An azimuth in 0-360. @param {number} d */
export const norm = (d) => ((d % 360) + 360) % 360;

/** One decimal, as the widgets send it. @param {number} v */
export const tenth = (v) => Math.round(v * 10) / 10;

/**
 * Point at azimuth `az` (clockwise from north) and radius `r` around (cx, cy), in SVG coordinates (y down).
 * @param {number} az @param {number} r @param {number} cx @param {number} cy
 * @returns {[number, number]}
 */
export function polarPoint(az, r, cx, cy) {
  const a = norm(az) * RAD;
  return [cx + r * Math.sin(a), cy - r * Math.cos(a)];
}

/**
 * Azimuth under the pointer on a drawing centred at (cx, cy); null within `dead` units of the centre, where the
 * direction is meaningless. Coordinates in the drawing's own units.
 * @param {number} x @param {number} y @param {number} cx @param {number} cy @param {number} [dead]
 * @returns {number | null}
 */
export function azimuthAt(x, y, cx, cy, dead = 12) {
  const dx = x - cx;
  const dy = y - cy;
  if (Math.hypot(dx, dy) < dead) return null;
  return tenth(norm(Math.atan2(dx, -dy) / RAD));
}

/**
 * Elevation under the pointer on the elevation gauge: the angle above the horizon (to the right), counter-clockwise,
 * clamped to 0-maxDeg; null within `dead` units of the hub.
 * @param {number} x @param {number} y @param {number} cx @param {number} cy @param {90 | 180} maxDeg
 * @param {number} [dead]
 * @returns {number | null}
 */
export function elevationAt(x, y, cx, cy, maxDeg, dead = 8) {
  const dx = x - cx;
  const dy = cy - y;
  if (Math.hypot(dx, dy) < dead) return null;
  const deg = Math.atan2(Math.max(dy, 0), dx) / RAD;
  return tenth(Math.max(0, Math.min(maxDeg, deg)));
}

/**
 * Point of the elevation gauge at elevation `deg` and radius `r` (0° to the right, 90° up, 180° to the left).
 * @param {number} deg @param {number} r @param {number} cx @param {number} cy @param {90 | 180} maxDeg
 * @returns {[number, number]}
 */
export function elevationPoint(deg, r, cx, cy, maxDeg) {
  const a = Math.max(0, Math.min(maxDeg, deg)) * RAD;
  return [cx + r * Math.cos(a), cy - r * Math.sin(a)];
}

/**
 * The Sun's subsolar point (low-precision almanac, about 0.01°).
 * @param {Date} at
 * @returns {{ latitude: number, longitude: number }}
 */
export function subsolarPoint(at) {
  const n = at.getTime() / 86_400_000 + 2440587.5 - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * RAD;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const eps = (23.439 - 0.0000004 * n) * RAD;
  const decl = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda)) / RAD;
  const gmst = (((18.697374558 + 24.06570982441908 * n) % 24) + 24) % 24;
  const lon = ra - gmst * 15;
  return { latitude: decl / RAD, longitude: ((((lon + 180) % 360) + 360) % 360) - 180 };
}

/**
 * The night side: a hemisphere centred on the antisolar point (GeoJSON for d3-geo).
 * @param {Date} at
 */
export function nightPolygon(at) {
  const s = subsolarPoint(at);
  const lon = ((((s.longitude + 180 + 180) % 360) + 360) % 360) - 180;
  return geoCircle().center([lon, -s.latitude]).radius(90)();
}

/**
 * Azimuthal equidistant projection centred on the station, the whole Earth inside a circle of `size`/2 - `margin`
 * (the antipode on the edge). On it, every great circle through the station is a straight line through the centre:
 * the antenna and the target are drawn as radii.
 * @param {{ latitude: number, longitude: number }} centre @param {number} size @param {number} margin
 */
export function polarProjection(centre, size, margin) {
  const r = size / 2 - margin;
  return geoAzimuthalEquidistant()
    .rotate([-centre.longitude, -centre.latitude])
    .clipAngle(179.9)
    .scale(r / Math.PI)
    .translate([size / 2, size / 2])
    .precision(0.5);
}

/**
 * Brand colours (design tokens of the Nortif style guide) for a light or dark dashboard surface.
 * @param {boolean} dark
 */
export function palette(dark) {
  return dark
    ? {
        antenna: '#01a0e9', // --nt-blue-500 (primary, dark)
        target: '#059679', // --nt-chart-3 (dark)
        ring: '#3e5471', // --nt-navy-600 (border strong, dark)
        grid: '#243e5f', // --nt-navy-700 (border, dark)
        text: '#f5f7fa', // --nt-gray-50 (text, dark)
        muted: '#a7abb1', // --nt-gray-400 (text muted, dark)
        land: '#042143', // --nt-navy-900 (surface, dark)
        sea: '#033861', // --nt-primary-subtle: 18% primary on surface (dark)
        night: 'rgba(0, 18, 44, 0.21)', // --nt-scrim (alpha 0.6) at fill-opacity 0.35
      }
    : {
        antenna: '#0476ad', // --nt-blue-600 (primary, light)
        target: '#11a889', // --nt-chart-3 (light)
        ring: '#c1c4c9', // --nt-gray-300 (border strong, light)
        grid: '#dde0e3', // --nt-gray-200 (border, light)
        text: '#042143', // --nt-navy-900 (text, light)
        muted: '#6c727a', // --nt-gray-600 (text muted, light)
        land: '#ffffff', // --nt-white (surface, light)
        sea: '#e1eff5', // --nt-primary-subtle: 12% primary on surface (light)
        night: 'rgba(0, 18, 44, 0.21)', // --nt-scrim (alpha 0.6) at fill-opacity 0.35
      };
}

/**
 * Whether a CSS colour (rgb(), #rrggbb or "r,g,b" as Vuetify's --v-theme-* variables hold it) is dark.
 * @param {string} colour
 */
export function isDark(colour) {
  const s = colour.trim();
  let rgb = null;
  const hex = /^#([0-9a-f]{6})$/i.exec(s);
  if (hex) {
    const v = Number.parseInt(hex[1], 16);
    rgb = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  } else {
    const parts = s
      .replace(/^rgba?\(|\)$/g, '')
      .split(/[\s,/]+/)
      .filter(Boolean)
      .slice(0, 3)
      .map(Number);
    if (parts.length === 3 && parts.every((p) => Number.isFinite(p))) rgb = parts;
  }
  if (!rgb) return false;
  const [r, g, b] = rgb.map((c) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.18;
}
