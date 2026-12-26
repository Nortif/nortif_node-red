# Nortif nodes for Node-RED

Monitor and move your antenna rotators from [Node-RED](https://nodered.org) through [Nortif Control](https://control.nortif.com).

`@nortif/node-red` adds four nodes to the Node-RED palette:

| Node | What it does |
|---|---|
| **nortif-account** | Your Nortif Control connection: an API token and the API address. Shared by the other nodes. |
| **nortif-state** | Sends a message when a rotator moves, stops, reports a fault, or its Drive goes online or offline. |
| **nortif-rotate** | Moves a rotator to an azimuth (and elevation), stops it, goes to a preset or clears a fault. |
| **nortif-get** | Reads a station or a Drive: its details and its current state. |

> Status: in development (v0.1). Not published on npm yet.

## Install

In Node-RED: **Menu → Manage palette → Install**, search for `@nortif/node-red`, click **Install**.

Or from your Node-RED user directory (usually `~/.node-red`):

```sh
npm install @nortif/node-red
```

Requires Node-RED 3.1 or later and Node.js 18 or later.

## Get started

1. In Nortif Control, open **Account → API tokens** and create a token. Choose **Read** to monitor only, or **Control** to also move rotators. You can limit it to some stations.
2. In Node-RED, drag a **nortif-state** node into a flow and open it. Next to **Account**, click the pencil, paste the token and click **Add**.
3. Choose the station, the Drive and the rotator. Deploy.
4. Import a ready-made flow: **Menu → Import → Examples → @nortif/node-red**.

The user guide is at [docs.nortif.com](https://docs.nortif.com).

## Limits

Nortif Control allows each token 120 requests and 60 commands per minute and 2 live connections. The nodes share one live connection per station and send only the latest move, so a flow that sends many moves stays inside the limits.

## Development

```sh
pnpm install
pnpm lint
pnpm test
```

Tests run the nodes in Node-RED against a fake Nortif Control API; no account or Drive is needed.

## License

[Apache-2.0](LICENSE)
