# Nortif nodes for Node-RED

Monitor and move your antenna rotators from [Node-RED](https://nodered.org) through [Nortif Control](https://staging-control.nortif.com).

`@nortif/node-red` adds four nodes to the Node-RED palette:

| Node               | What it does                                                                                       |
| ------------------ | -------------------------------------------------------------------------------------------------- |
| **nortif-account** | Your Nortif Control connection: an API token. Shared by the other nodes.                           |
| **nortif-state**   | Sends a message when a rotator moves, stops, reports a fault, or its Drive goes online or offline. |
| **nortif-rotate**  | Moves a rotator to an azimuth (and elevation), stops it, goes to a preset or clears a fault.       |
| **nortif-get**     | Reads a station or a Drive: its details and its current state.                                     |

> Status: v0.2, published on [npm](https://www.npmjs.com/package/@nortif/node-red) and in the [Node-RED Flow Library](https://flows.nodered.org/node/@nortif/node-red).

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
3. Choose the station, the Drive and the rotator. Deploy.
4. Import a ready-made flow: **Menu → Import → Examples → @nortif/node-red**.

The user guide is at [docs.nortif.com](https://docs.nortif.com).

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
