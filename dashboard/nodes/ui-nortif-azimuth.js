// @ts-check
const { registerWidget } = require('./widget');

/** @param {any} RED */
module.exports = (RED) => {
  /** @this {any} @param {any} config */
  function UINortifAzimuthNode(config) {
    RED.nodes.createNode(this, config);
    registerWidget(RED, this, config, 'ui-nortif-azimuth', (t) => ({
      azimuth: t('widget.azimuth'),
      cardinals: [t('widget.n'), t('widget.e'), t('widget.s'), t('widget.w')],
      offline: t('widget.offline'),
      noStation: t('widget.noStation'),
      waiting: t('widget.waiting'),
    }));
  }
  RED.nodes.registerType('ui-nortif-azimuth', UINortifAzimuthNode);
};
