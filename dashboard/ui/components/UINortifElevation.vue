<template>
  <div class="nt-el">
    <svg viewBox="0 0 200 200" role="img" :aria-label="props.label || 'Elevation'" @click="pick">
      <path d="M184,184 A168,168 0 0 0 16,16" fill="none" stroke="currentColor" stroke-opacity="0.4" />
      <line
        v-if="position !== null"
        x1="16"
        y1="184"
        :x2="16 + 168 * Math.cos((position * Math.PI) / 180)"
        :y2="184 - 168 * Math.sin((position * Math.PI) / 180)"
        stroke="#85CDFF"
        stroke-width="3"
      />
    </svg>
  </div>
</template>

<script>
// Placeholder of the elevation gauge (NOR-340.01): proves the build, the message in and the click out.
// The gauge of Nortif Control replaces it (NOR-340.04).
export default {
  name: 'UINortifElevation',
  inject: ['$socket', '$dataTracker'],
  props: {
    id: { type: String, required: true },
    props: { type: Object, default: () => ({}) },
    state: { type: Object, default: () => ({ enabled: false, visible: false }) },
  },
  data() {
    return { msg: null };
  },
  computed: {
    position() {
      const p = this.msg?.payload?.position_deg;
      return typeof p === 'number' ? p : null;
    },
  },
  created() {
    this.$dataTracker(this.id, this.onInput, this.onLoad);
  },
  methods: {
    onInput(msg) {
      this.msg = msg;
    },
    onLoad(msg) {
      if (msg) this.msg = msg;
    },
    pick(e) {
      const box = e.currentTarget.getBoundingClientRect();
      const x = ((e.clientX - box.left) / box.width) * 200 - 16;
      const y = 184 - ((e.clientY - box.top) / box.height) * 200;
      const el = Math.round(Math.max(0, Math.min(90, (Math.atan2(Math.max(y, 0), x) * 180) / Math.PI)) * 10) / 10;
      this.$socket.emit('widget-action', this.id, { payload: { elevation: el } });
    },
  },
};
</script>

<style scoped>
.nt-el svg {
  width: 100%;
  height: auto;
  cursor: crosshair;
}
</style>
