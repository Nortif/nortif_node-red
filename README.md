<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Nortif/nortif_node-red/main/docs/images/logo-on-dark.svg">
    <img src="https://raw.githubusercontent.com/Nortif/nortif_node-red/main/docs/images/logo-on-light.svg" alt="Nortif" width="260">
  </picture>
</p>

<h1 align="center">Nortif nodes for Node-RED</h1>

<p align="center">
  Monitor and move your antenna rotators from <a href="https://nodered.org">Node-RED</a> through <a href="https://staging-control.nortif.com">Nortif Control</a>:<br>
  live azimuth and elevation, go-to moves, presets and Stop, in your own flows and dashboards.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@nortif/node-red"><img src="https://img.shields.io/npm/v/@nortif/node-red?style=for-the-badge&color=01A0E9&label=npm" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/@nortif/node-red"><img src="https://img.shields.io/npm/dm/@nortif/node-red?style=for-the-badge&color=01A0E9" alt="npm downloads"></a>
  <a href="https://flows.nodered.org/node/@nortif/node-red"><img src="https://img.shields.io/badge/Flow%20Library-%40nortif%2Fnode--red-8F0000?style=for-the-badge&logo=nodered&logoColor=white" alt="Node-RED Flow Library"></a>
  <br>
  <img src="https://img.shields.io/badge/Node--RED-3.1%2B-8F0000?style=for-the-badge&logo=nodered&logoColor=white" alt="Node-RED 3.1 or later">
  <img src="https://img.shields.io/badge/Node.js-18%2B-5FA04E?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node.js 18 or later">
  <a href="https://github.com/Nortif/nortif_node-red/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Nortif/nortif_node-red/ci.yml?branch=main&label=tests&style=for-the-badge" alt="Tests"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-042143?style=for-the-badge" alt="License Apache-2.0"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Nortif/nortif_node-red/main/docs/images/widgets-dark.webp">
    <img src="https://raw.githubusercontent.com/Nortif/nortif_node-red/main/docs/images/widgets-light.webp" alt="A Node-RED dashboard with the Nortif widgets: the antenna on a polar globe centred on the station, the elevation gauge and a red Stop button" width="720">
  </picture>
</p>

`@nortif/node-red` adds four nodes to the Node-RED palette:

| Node               | What it does                                                                                       |
| ------------------ | -------------------------------------------------------------------------------------------------- |
| **nortif-account** | Your Nortif Control connection: an API token. Shared by the other nodes.                           |
| **nortif-state**   | Sends a message when a rotator moves, stops, reports a fault, or its Drive goes online or offline. |
| **nortif-rotate**  | Moves a rotator to an azimuth (and elevation), stops it, goes to a preset or clears a fault.       |
| **nortif-get**     | Reads a station or a Drive: its details and its current state.                                     |

