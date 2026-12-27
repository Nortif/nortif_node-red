// @ts-check
const { registerWidget } = require('./widget');

/** @param {any} RED */
module.exports = (RED) => {
  /** @this {any} @param {any} config */
  function UINortifElevationNode(config) {
    RED.nodes.createNode(this, config);
    registerWidget(RED, this, config, 'ui-nortif-elevation', (t) => ({
      elevation: t('widget.elevation'),
      offline: t('widget.offline'),
      waiting: t('widget.waiting'),
    }));
  }
  RED.nodes.registerType('ui-nortif-elevation', UINortifElevationNode);
};
