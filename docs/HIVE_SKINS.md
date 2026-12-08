# Swarm Board Hive Skin Standard (`swarm-board.hive-skin/v1`)

Swarm Board supports versioned, shareable JSON skins for the living honeycomb hive map.
Every skin conforms to schema version `swarm-board.hive-skin/v1` and is strictly validated before loading so community themes can be imported and exported safely without CSS or script injection risks.

## Built-in Skins

| ID | Name | Surface Pattern | Particle Style | Visual Character |
| --- | --- | --- | --- | --- |
| `golden-honeycomb` | Golden Honeycomb | `honeycomb` | `pollen` | Warm amber cavern, raw-wax recessed hexes, golden honey chambers, drifting pollen. |
| `lunar-craters` | Lunar Craters | `lunar-craters` | `stardust` | Moonlit slate & regolith cavern, cratered silver-blue empty hexes, luminous moon-gold & ice-cyan chambers, stardust. |
| `cyber-amber` | Cyber Amber | `circuit` | `sparks` | Deep obsidian/indigo cavern, etched dark-slate empty hexes, vivid neon-amber & cyan active chambers, electric sparks. |

## Schema Reference (`HiveSkinV1`)

### Top-Level Fields

| Field | Type | Required | Rules / Notes |
| --- | --- | --- | --- |
| `schemaVersion` | `"swarm-board.hive-skin/v1"` | Yes | Exact schema version string. |
| `id` | `string` | Yes | Unique slug matching `^[a-z0-9][a-z0-9-]{0,39}$`. Custom skins cannot reuse built-in IDs. |
| `name` | `string` | Yes | Display name (1–60 chars, no `<`, `>`, or backticks). |
| `author` | `string` | No | Optional creator name (max 60 chars). |
| `description` | `string` | No | Optional summary (max 240 chars). |
| `surfacePattern` | `"honeycomb" \| "lunar-craters" \| "circuit" \| "crystal"` | Yes | Thematic SVG texture rendered across ambient/empty hex chambers. |

### `cavern` — Backdrop & Frame

| Field | Type | Description |
| --- | --- | --- |
| `bgRadialStops` | `[Color, Color, Color]` | Inner, mid (48%), and outer (100%) stops for the stage radial vignette. |
| `bgLinearStops` | `[Color, Color, Color]` | Top (0%), mid (55%), and bottom (100%) stops for the linear backdrop. |
| `borderColor` | `Color` | Outer border color of `.hive-cavern`. |

### `emptyCells` — Recessed Ambient Hex Lattice

| Field | Type | Description |
| --- | --- | --- |
| `fillInner` | `Color` | Center stop (0%) of empty ambient cell radial fill. |
| `fillOuter` | `Color` | Edge stop (100%) of empty ambient cell radial fill. |
| `stroke` | `Color` | Ambient hex wall rim stroke color. |
| `litTint` | `Color` | Warm/luminous neighbor spill wash tint inside empty cells adjacent to active chambers. |
| `bevelHighlight` | `Color` | Top-left bevel highlight stroke on ambient hex walls. |

### `activeCells` — Occupied Swarm Chambers & Honey Fill

| Field | Type | Description |
| --- | --- | --- |
| `queen` | `[Color, Color]` | Inner → outer radial fill for the center Coordinator/Queen chamber. |
| `busy` | `[Color, Color]` | Inner → outer radial fill for actively working chambers. |
| `warn` | `[Color, Color]` | Inner → outer radial fill for waiting / blocked chambers. |
| `done` | `[Color, Color]` | Inner → outer radial fill for completed chambers. |
| `bad` | `[Color, Color]` | Inner → outer radial fill for errored chambers. |
| `idle` | `[Color, Color]` | Inner → outer radial fill for idle/stopped chambers. |
| `sel` | `[Color, Color]` | Inner → outer radial fill for the currently selected chamber. |
| `centerGlow` | `Color` | Soft inner chamber spotlight behind bees. |
| `spillGlow` | `Color` | Atmospheric lantern halo spilled across neighboring empty cells. |
| `honeyCore` | `Color` | Center stop of standard chamber honey well. |
| `honeyMid` | `Color` | Mid stop of standard chamber honey well. |
| `honeyEdge` | `Color` | Capillary rim stop of standard chamber honey well. |
| `honeyFullCore` | `Color` | Center stop of full/overflowing chamber honey well. |
| `honeyFullMid` | `Color` | Mid stop of full/overflowing chamber honey well. |
| `honeyFullEdge` | `Color` | Capillary rim stop of full/overflowing chamber honey well. |
| `honeyDripStops` | `[Color, Color, Color]` | Top → mid → tip gradient stops for honey overflow drips. |

### `bees` — Sprite Filters, Glows & Wing Sparks

| Field | Type | Bounds / Description |
| --- | --- | --- |
| `defaultBrightness` | `number` | `0.5`..`1.8` baseline sprite brightness multiplier. |
| `defaultSaturation` | `number` | `0.2`..`2.0` baseline sprite saturation multiplier. |
| `defaultHueShift` | `number` | `-180`..`180` baseline sprite hue rotation (degrees). |
| `hoverGlow` | `Color` | Drop-shadow glow color on bee hover. |
| `selectedGlowInner` | `Color` | Tight inner halo color for the selected bee. |
| `selectedGlowOuter` | `Color` | Wide outer halo color for the selected bee. |
| `sparkColors` | `[Color, Color, Color]` | Three-color palette for wing sparks flying off active bees. |

