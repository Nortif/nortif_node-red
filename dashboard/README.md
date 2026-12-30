<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Nortif/nortif_node-red/main/docs/images/logo-on-dark.svg">
    <img src="https://raw.githubusercontent.com/Nortif/nortif_node-red/main/docs/images/logo-on-light.svg" alt="Nortif" width="260">
  </picture>
</p>

<h1 align="center">Nortif rotator widgets for Node-RED Dashboard 2</h1>

<p align="center">
  Dashboard widgets that show and turn your antenna rotators, for <a href="https://nodered.org">Node-RED</a> with <a href="https://dashboard.flowfuse.com">FlowFuse Dashboard 2</a>.<br>
  They work with the nodes of <a href="https://www.npmjs.com/package/@nortif/node-red">@nortif/node-red</a>, which talk to <a href="https://staging-control.nortif.com">Nortif Control</a>.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@nortif/node-red-dashboard-2-rotator"><img src="https://img.shields.io/npm/v/@nortif/node-red-dashboard-2-rotator?style=for-the-badge&color=01A0E9&label=npm" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/@nortif/node-red-dashboard-2-rotator"><img src="https://img.shields.io/npm/dm/@nortif/node-red-dashboard-2-rotator?style=for-the-badge&color=01A0E9" alt="npm downloads"></a>
  <a href="https://flows.nodered.org/node/@nortif/node-red-dashboard-2-rotator"><img src="https://img.shields.io/badge/Flow%20Library-dashboard%20widgets-8F0000?style=for-the-badge&logo=nodered&logoColor=white" alt="Node-RED Flow Library"></a>
  <br>
  <img src="https://img.shields.io/badge/Node--RED-3.1%2B-8F0000?style=for-the-badge&logo=nodered&logoColor=white" alt="Node-RED 3.1 or later">
  <a href="https://dashboard.flowfuse.com"><img src="https://img.shields.io/badge/Dashboard-2-042143?style=for-the-badge" alt="FlowFuse Dashboard 2"></a>
  <a href="https://github.com/Nortif/nortif_node-red/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Nortif/nortif_node-red/ci.yml?branch=main&label=tests&style=for-the-badge" alt="Tests"></a>
  <a href="https://github.com/Nortif/nortif_node-red/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-042143?style=for-the-badge" alt="License Apache-2.0"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Nortif/nortif_node-red/main/docs/images/widgets-dark.webp">
    <img src="https://raw.githubusercontent.com/Nortif/nortif_node-red/main/docs/images/widgets-light.webp" alt="A dashboard page with both widgets: the antenna on a polar globe centred on the station, the elevation gauge and a red Stop button" width="720">
  </picture>
</p>

| Widget                  | What it shows                                                                                             |
| ----------------------- | --------------------------------------------------------------------------------------------------------- |
| **ui-nortif-azimuth**   | The antenna on a polar globe centred on your station, or on a rose. Click or drag to turn the antenna.    |
| **ui-nortif-elevation** | The elevation from the horizon to the zenith, or over the top to 180°. Click or drag to move the antenna. |

Published on [npm](https://www.npmjs.com/package/@nortif/node-red-dashboard-2-rotator) and in the [Node-RED Flow Library](https://flows.nodered.org/node/@nortif/node-red-dashboard-2-rotator).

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

<img src="https://raw.githubusercontent.com/Nortif/nortif_node-red/main/docs/images/azimuth.webp" alt="The nortif azimuth dialog: dashboard group, size, View (Polar globe), Bidirectional antenna, label and name" width="400">

| Setting                   | What it does                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------ |
| **View**                  | **Polar globe**: the world as seen from the station, with the night side. **Rose**: the azimuth alone. |
| **Bidirectional antenna** | Also draws the back end of the antenna, dashed and lighter, as for a dipole.                           |

Elevation widget settings:

<img src="https://raw.githubusercontent.com/Nortif/nortif_node-red/main/docs/images/elevation.webp" alt="The nortif elevation dialog: dashboard group, size, Range, label and name" width="400">

| Setting   | What it does                                                                                                                                              |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Range** | **0° to 90°**: a quarter circle from the horizon to the zenith. **0° to 180°**: a half circle to the opposite horizon, for rotators that go over the top. |

The widgets follow the dashboard's light or dark theme. Their cardinal points and notes are in the language of the Node-RED runtime.

Ready-made flow: **Menu → Import → Examples → @nortif/node-red-dashboard-2-rotator → Antenna on a polar globe** (both widgets, a Stop button, nortif get, nortif state and nortif rotate on the dashboard page `/dashboard/antenna`).

The full guide: [Dashboard widgets on docs.nortif.com](https://docs.nortif.com/en/interfaces/integrations/node-red#dashboard-widgets).

## Development

The widgets are Vue components in `ui/`, built with Vite into `resources/<widget>.umd.js` (`pnpm build`; `prepack` runs it before every pack and publish). Dashboard 2 provides Vue; the map data and the drawing code are bundled. The Node-RED side is in `nodes/`.

From the repository root: `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (both packages), `pnpm build` (the widgets).

Releases: set the version in `dashboard/package.json`, then push a tag `dashboard-vX.Y.Z`. The release workflow publishes this package to npm with provenance after a maintainer approves it.

## License

[Apache-2.0](LICENSE)
