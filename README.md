# Swarm Board (`bb-plugin-swarm-board`)

Live visual `/swarm` dashboard for Antigravity threads in [BB](https://getbb.app) — featuring a 3D Golden Honeycomb Hive, 2x pixel-art bees, live task/handoff beams, a ticketized real-time Board, and a screenshot Timeline.

## Features

- **Golden Honeycomb Hive:** Renders the Queen Coordinator at the center surrounded by color-coded workstream chambers (`Build`, `Verify`, `Research`, `Design`, `Watch`), relative 8-stage concave honey fill with brimming drips, animated 2x pixel-art bees (`working`, `thinking`, `waiting`, `done`, `error`), zoom/pan controls, and an `Archive (+N)` toggle to keep multi-sprint hives focused on active work.
- **Live communication links:** Animates directional beams (`brief`, `task`, `handoff`, `done`) between actively communicating bees and shows historical traces on hover or selection.
- **Ticketized real-time Board:** Combines each single-target brief/task with its worker replies into a single card, with smart 5-line brief previews (click to expand when longer), live worker step footers, day dividers, and `All` / `Active` / `Done` filters.
- **Timeline & multi-swarm switcher:** Shows screenshots referenced on the board in a `Timeline` tab, lists known swarms across threads in a switcher strip, and illuminates the header hex icon while any swarm is active.
- **Read-only by design:** Reads Antigravity's local `.system_generated/swarm` and `transcript.jsonl` files directly on the thread's host with adaptive live polling (`1.2s` active / `3.2s` idle) and mtime/size caching. Never modifies `/swarm` runtime state.

## Install

Install from the BB Marketplace (`Swarm Board`), or directly from GitHub:

```sh
bb plugin install https://github.com/aMoonshine/bb-plugin-swarm-board.git
```

Or install from a local clone:

```sh
npm install
bb plugin build
bb plugin install .
```

## Shortcuts & Commands

- `Alt+S` — toggle the Swarm Hive side panel.
- `/swarm board` in the thread composer — opens the Swarm Hive tab directly without sending a message to the agent.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `autoOpenSwarmBoard` | `true` | Automatically open the Swarm side panel once when a new `/swarm` session starts. |
| `interceptSlashCommand` | `true` | Intercept `/swarm board` in the composer to open the visual panel directly. |
| `appDataDirOverride` | `""` | Optional custom path to Antigravity's app data directory (auto-detects `~/.gemini/antigravity-cli` when empty). |

## Development

```sh
npm install
npm test
npm run typecheck
npm run build
```

## License

MIT