### `particles` — Ambient Cavern Motes

| Field | Type | Description |
| --- | --- | --- |
| `style` | `"pollen" \| "stardust" \| "sparks" \| "snow"` | Ambient mote motion/shape preset. |
| `colors` | `[Color, Color, Color]` | Core (0%), mid (38%), and outer (74%) radial mote colors. |
| `glowColor` | `Color` | Ambient box-shadow glow behind each particle mote. |

## Safe Color Format Rules

To prevent CSS and script injection when sharing skin JSON files, `validateHiveSkinJson` accepts **only** literal color values:
- Hex: `#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA`
- Functional RGB/RGBA with numeric channels only: `rgb(r, g, b)` (`0..255`) and `rgba(r, g, b, a)` (`r,g,b: 0..255`, `a: 0..1`)

Strings containing `var(...)`, `url(...)`, `expression(...)`, semicolons, quotes, HTML tags, or arbitrary CSS keywords are rejected.

## Visual Settings & Live Blending

`HiveVisualSettings` (persisted under `localStorage` key `swarm-board:hive-visual-settings:v1`) layers live user controls on top of the active skin:

- **Background & empty cells**: `emptyCellTint` (`#RRGGBB | null`), `emptyCellBrightness` (`0.5..1.6`), and `backgroundHueShift` (`-180..180`)
- **Active cells**: `activeCellTint` (`#RRGGBB | null`) and `activeCellBrightness` (`0.6..1.5`)
- **Bees**: `beeBrightness` (`0.6..1.5`) and `beeSaturation` (`0.4..1.6`)
- **Motion & particles**: `animationIntensity` (`0..2`, `0` = still, `1` = standard, `2` = hyper-active) and `particleIntensity` (`0..2`, `0` = off, `1` = standard, `2` = intense wide burst)

`resolveEffectiveHiveSkin(settings)` blends tint & brightness into pure SVG-ready colors, while `hiveVisualCssVars(settings, effectiveSkin)` produces CSS custom properties (`--hive-cavern-bg`, `--hive-cavern-border`, `--hive-bee-brightness`, `--hive-bee-saturation`, `--hive-bee-hue-rotate`, `--hive-bee-filter`, `--hive-bee-hover-glow`, `--hive-bee-sel-glow-inner`, `--hive-bee-sel-glow-outer`, `--hive-spark-color-1..3`, `--hive-particle-color-1..3`, `--hive-particle-glow`, `--hive-particle-bg`, `--hive-anim-speed`, `--hive-anim-amp`, `--hive-anim-play-state`, `--hive-spark-boost`, `--hive-particle-opacity`).

Use `exportHiveSkinJson(settings, meta)` to bake current color & bee adjustments into a clean, shareable `HiveSkinV1` JSON document.

## Example: Copy-Pasteable Custom Lunar Skin JSON

```json
{
  "schemaVersion": "swarm-board.hive-skin/v1",
  "id": "lunar-eclipse-silver",
  "name": "Lunar Eclipse Silver",
  "author": "Community Example",
  "description": "Cratered silver-blue lunar regolith cavern with luminous moon-gold queen cells, ice-cyan worker chambers, and drifting stardust.",
  "surfacePattern": "lunar-craters",
  "cavern": {
    "bgRadialStops": [
      "rgba(104, 146, 198, 0.30)",
      "rgba(31, 46, 74, 0.46)",
      "rgba(8, 12, 22, 0.97)"
    ],
    "bgLinearStops": [
      "#131D33",
      "#0B1222",
      "#060A14"
    ],
    "borderColor": "rgba(156, 206, 255, 0.32)"
  },
  "emptyCells": {
    "fillInner": "#0F1626",
    "fillOuter": "#22304C",
    "stroke": "#829AC0",
    "litTint": "#93C5FD",
    "bevelHighlight": "#E6F0FF"
  },
  "activeCells": {
    "queen": ["#383121", "#5C5035"],
    "busy": ["#133042", "#1F506B"],
    "warn": ["#2E2A40", "#4A4468"],
    "done": ["#143833", "#215950"],
    "bad": ["#3C1B28", "#612B40"],
    "idle": ["#1A2438", "#2B3A57"],
    "sel": ["#243D59", "#3B608A"],
    "centerGlow": "#E0F2FE",
    "spillGlow": "#BAE6FD",
    "honeyCore": "#3A506E",
    "honeyMid": "#73ACD1",
    "honeyEdge": "#E8CB7A",
    "honeyFullCore": "#476082",
    "honeyFullMid": "#86C2E6",
    "honeyFullEdge": "#F7DF96",
    "honeyDripStops": ["#324766", "#7EB8D9", "#F5DC90"]
  },
  "bees": {
    "defaultBrightness": 1.05,
    "defaultSaturation": 0.94,
    "defaultHueShift": 0,
    "hoverGlow": "rgba(186, 230, 253, 0.60)",
    "selectedGlowInner": "rgba(248, 250, 252, 0.95)",
    "selectedGlowOuter": "rgba(232, 203, 122, 0.75)",
    "sparkColors": ["#F8FAFC", "#BAE6FD", "#FDE68A"]
  },
  "particles": {
    "style": "stardust",
    "colors": ["#F8FAFC", "#BAE6FD", "#E8CB7A"],
    "glowColor": "rgba(186, 230, 253, 0.80)"
  }
}
```
