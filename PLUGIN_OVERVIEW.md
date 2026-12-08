Track multi-agent Antigravity `/swarm` runs inside a dedicated BB side panel without leaving your chat thread.

## What you get

- **Golden Honeycomb Hive:** Visualizes the coordinator and worker groups as 3D honeycomb chambers with 2x pixel-art bees showing `working`, `thinking`, `waiting`, `done`, and `error` states, workload-scaled honey fill, zoom and pan controls, and an archive toggle for previous sprints.
- **Live task links:** Draws animated directional beams between bees for active briefs, peer handoffs, and completion reports, and reveals historical traces on hover or selection.
- **Ticketized Board:** Pairs each single-target brief or task with its worker replies in one collapsible card, ordered newest-first with day dividers, live worker step footers, and `All`, `Active`, and `Done` filters.
- **Timeline and multi-swarm switcher:** Displays screenshots posted to the swarm board in a dedicated tab, lets you switch across swarms from multiple threads, and lights up the header hex icon whenever a swarm is active.
- **Quick access:** Auto-opens when a new swarm starts, intercepts `/swarm board` in the composer, and binds `Alt+S` to toggle the side panel.

## How it works

Swarm Board is strictly read-only. A host worker inspects Antigravity's local swarm directory (`members.json`, `board.jsonl`, `plan.json`, `view.json`, and member `transcript.jsonl` files) and updates the panel every 1.2 seconds while a swarm is active (3.2 seconds when idle). Nothing leaves your machines, and no swarm runtime behavior is modified.

## Requirements

BB 0.51 or later with Antigravity CLI threads that use `/swarm`. No extra account, API key, or external service is required. You can override the Antigravity app data directory in plugin settings if you store it in a custom path.
