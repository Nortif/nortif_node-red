<template>
  <div ref="root" class="nt-az" :style="colours">
    <div v-if="props.label" class="nt-az__label">{{ props.label }}</div>
    <svg
      ref="svg"
      :viewBox="`0 0 ${size} ${size}`"
      role="img"
      :aria-label="props.label || texts.azimuth"
      :class="['nt-az__svg', { 'nt-az__svg--pick': canPick }]"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="up"
      @pointercancel="cancel"
    >
      <!-- polar globe: Nortif Control's polar view (GeoView), centred on the station -->
      <g v-if="globe">
        <path class="nt-az__sea" :d="map.sphere" />
        <path class="nt-az__grid" :d="map.grid" />
        <path class="nt-az__land" :d="map.land" />
        <path class="nt-az__night" :d="night" />
        <path class="nt-az__edge" :d="map.sphere" />
        <g class="nt-az__scale">
          <line v-for="t in scale.ticks" :key="`t${t.az}`" :x1="t.x1" :y1="t.y1" :x2="t.x2" :y2="t.y2" />
          <text
            v-for="l in scale.labels"
            :key="`l${l.az}`"
            :class="l.cardinal ? 'nt-az__cardinal' : 'nt-az__ticklabel'"
            :x="l.x"
            :y="l.y"
            :style="{ fontSize: `${l.cardinal ? globeText.cardinal : globeText.number}px` }"
            text-anchor="middle"
            dominant-baseline="central"
          >
            {{ l.text }}
          </text>
        </g>
      </g>
      <!-- azimuth rose: Nortif Control's CompassRose -->
      <g v-else>
        <circle class="nt-az__ring" :cx="c" :cy="c" :r="radius" />
        <line
          v-for="t in rose.ticks"
          :key="`t${t.az}`"
          :class="t.major ? 'nt-az__tick nt-az__tick--major' : 'nt-az__tick'"
          :x1="t.x1"
          :y1="t.y1"
          :x2="t.x2"
          :y2="t.y2"
        />
        <text
          v-for="l in rose.labels"
          :key="`l${l.az}`"
          :class="l.cardinal ? 'nt-az__cardinal' : 'nt-az__ticklabel'"
          :x="l.x"
          :y="l.y"
          :style="l.cardinal ? { fontSize: `${letter}px` } : undefined"
          text-anchor="middle"
          dominant-baseline="central"
        >
          {{ l.text }}
        </text>
      </g>
      <line v-if="target !== null" class="nt-az__target" v-bind="ray(target)" :style="{ strokeWidth: 2 * k }" />
      <line
        v-if="heading !== null && props.bidirectional"
        :class="['nt-az__antenna', 'nt-az__antenna--back', { 'nt-az__antenna--estimated': offline }]"
        v-bind="ray(heading + 180)"
        :style="{ strokeWidth: 2.5 * k }"
      />
      <line
        v-if="heading !== null"
        :class="['nt-az__antenna', { 'nt-az__antenna--estimated': offline }]"
        v-bind="ray(heading)"
        :style="{ strokeWidth: (offline ? 2 : 3) * k }"
      />
      <circle :class="globe ? 'nt-az__home' : 'nt-az__hub'" :cx="c" :cy="c" :r="globe ? 5 : 4" />
    </svg>
    <div v-if="note" class="nt-az__note">{{ note }}</div>
  </div>
</template>

