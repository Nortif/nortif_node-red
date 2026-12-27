<template>
  <div class="nt-az">
    <svg viewBox="0 0 200 200" role="img" :aria-label="props.label || 'Azimuth'" @click="pick">
      <circle cx="100" cy="100" r="90" fill="none" stroke="currentColor" stroke-opacity="0.4" />
      <line
        v-if="position !== null"
        x1="100"
        y1="100"
        :x2="100 + 90 * Math.sin((position * Math.PI) / 180)"
        :y2="100 - 90 * Math.cos((position * Math.PI) / 180)"
        stroke="#85CDFF"
        stroke-width="3"
      />
    </svg>
  </div>
</template>

<script>
// Placeholder of the azimuth widget (NOR-340.01): proves the build, the message in and the click out.
// The polar globe and the rose replace it (NOR-340.03).
export default {
  name: 'UINortifAzimuth',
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
      const x = ((e.clientX - box.left) / box.width) * 200 - 100;
      const y = ((e.clientY - box.top) / box.height) * 200 - 100;
      const az = Math.round((((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360) * 10) / 10;
      this.$socket.emit('widget-action', this.id, { payload: az });
    },
  },
};
</script>

<style scoped>
.nt-az svg {
  width: 100%;
  height: auto;
  cursor: crosshair;
}
</style>
