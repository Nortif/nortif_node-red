// @ts-check

/**
 * The runtime side shared by the two widgets: register the node with its Dashboard 2 group, keep the latest message
 * for pages that open later, and send to the flow only what the user picks on the widget (never the messages that
 * came in, so a nortif state message cannot loop back into nortif rotate).
 *
 * @param {any} RED
 * @param {any} node the Node-RED node, already created
 * @param {any} config its configuration
 * @param {string} type the node type, which is also the name of its message catalog
 */
function registerWidget(RED, node, config, type) {
  /** @param {string} key */
  const t = (key) => RED._(`@nortif/node-red-dashboard-2-rotator/${type}:${type}.${key}`);
  const group = RED.nodes.getNode(config.group);
  if (!group) {
    node.error(t('error.noGroup'));
    node.status({ fill: 'red', shape: 'ring', text: t('status.noGroup') });
    return;
  }
  const base = group.getBase();
  group.register(node, config, {
    // A click or drag on the widget: Dashboard 2 sends the widget's message to the outputs.
    onAction: true,
    /** @param {any} msg @param {any} _send @param {(err?: Error) => void} [done] */
    onInput(msg, _send, done) {
      base.stores.data.save(base, node, msg);
      if (done) done();
    },
  });
}

module.exports = { registerWidget };
