# Nortif rotator widgets for Node-RED Dashboard 2

Dashboard widgets that show and turn your antenna rotators, for [Node-RED](https://nodered.org) with [FlowFuse Dashboard 2](https://dashboard.flowfuse.com). They work with the nodes of [@nortif/node-red](https://www.npmjs.com/package/@nortif/node-red), which talk to [Nortif Control](https://control.nortif.com).

| Widget                  | What it shows                                                                                             |
| ----------------------- | --------------------------------------------------------------------------------------------------------- |
| **ui-nortif-azimuth**   | The antenna on a polar globe centred on your station, or on a rose. Click or drag to turn the antenna.    |
| **ui-nortif-elevation** | The elevation from the horizon to the zenith, or over the top to 180°. Click or drag to move the antenna. |

> Status: v0.1, published on [npm](https://www.npmjs.com/package/@nortif/node-red-dashboard-2-rotator) and in the [Node-RED Flow Library](https://flows.nodered.org/node/@nortif/node-red-dashboard-2-rotator).

## Install

Install [@flowfuse/node-red-dashboard](https://flows.nodered.org/node/@flowfuse/node-red-dashboard) and [@nortif/node-red](https://flows.nodered.org/node/@nortif/node-red) first. Then in Node-RED: **Menu → Manage palette → Install**, search for `@nortif/node-red-dashboard-2-rotator`, click **Install**.

Or from your Node-RED user directory (usually `~/.node-red`):

```sh
npm install @nortif/node-red-dashboard-2-rotator
```

Requires Node-RED 3.1 or later, Node.js 18 or later and Dashboard 2.

## Use

Wire **nortif state** into a widget, and the widget into **nortif rotate**:

- A widget draws the `position_deg` (the antenna) and `target_deg` (the target) of the **nortif state** messages it receives. When the Drive is offline (`online: false`), it draws the antenna grey and dashed and sends nothing.
- The polar globe needs the station's position: wire a **nortif get** node that reads the station (for example triggered once at start) into the azimuth widget as well. Without it, the widget shows the rose.
- When you click or drag on a widget, it sends what you picked once you release: the azimuth widget sends `msg.payload = 120`, the elevation widget sends `msg.payload = {"elevation": 30}`.
- A widget never passes on the messages it receives. It keeps the latest rotator state and station position, so a dashboard page that opens later draws them straight away.

Azimuth widget settings:

| Setting                   | What it does                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------ |
| **View**                  | **Polar globe**: the world as seen from the station, with the night side. **Rose**: the azimuth alone. |
| **Bidirectional antenna** | Also draws the back end of the antenna, dashed and lighter, as for a dipole.                           |

Elevation widget settings:

| Setting   | What it does                                                                                                                                              |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Range** | **0° to 90°**: a quarter circle from the horizon to the zenith. **0° to 180°**: a half circle to the opposite horizon, for rotators that go over the top. |

The widgets follow the dashboard's light or dark theme. Their cardinal points and notes are in the language of the Node-RED runtime.

Ready-made flow: **Menu → Import → Examples → @nortif/node-red-dashboard-2-rotator → Antenna on a polar globe** (both widgets, a Stop button, nortif get, nortif state and nortif rotate on the dashboard page `/dashboard/antenna`).

The user guide is at [docs.nortif.com](https://docs.nortif.com).

## Development

The widgets are Vue components in `ui/`, built with Vite into `resources/<widget>.umd.js` (`pnpm build`; `prepack` runs it before every pack and publish). Dashboard 2 provides Vue; the map data and the drawing code are bundled. The Node-RED side is in `nodes/`.

From the repository root: `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (both packages), `pnpm build` (the widgets).

Releases: set the version in `dashboard/package.json`, then push a tag `dashboard-vX.Y.Z`. The release workflow publishes this package to npm with provenance after a maintainer approves it.

## License

[Apache-2.0](LICENSE)