Published on [npm](https://www.npmjs.com/package/@nortif/node-red) and in the [Node-RED Flow Library](https://flows.nodered.org/node/@nortif/node-red). The dashboard widgets above come with the companion package [@nortif/node-red-dashboard-2-rotator](#dashboard-widgets).

## Install

In Node-RED: **Menu → Manage palette → Install**, search for `@nortif/node-red`, click **Install**.

Or from your Node-RED user directory (usually `~/.node-red`):

```sh
npm install @nortif/node-red
```

Requires Node-RED 3.1 or later and Node.js 18 or later.

## Get started

1. In Nortif Control, open **Settings → API** and create a token. Choose **Read only** to monitor, or **Read and control** to also move rotators. You can limit it to some stations.
2. In Node-RED, drag a **nortif-state** node into a flow and open it. Next to **Account**, click the pencil, paste the token and click **Add**.

   <img src="https://raw.githubusercontent.com/Nortif/nortif_node-red/main/docs/images/account.webp" alt="The nortif-account dialog: a name, the API token, where to create it, and Check showing Connected as Alex Smith (N0CALL)" width="420">

3. Choose the station, the Drive and the rotator. Deploy. **nortif-rotate** asks the same, plus how often it may send a move:

   <img src="https://raw.githubusercontent.com/Nortif/nortif_node-red/main/docs/images/rotate.webp" alt="The nortif-rotate dialog: account, station, Drive, the azimuth and elevation rotators, minimum interval, deadband and deadline" width="380">

4. Import a ready-made flow: **Menu → Import → Examples → @nortif/node-red**.

The full guide, with more flows: [Node-RED on docs.nortif.com](https://docs.nortif.com/en/interfaces/integrations/node-red).

## Dashboard widgets

To show the antenna on a polar globe, an azimuth rose or an elevation gauge in [FlowFuse Dashboard 2](https://dashboard.flowfuse.com), and turn it by clicking, install the companion package [@nortif/node-red-dashboard-2-rotator](dashboard/README.md) as well. Its source is in [`dashboard/`](dashboard/) of this repository.

## Messages

**nortif-rotate** takes `msg.payload`:

| Payload                             | Does                                                                            |
| ----------------------------------- | ------------------------------------------------------------------------------- |
| `120`                               | turns to azimuth 120°                                                           |
| `{"azimuth": 120, "elevation": 30}` | moves azimuth and elevation together (choose the elevation rotator in the node) |
| `{"elevation": 30}`                 | moves only the elevation rotator                                                |
| `"stop"`                            | stops at once                                                                   |
| `{"preset": "P1"}`                  | goes to a preset of the Drive                                                   |
| `{"command": "clear_fault"}`        | clears a stall, over-current or frozen fault                                    |

An azimuth and an elevation sent within the minimum interval go out as one move.

Output 1 sends the command as Nortif Control accepted it (`status: "sent"`); output 2 sends it again each time its status changes (`accepted`, `done`, or `rejected`, `failed`, `expired` with a `code`).

**nortif-state** sends, for each change:

```json
{
  "device_id": "…",
  "ch": 1,
  "online": true,
  "state": "moving_cw",
  "moving": true,
  "fault": false,
  "position_deg": 101.5,
  "target_deg": 180
}
```

## Examples

**Menu → Import → Examples → @nortif/node-red**:

- **Position and go-to dashboard:** a gauge with the azimuth, a box to send an azimuth and a Stop button. Needs [@flowfuse/node-red-dashboard](https://flows.nodered.org/node/@flowfuse/node-red-dashboard).
- **Follow a heading:** sends the azimuth another flow computes (tracking, direction finding).
- **Stop on high wind:** stops the rotator when your weather station reports more than 60 km/h.

**Follow a heading**, imported:

<p align="center">
  <img src="https://raw.githubusercontent.com/Nortif/nortif_node-red/main/docs/images/flow.webp" alt="The Follow a heading example: an inject node every second, a function with your heading source, nortif rotate with its done status, and debug nodes for sent, progress and errors" width="760">
</p>

The examples share one account node: importing a second example reuses it.

## Limits

Nortif Control allows each token 120 requests and 60 commands per minute and 2 live connections. The nodes share one live connection per station and token, and send only the latest move (at most one every 2 s by default), so a flow that sends many moves stays inside the limits.

## Development

This repository is a pnpm workspace with two packages: `@nortif/node-red` at the root and `@nortif/node-red-dashboard-2-rotator` in `dashboard/`.

```sh
pnpm install
pnpm lint
pnpm typecheck
pnpm test     # both packages
pnpm build    # the dashboard widgets
```

Tests run the nodes in Node-RED against a fake Nortif Control API; no account or Drive is needed.

Continuous integration (`.github/workflows/ci.yml`) runs these checks on every pull request and on `main`, runs the tests of both packages with Node-RED 3.1, 4 and 5 on the Node.js versions each supports, builds the widgets, checks that each npm package holds only its published files, and scans the history for secrets.

Releases: set the version in `package.json`, then push a tag `vX.Y.Z` (for the widgets: `dashboard/package.json` and a tag `dashboard-vX.Y.Z`). `.github/workflows/release.yml` checks again and publishes to npm with provenance, after a maintainer approves it in the `npm` environment. npm trusts this workflow directly (trusted publishing), so no npm token is stored in the repository.

## License

[Apache-2.0](LICENSE)
