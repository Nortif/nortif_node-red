# Nortif rotator widgets for Node-RED Dashboard 2

Dashboard widgets that show and turn your antenna rotators, for [Node-RED](https://nodered.org) with [FlowFuse Dashboard 2](https://dashboard.flowfuse.com). They work with the nodes of [@nortif/node-red](https://www.npmjs.com/package/@nortif/node-red), which talk to [Nortif Control](https://control.nortif.com).

| Widget                  | What it shows                                                                                                   |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- |
| **ui-nortif-azimuth**   | The antenna on a polar globe centred on your station, or on an azimuth rose. Click or drag to turn the antenna. |
| **ui-nortif-elevation** | The elevation from the horizon to the zenith, or over the top to 180°. Click or drag to move the antenna.       |

> Status: in development (v0.1). Not published on npm yet.

## Install

Install [@flowfuse/node-red-dashboard](https://flows.nodered.org/node/@flowfuse/node-red-dashboard) and [@nortif/node-red](https://flows.nodered.org/node/@nortif/node-red) first. Then in Node-RED: **Menu → Manage palette → Install**, search for `@nortif/node-red-dashboard-2-rotator`, click **Install**.

Or from your Node-RED user directory (usually `~/.node-red`):

```sh
npm install @nortif/node-red-dashboard-2-rotator
```

Requires Node-RED 3.1 or later, Node.js 18 or later and Dashboard 2.

## Use

Wire **nortif state** into a widget, and the widget into **nortif rotate**:

- A widget draws the `position_deg` and `target_deg` of the **nortif state** messages it receives.
- When you click or drag on it, it sends what you picked: the azimuth widget sends `msg.payload = 120`, the elevation widget sends `msg.payload = {"elevation": 30}`.
- A widget never passes on the messages it receives.

The user guide is at [docs.nortif.com](https://docs.nortif.com).

## Development

The widgets are Vue components in `ui/`, built with Vite into `resources/<widget>.umd.js` (`pnpm build`; `prepack` runs it before every pack and publish). Dashboard 2 provides Vue; the map data and the drawing code are bundled. The Node-RED side is in `nodes/`.

From the repository root: `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (both packages), `pnpm build` (the widgets).

Releases: set the version in `dashboard/package.json`, then push a tag `dashboard-vX.Y.Z`. The release workflow publishes this package to npm with provenance after a maintainer approves it.

## License

[Apache-2.0](LICENSE)