<script>
// The azimuth widget (NOR-340.03): the antenna and its target on a polar globe centred on the station or on an
// azimuth rose. It draws what nortif state and nortif get send it and sends the azimuth the user picks.
import { geoGraticule10, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import landTopo from 'world-atlas/land-110m.json';
import { empty, viewOf } from '../../nodes/view.js';
import { azimuthAt, isDark, nightPolygon, palette, polarPoint, polarProjection } from '../geometry.mjs';

const LAND = feature(landTopo, landTopo.objects.land);
const GRATICULE = geoGraticule10();
const SPHERE = { type: 'Sphere' };
const GLOBE = 600; // Control's polar view: 600 units, a 44-unit margin for the scale
const MARGIN = 44;
const ROSE = 360; // Control's rose: 360 units
const f = (/** @type {number} */ v) => Math.round(v * 10) / 10;

export default {
  name: 'UINortifAzimuth',
  inject: ['$socket', '$dataTracker'],
  props: {
    id: { type: String, required: true },
    props: { type: Object, default: () => ({}) },
    state: { type: Object, default: () => ({ enabled: false, visible: false }) },
  },
  data() {
    return { view: empty(), picked: null, dragging: false, side: null, dark: false, now: Date.now() };
  },
  computed: {
    texts() {
      return {
        azimuth: 'Azimuth',
        cardinals: ['N', 'E', 'S', 'W'],
        offline: 'Drive offline',
        noStation: 'Station position unknown',
        waiting: 'Waiting for the rotator',
        ...(this.props.texts || {}),
      };
    },
    globe() {
      return this.props.view !== 'rose' && this.view.station !== null;
    },
    size() {
      return this.globe ? GLOBE : ROSE;
    },
    c() {
      return this.size / 2;
    },
    /**
     * Below 240 px the drawing drops minor ticks and degree numbers and keeps its letters readable (Control). `side`
     * is the rendered size of the square drawing: the smaller of the SVG box's width and height.
     */
    compact() {
      return this.side !== null && this.side < 240;
    },
    letter() {
      return this.compact ? Math.min(48, Math.max(20, (13 * ROSE) / (this.side || 120))) : 18;
    },
    /** Drawing units per screen pixel. */
    unit() {
      return this.side ? this.size / this.side : 1;
    },
    /** Globe labels: Control's 16 and 12 units, never under about 12 and 10 px on screen. */
    globeText() {
      const cardinal = Math.min(48, Math.max(16, 12.5 * this.unit));
      const number = Math.min(28, Math.max(12, 10 * this.unit));
      const offset = Math.max(26, 8 + 0.75 * cardinal);
      return { cardinal, number, offset, margin: Math.max(MARGIN, offset + 0.6 * cardinal + 4) };
    },
    k() {
      if (this.globe) return Math.max(1, 0.8 * this.unit);
      return this.letter / 18;
    },
    radius() {
      if (this.globe) return GLOBE / 2 - this.globeText.margin;
      return this.compact ? ROSE / 2 - 1.05 * this.letter : 142;
    },
    offline() {
      return this.view.rotator?.online === false;
    },
    heading() {
      return this.view.rotator?.position ?? null;
    },
    target() {
      if (this.picked !== null) return this.picked;
      return this.view.rotator?.target ?? null;
    },
    /** Picks need a rotator that has reported its position and is online. */
    waiting() {
      return this.view.rotator === null || this.view.rotator.position === null;
    },
    canPick() {
      return !this.offline && !this.waiting;
    },
    note() {
      if (this.offline) return this.texts.offline;
      if (this.waiting) return this.texts.waiting;
      if (this.props.view !== 'rose' && this.view.station === null) return this.texts.noStation;
      return '';
    },
    projection() {
      return this.view.station ? polarProjection(this.view.station, GLOBE, this.globeText.margin) : null;
    },
    map() {
      if (!this.projection) return { sphere: '', grid: '', land: '' };
      const path = geoPath(this.projection);
      return { sphere: path(SPHERE) || '', grid: path(GRATICULE) || '', land: path(LAND) || '' };
    },
    night() {
      if (!this.projection) return '';
      return geoPath(this.projection)(nightPolygon(new Date(this.now))) || '';
    },
    scale() {
      const R = this.radius;
      const ticks = [];
      const labels = [];
      for (let az = 0; az < 360; az += 10) {
        const major = az % 30 === 0;
        if (!major && this.compact) continue;
        const [x1, y1] = polarPoint(az, R, this.c, this.c);
        const [x2, y2] = polarPoint(az, major ? R + 10 : R + 5, this.c, this.c);
        ticks.push({ az, x1: f(x1), y1: f(y1), x2: f(x2), y2: f(y2) });
        const cardinal = az % 90 === 0;
        if (!major || (!cardinal && this.compact)) continue;
        const [x, y] = polarPoint(az, R + this.globeText.offset, this.c, this.c);
        labels.push({ az, x: f(x), y: f(y), cardinal, text: cardinal ? this.texts.cardinals[az / 90] : String(az) });
      }
      return { ticks, labels };
    },
    rose() {
      const R = this.radius;
      const ticks = [];
      const labels = [];
      for (let az = 0; az < 360; az += 10) {
        const major = az % 30 === 0;
        if (!major && this.compact) continue;
        const [x1, y1] = polarPoint(az, R, this.c, this.c);
        const [x2, y2] = polarPoint(az, major ? R - 12 : R - 6, this.c, this.c);
        ticks.push({ az, major, x1: f(x1), y1: f(y1), x2: f(x2), y2: f(y2) });
        if (az % 90 === 0) {
          const [x, y] = polarPoint(az, this.compact ? ROSE / 2 - this.letter * 0.48 : R + 21, this.c, this.c);
          labels.push({ az, x: f(x), y: f(y), cardinal: true, text: this.texts.cardinals[az / 90] });
        } else if (major && !this.compact) {
          const [x, y] = polarPoint(az, R + 19, this.c, this.c);
          labels.push({ az, x: f(x), y: f(y), cardinal: false, text: String(az) });
        }
      }
      return { ticks, labels };
    },
    colours() {
      const p = palette(this.dark);
      return {
        '--nt-az-primary': p.antenna,
        '--nt-az-target': p.target,
        '--nt-az-ring': p.ring,
        '--nt-az-grid': p.grid,
        '--nt-az-text': p.text,
        '--nt-az-muted': p.muted,
        '--nt-az-land': p.land,
        '--nt-az-sea': p.sea,
        '--nt-az-night': p.night,
      };
    },
  },
  created() {
    this.$dataTracker(this.id, this.onInput, this.onLoad);
  },
  mounted() {
    this.readTheme();
    if (typeof ResizeObserver !== 'undefined') {
      this.resize = new ResizeObserver(([e]) => {
        const r = e?.contentRect;
        this.side = r && r.width > 0 && r.height > 0 ? Math.min(r.width, r.height) : null;
      });
      this.resize.observe(this.$refs.svg);
    }
    // the night side moves with the Sun: redraw it every minute
    this.clock = setInterval(() => {
      this.now = Date.now();
      this.readTheme();
    }, 60_000);
  },
  unmounted() {
    this.resize?.disconnect();
    clearInterval(this.clock);
  },
  methods: {
    onInput(msg) {
      this.view = viewOf(this.view, msg);
      if (!this.dragging) this.picked = null;
      this.readTheme();
    },
    onLoad(msg) {
      if (msg) this.view = viewOf(this.view, msg);
    },
    /** Light or dark from the colour of the group the widget sits in (Dashboard 2's Vuetify theme). */
    readTheme() {
      const el = this.$refs.root;
      if (!el || typeof getComputedStyle === 'undefined') return;
      const css = getComputedStyle(el);
      const bg = css.getPropertyValue('--v-theme-group-background') || css.getPropertyValue('--v-theme-surface');
      this.dark = bg ? isDark(bg) : false;
    },
    /** A line from the centre to the ring at azimuth `az`. */
    ray(az) {
      const [x2, y2] = polarPoint(az, this.radius, this.c, this.c);
      return { x1: this.c, y1: this.c, x2: f(x2), y2: f(y2) };
    },
    /** The azimuth under the pointer, in the drawing's own units (letterboxing included). */
    azimuthOf(e) {
      const svg = this.$refs.svg;
      const m = svg.getScreenCTM?.();
      if (!m) return null;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
      return azimuthAt(p.x, p.y, this.c, this.c, 12);
    },
    down(e) {
      if (!this.canPick) return;
      const az = this.azimuthOf(e);
      if (az === null) return;
      // no text selection while dragging (Control, NOR-152)
      e.preventDefault();
      this.dragging = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      this.picked = az;
    },
    move(e) {
      if (!this.dragging) return;
      const az = this.azimuthOf(e);
      if (az !== null) this.picked = az;
    },
    up() {
      if (!this.dragging) return;
      this.dragging = false;
      // one move per pick, on release: nortif rotate's shaper takes the latest anyway, but a drag is not a flood
      // azimuthAt already gives 0-360 with one decimal: normalising again would bring back float noise (264.79999…)
      if (this.picked !== null) this.$socket.emit('widget-action', this.id, { payload: this.picked });
    },
    cancel() {
      this.dragging = false;
      this.picked = null;
    },
  },
};
</script>

<style scoped>
.nt-az {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 100%;
  height: 100%;
  min-height: 0;
  color: var(--nt-az-text);
}
.nt-az__label {
  align-self: stretch;
  font-size: 0.875rem;
  font-weight: 600;
}
.nt-az__svg {
  display: block;
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: visible;
}
.nt-az__svg--pick {
  cursor: crosshair;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}
.nt-az__note {
  font-size: 0.75rem;
  color: var(--nt-az-muted);
}
.nt-az__sea {
  fill: var(--nt-az-sea);
}
.nt-az__grid {
  fill: none;
  stroke: var(--nt-az-grid);
  stroke-width: 0.5;
}
.nt-az__land {
  fill: var(--nt-az-land);
  stroke: var(--nt-az-ring);
  stroke-width: 0.6;
}
.nt-az__night {
  fill: var(--nt-az-night);
  stroke: none;
  pointer-events: none;
}
.nt-az__edge {
  fill: none;
  stroke: var(--nt-az-primary);
  stroke-width: 1;
}
.nt-az__scale line {
  stroke: var(--nt-az-ring);
  stroke-width: 1.5;
}
/* Control fills the ring with its page surface: here the dashboard group's own colour shows through */
.nt-az__ring {
  fill: none;
  stroke: var(--nt-az-ring);
  stroke-width: 1.5;
}
.nt-az__tick {
  stroke: var(--nt-az-ring);
  stroke-width: 1;
}
.nt-az__tick--major {
  stroke-width: 2;
}
.nt-az__cardinal {
  font: 600 18px "Montserrat", "Inter", ui-sans-serif, system-ui, sans-serif;
  fill: var(--nt-az-text);
}
.nt-az__ticklabel {
  font: 400 12px "JetBrains Mono", ui-monospace, "SF Mono", Consolas, "Liberation Mono", monospace;
  fill: var(--nt-az-muted);
}
.nt-az__target {
  stroke: var(--nt-az-target);
  stroke-dasharray: 6 4;
}
.nt-az__antenna {
  stroke: var(--nt-az-primary);
  stroke-linecap: round;
}
.nt-az__antenna--estimated {
  stroke: var(--nt-az-muted);
  stroke-dasharray: 6 4;
}
.nt-az__antenna--back {
  stroke-dasharray: 8 6;
  stroke-opacity: 0.55;
}
.nt-az__hub,
.nt-az__home {
  fill: var(--nt-az-text);
}
</style>
