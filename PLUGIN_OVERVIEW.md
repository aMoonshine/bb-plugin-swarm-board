Track multi-agent Antigravity `/swarm` runs and BB subthread teams inside a dedicated BB side panel without leaving your chat thread.

## What you get

- **Golden Honeycomb Hive & Bumblebee Subthreads:** Visualizes the Queen Coordinator and `/swarm` worker bees alongside crownless BB subthread bumblebees (with floating provider harness icons) in 3D honeycomb chambers showing `working`, `thinking`, `waiting`, `done`, and `error` states, workload-scaled honey fill, `All` / `Swarm` / `Threads` filtering, `Buzzing` / `Calm` toggle, and live Skin Studio customization.
- **Live task links:** Draws animated directional beams and moving task parcels between active agents without cluttering cell labels, and reveals historical traces on hover or selection.
- **Ticketized Board:** Pairs each single-target brief or task with its worker replies in one collapsible card, ordered newest-first with day dividers, live worker step footers, and `All`, `Active`, and `Done` filters.
- **Timeline and multi-swarm switcher:** Displays screenshots posted to the swarm board in a dedicated tab, switches seamlessly across threads at a consistent side-panel width, and lights up the header hex icon while active.
- **One-click sidebar footer toggle:** Turn Swarm Hive on or off anytime from the sidebar footer — turning it off completely unmounts rendering and stops all background polling. Also supports `/swarm board` in the composer and `Alt+S`.

## How it works

Swarm Board is strictly read-only. A host worker inspects Antigravity's local swarm directory (`members.json`, `board.jsonl`, `plan.json`, `view.json`, and member `transcript.jsonl` files) and BB subthread activity, updating every 1.2 seconds while active (3.2 seconds when idle) and pausing automatically when hidden or toggled off. Nothing leaves your machines, and no runtime behavior is modified.

## Requirements

BB 0.51 or later with Antigravity CLI threads that use `/swarm`. No extra account, API key, or external service is required. You can override the Antigravity app data directory in plugin settings if you store it in a custom path.
