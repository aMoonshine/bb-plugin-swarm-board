# Swarm Board (`bb-plugin-swarm-board`)

Live visual `/swarm` dashboard for Antigravity threads in [BB](https://getbb.app) — featuring a 3D Golden Honeycomb Hive, 2x pixel-art bees, live task/handoff beams, a ticketized real-time Board, and a screenshot Timeline.

## Features

- **Golden Honeycomb Hive & BB Subthreads:** Renders Antigravity `/swarm` workers as 2x pixel-art bees under the crowned Queen Coordinator and BB subthreads as chunky crownless bumblebees with floating harness provider logos (`Codex`, `Claude`, `Antigravity`, etc.). Hybrid threads show both orchestrators simultaneously with `All` / `Swarm` / `Threads` filtering, 8-stage concave honey fill with brimming drips, zoom/pan controls, `Buzzing` / `Calm` animation pause, and an `Archive (+N)` toggle.
- **Live Appearance & Skin Studio (`hive-skin/v1`):** Built-in skins, color/brightness/animation/particle controls, and JSON skin import/export.
- **Sidebar Footer Toggle & Persistent Width:** One-click `Swarm Hive` toggle in the BB sidebar footer docks the panel across thread switches at your chosen width and completely disables/unmounts all rendering and background polling when turned off.
- **Live communication links:** Animates directional beams and moving parcels (`brief`, `task`, `handoff`, `done`) between actively communicating agents without overlapping cell titles, and reveals historical traces on hover or selection.
- **Ticketized real-time Board:** Combines each single-target brief/task with its worker replies into a single card, with smart 5-line brief previews (click to expand when longer), live worker step footers, day dividers, and `All` / `Active` / `Done` filters.
- **Timeline & multi-swarm switcher:** Shows screenshots referenced on the board in a `Timeline` tab, lists known swarms and subthread hubs across threads in a switcher strip, and illuminates the header hex icon while any swarm is active.
- **Read-only & lightweight:** Reads Antigravity's local `.system_generated/swarm` and BB subthread records directly on the host with adaptive polling (`1.2s` active / `3.2s` idle), GPU-isolated static/animated SVG layers, and automatic pause/unmount when hidden or disabled. Never modifies runtime state.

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
