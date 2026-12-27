// @ts-check
const { registerWidget } = require('./widget');

/** @param {any} RED */
module.exports = (RED) => {
  /** @this {any} @param {any} config */
  function UINortifAzimuthNode(config) {
    RED.nodes.createNode(this, config);
    registerWidget(RED, this, config, 'ui-nortif-azimuth');
  }
  RED.nodes.registerType('ui-nortif-azimuth', UINortifAzimuthNode);
};
