<template>
  <div ref="root" class="nt-el" :style="colours">
    <div v-if="props.label" class="nt-el__label">{{ props.label }}</div>
    <svg
      ref="svg"
      :viewBox="`0 0 ${geo.W} ${geo.H}`"
      role="img"
      :aria-label="props.label || texts.elevation"
      :class="['nt-el__svg', { 'nt-el__svg--pick': canPick }]"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="up"
      @pointercancel="cancel"
    >
      <!-- Nortif Control's ElevationArc: a quarter circle to the zenith, or a half circle over the top -->
      <path class="nt-el__ring" :d="arc" :style="{ strokeWidth: 1.5 * k }" />
      <line
        class="nt-el__horizon"
        :x1="half ? geo.cx - geo.r : geo.cx"
        :y1="geo.cy"
        :x2="geo.cx + geo.r"
        :y2="geo.cy"
        :style="{ strokeWidth: k }"
      />
      <line
        v-for="t in ticks"
        :key="t.d"
        :class="t.major ? 'nt-el__tick nt-el__tick--major' : 'nt-el__tick'"
        :x1="t.x1"
        :y1="t.y1"
        :x2="t.x2"
        :y2="t.y2"
        :style="{ strokeWidth: (t.major ? 2 : 1) * k }"
      />
      <line v-if="target !== null" class="nt-el__target" v-bind="ray(target)" :style="dash(2, 6, 4)" />
      <line
        v-if="elevation !== null"
        :class="['nt-el__antenna', { 'nt-el__antenna--estimated': offline }]"
        v-bind="ray(elevation)"
        :style="offline ? dash(2, 6, 4) : { strokeWidth: 3 * k }"
      />
      <circle class="nt-el__hub" :cx="geo.cx" :cy="geo.cy" :r="4 * k" />
    </svg>
    <div v-if="note" class="nt-el__note">{{ note }}</div>
  </div>
</template>

<script>
// The elevation widget (NOR-340.04): the antenna's elevation and its target on Nortif Control's elevation gauge. It
// draws what nortif state sends it and sends the elevation the user picks.
import { empty, viewOf } from '../../nodes/view.js';
import { elevationAt, elevationPoint, isDark, palette } from '../geometry.mjs';

const f = (/** @type {number} */ v) => Math.round(v * 10) / 10;

export default {
  name: 'UINortifElevation',
  inject: ['$socket', '$dataTracker'],
  props: {
    id: { type: String, required: true },
    props: { type: Object, default: () => ({}) },
    state: { type: Object, default: () => ({ enabled: false, visible: false }) },
  },
  data() {
    return { view: empty(), picked: null, dragging: false, dark: false, scale: null };
  },
  computed: {
    texts() {
      return {
        elevation: 'Elevation',
        offline: 'Drive offline',
        waiting: 'Waiting for the rotator',
        ...(this.props.texts || {}),
      };
    },
    half() {
      return String(this.props.range) === '180';
    },
    max() {
      return this.half ? 180 : 90;
    },
    /** Control's drawing: 200 x 200 for the quarter, 400 x 200 for the half, the hub 16 units above the bottom. */
    geo() {
      return this.half ? { W: 400, H: 200, cx: 200, cy: 184, r: 168 } : { W: 200, H: 200, cx: 16, cy: 184, r: 168 };
    },
    arc() {
      const { cx, cy, r } = this.geo;
      const [ex, ey] = elevationPoint(this.max, r, cx, cy, this.max);
      return `M${f(cx + r)},${f(cy)} A${r},${r} 0 0 0 ${f(ex)},${f(ey)}`;
    },
    ticks() {
      const { cx, cy, r } = this.geo;
      const out = [];
      for (let d = 0; d <= this.max; d += 10) {
        const major = d % 30 === 0;
        const [x1, y1] = elevationPoint(d, r, cx, cy, this.max);
        const [x2, y2] = elevationPoint(d, major ? r - 12 : r - 6, cx, cy, this.max);
        out.push({ d, major, x1: f(x1), y1: f(y1), x2: f(x2), y2: f(y2) });
      }
      return out;
    },
    /**
     * Drawing units per screen pixel: strokes, dashes and the hub keep Control's on-screen sizes however large the
     * dashboard cell is (the drawing itself scales with the cell).
     */
    k() {
      return this.scale ? 1 / this.scale : 1;
    },
    offline() {
      return this.view.rotator?.online === false;
    },
    elevation() {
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
      return '';
    },
    colours() {
      const p = palette(this.dark);
      return {
        '--nt-el-primary': p.antenna,
        '--nt-el-target': p.target,
        '--nt-el-ring': p.ring,
        '--nt-el-text': p.text,
        '--nt-el-muted': p.muted,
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
        this.scale = r && r.width > 0 && r.height > 0 ? Math.min(r.width / this.geo.W, r.height / this.geo.H) : null;
      });
      this.resize.observe(this.$refs.svg);
    }
    this.clock = setInterval(() => this.readTheme(), 60_000);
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
    /** A dashed stroke of `w` screen pixels with dashes and gaps of `on` and `off` pixels. */
    dash(w, on, off) {
      return { strokeWidth: w * this.k, strokeDasharray: `${on * this.k} ${off * this.k}` };
    },
    /** A line from the hub to the ring at elevation `deg`. */
    ray(deg) {
      const { cx, cy, r } = this.geo;
      const [x2, y2] = elevationPoint(deg, r, cx, cy, this.max);
      return { x1: cx, y1: cy, x2: f(x2), y2: f(y2) };
    },
    /** The elevation under the pointer, in the drawing's own units (letterboxing included). */
    elevationOf(e) {
      const m = this.$refs.svg.getScreenCTM?.();
      if (!m) return null;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
      return elevationAt(p.x, p.y, this.geo.cx, this.geo.cy, this.max, 8);
    },
    down(e) {
      if (!this.canPick) return;
      const el = this.elevationOf(e);
      if (el === null) return;
      e.preventDefault();
      this.dragging = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      this.picked = el;
    },
    move(e) {
      if (!this.dragging) return;
      const el = this.elevationOf(e);
      if (el !== null) this.picked = el;
    },
    up() {
      if (!this.dragging) return;
      this.dragging = false;
      // one move per pick, on release; nortif rotate turns only the elevation rotator for it (NOR-340.02)
      if (this.picked !== null) this.$socket.emit('widget-action', this.id, { payload: { elevation: this.picked } });
    },
    cancel() {
      this.dragging = false;
      this.picked = null;
    },
  },
};
</script>

<style scoped>
.nt-el {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 100%;
  height: 100%;
  min-height: 0;
  color: var(--nt-el-text);
}
.nt-el__label {
  align-self: stretch;
  font-size: 0.875rem;
  font-weight: 600;
}
.nt-el__svg {
  display: block;
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  min-height: 0;
}
.nt-el__svg--pick {
  cursor: crosshair;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}
.nt-el__note {
  font-size: 0.75rem;
  color: var(--nt-el-muted);
}
.nt-el__ring {
  fill: none;
  stroke: var(--nt-el-ring);
}
.nt-el__horizon {
  stroke: var(--nt-el-ring);
}
.nt-el__tick {
  stroke: var(--nt-el-ring);
}
.nt-el__target {
  stroke: var(--nt-el-target);
}
.nt-el__antenna {
  stroke: var(--nt-el-primary);
  stroke-linecap: round;
}
.nt-el__antenna--estimated {
  stroke: var(--nt-el-muted);
}
.nt-el__hub {
  fill: var(--nt-el-text);
}
</style>
