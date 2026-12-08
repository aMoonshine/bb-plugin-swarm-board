import { useEffect, useRef } from "react";
import { experimental_ProviderIcon } from "@get-bb/plugin-sdk/app";
import type { BeeSpriteSize } from "./hive-layout.js";
import "./bee-sprites.css";

export type BeeVisualState = "working" | "thinking" | "waiting" | "stopped" | "landed";
export type BeeSpecies = "bee" | "bumblebee";

export interface HarnessProviderMeta {
  id: string;
  displayName: string;
  logoUrl?: string | null;
  icon?: { glyph: string } | string | null;
  strings?: { iconTint?: { light: string; dark: string } | null } | null;
}

type BeeCanvasPose = "flying" | "perched" | "asleep";

function beeCanvasPose(state: BeeVisualState): BeeCanvasPose {
  if (state === "working" || state === "thinking") return "flying";
  if (state === "stopped") return "asleep";
  return "perched";
}

const BEE_W = 44;
const BEE_H = 36;
const QUEEN_W = 60;
const QUEEN_H = 44;
const HUE_PALETTE = [12, 150, 262, 330, 196, 228, 96, 28, 290, 175, 350, 52];
const N4: ReadonlyArray<[number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const GOLD_HEX_BG_SVG = encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='24' height='13.86' viewBox='0 0 24 13.86'><path d='M0 3.465L4 10.395H12L16 3.465H24M0 3.465L4 -3.465M12 -3.465L16 3.465M0 17.325L4 10.395M12 10.395L16 17.325' fill='none' stroke='rgba(251,191,36,0.22)' stroke-width='1.05' stroke-linejoin='round'/></svg>",
).replace(/'/g, "%27");

const SOFT_HEX_BG_SVG = encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='21' height='12.12' viewBox='0 0 21 12.12'><path d='M0 3.03L3.5 9.09H10.5L14 3.03H21M0 3.03L3.5 -3.03M10.5 -3.03L14 3.03M0 15.15L3.5 9.09M10.5 9.09L14 15.15' fill='none' stroke='rgba(255,215,120,0.14)' stroke-width='1' stroke-linejoin='round'/></svg>",
).replace(/'/g, "%27");

export function beeNameHash(s: string): number {
  let acc = 7;
  for (let i = 0; i < s.length; i += 1) {
    acc = (acc * 31 + s.charCodeAt(i)) >>> 0;
  }
  return acc;
}

export function beeHue(name: string, isCoordinator = false): number {
  if (isCoordinator || name === "coordinator") return 45;
  return HUE_PALETTE[beeNameHash(name) % HUE_PALETTE.length] ?? 196;
}

function hsl2hex(h: number, s: number, l: number): string {
  const hn = ((h % 360) + 360) % 360;
  const sn = s / 100;
  const ln = l / 100;
  const k = (n: number) => (n + hn / 30) % 12;
  const a = sn * Math.min(ln, 1 - ln);
  const f = (n: number) => ln - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return (
    "#" +
    [f(0), f(8), f(4)]
      .map((x) => Math.round(x * 255).toString(16).padStart(2, "0"))
      .join("")
  );
}

function shiftHue(h: number, target: number, amt: number): number {
  const d = ((target - h + 540) % 360) - 180;
  return h + d * amt;
}

function blendHex(hexA: string, hexB: string, t: number): string {
  const pa = [
    parseInt(hexA.slice(1, 3), 16),
    parseInt(hexA.slice(3, 5), 16),
    parseInt(hexA.slice(5, 7), 16),
  ];
  const pb = [
    parseInt(hexB.slice(1, 3), 16),
    parseInt(hexB.slice(3, 5), 16),
    parseInt(hexB.slice(5, 7), 16),
  ];
  return (
    "#" +
    [0, 1, 2]
      .map((i) =>
        Math.round(pa[i]! * (1 - t) + pb[i]! * t)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

export function beeAccentColor(name: string, isCoordinator = false, species: BeeSpecies = "bee"): string {
  if (species === "bumblebee") {
    const h = 38 + (beeNameHash(name) % 11);
    return hsl2hex(h, 88, 56);
  }
  return hsl2hex(beeHue(name, isCoordinator), 82, 60);
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  }
  return [251, 191, 36];
}

function rgbaStr(rgb: readonly [number, number, number], alpha: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

/**
 * Pure RGBA/Hex CSS custom properties for per-bee/bumblebee glows, auras, and sparks.
 * Avoids `color-mix()` inside `filter: drop-shadow(...)` so Chromium never flashes black on hover transitions.
 */
export function beeGlowCssVars(
  name: string,
  isCoordinator = false,
  species: BeeSpecies = "bee",
): Record<string, string> {
  const accent = beeAccentColor(name, isCoordinator, species);
  const bright = blendHex(accent, "#FFFFFF", 0.34);
  const soft = blendHex(accent, "#FFFFFF", 0.56);
  const rgb = hexToRgbTuple(accent);
  const brightRgb = hexToRgbTuple(bright);
  return {
    "--bee-accent": accent,
    "--bee-glow-zero": rgbaStr(rgb, 0),
    "--bee-glow-idle": rgbaStr(rgb, 0.28),
    "--bee-glow-hover": rgbaStr(rgb, 0.86),
    "--bee-glow-hover-outer": rgbaStr(rgb, 0.48),
    "--bee-glow-sel-inner": rgbaStr(brightRgb, 0.94),
    "--bee-glow-sel-outer": rgbaStr(rgb, 0.72),
    "--bee-aura-core": rgbaStr(rgb, 0.56),
    "--bee-aura-mid": rgbaStr(rgb, 0.24),
    "--bee-think-core": rgbaStr(brightRgb, 0.46),
    "--bee-think-mid": rgbaStr(rgb, 0.22),
    "--bee-spark-1": soft,
    "--bee-spark-2": bright,
    "--bee-spark-3": accent,
    "--bee-spark-glow": rgbaStr(rgb, 0.92),
    "--bee-spark-glow-soft": rgbaStr(brightRgb, 0.52),
  };
}

export function beeTileStyle(
  name: string,
  isCoordinator = false,
  species: BeeSpecies = "bee",
): React.CSSProperties {
  if (species === "bumblebee") {
    return {
      backgroundColor: isCoordinator ? "#241908" : "#1C1610",
      backgroundImage: `radial-gradient(circle at 32% 28%, rgba(250, 204, 21, 0.24), rgba(18, 13, 8, 0.94)), url("data:image/svg+xml,${GOLD_HEX_BG_SVG}")`,
      backgroundSize: "100% 100%, 24px 13.86px",
      backgroundRepeat: "no-repeat, repeat",
    };
  }
  if (isCoordinator || name === "coordinator") {
    return {
      backgroundColor: "#261A09",
      backgroundImage: `radial-gradient(circle at 32% 28%, rgba(251,191,36,0.28), rgba(28,18,6,0.92)), url("data:image/svg+xml,${GOLD_HEX_BG_SVG}")`,
      backgroundSize: "100% 100%, 24px 13.86px",
      backgroundRepeat: "no-repeat, repeat",
    };
  }
  const accent = beeAccentColor(name, false);
  return {
    backgroundColor: `color-mix(in srgb, ${accent} 20%, #1d150b)`,
    backgroundImage: `radial-gradient(circle at 30% 25%, color-mix(in srgb, ${accent} 26%, transparent), transparent 72%), url("data:image/svg+xml,${SOFT_HEX_BG_SVG}")`,
    backgroundSize: "100% 100%, 21px 12.12px",
    backgroundRepeat: "no-repeat, repeat",
  };
}

function beeRamp(name: string, isCoordinator: boolean) {
  const h = beeHue(name, isCoordinator);
  const sh = hsl2hex(shiftHue(h, 265, 0.22), 62, 42);
  const skd = hsl2hex(shiftHue(h, 265, 0.44), 38, 9);
  const bounceBase = hsl2hex(shiftHue(h, 42, 0.08), 70, 50);
  return {
    // 5-tone coat lighting: specular, bright hi, saturated mid, shadow, subtle warm belly bounce
    spec: hsl2hex(shiftHue(h, 52, 0.34), 98, 92),
    hi: hsl2hex(shiftHue(h, 54, 0.2), 92, 76),
    mid: hsl2hex(h, 82, 60),
    sh,
    bounce: blendHex(bounceBase, "#F5B841", 0.24),
    // Crisp selective pixel outline (sunlit upper rim vs deep silhouette outline)
    olLit: hsl2hex(shiftHue(h, 265, 0.28), 46, 29),
    ol: hsl2hex(shiftHue(h, 265, 0.36), 44, 15),
    // Dimensional stripe shading: glossy sheen, upper hi, velvet mid, subtle warm bounce, deep shadow
    sks: hsl2hex(shiftHue(h, 245, 0.16), 28, 43),
    skh: hsl2hex(shiftHue(h, 260, 0.18), 24, 30),
    sk: hsl2hex(shiftHue(h, 265, 0.3), 28, 18),
    skBounce: blendHex(skd, "#C88A36", 0.22),
    skd,
  };
}

type PxFn = (x: number, y: number, col: string) => void;

type WingPalette = {
  fill: string;
  fillHi: string;
  rimHi: string;
  rimLo: string;
  vein: string;
  sparkle: string;
  sparkleSoft?: string;
};

type WingSpec = {
  rows: ReadonlyArray<[number, number, number]>;
  veins: ReadonlyArray<[number, number, number, number]>;
  sparkles: ReadonlyArray<[number, number]>;
};

const WORKER_WING_FRONT: WingPalette = {
  fill: "rgba(238,248,255,0.74)",
  fillHi: "rgba(252,254,255,0.88)",
  rimHi: "rgba(147,197,253,0.96)",
  rimLo: "rgba(104,162,228,0.92)",
  vein: "rgba(96,154,222,0.86)",
  sparkle: "#FFFFFF",
};

const WORKER_WING_BACK: WingPalette = {
  fill: "rgba(210,232,252,0.56)",
  fillHi: "rgba(234,245,255,0.70)",
  rimHi: "rgba(122,178,240,0.88)",
  rimLo: "rgba(88,142,208,0.84)",
  vein: "rgba(84,138,204,0.76)",
  sparkle: "#FFFFFF",
};

const WORKER_WING_SLEEP_FRONT: WingPalette = {
  fill: "rgba(224,238,252,0.62)",
  fillHi: "rgba(244,250,255,0.74)",
  rimHi: "rgba(136,184,238,0.88)",
  rimLo: "rgba(96,146,208,0.84)",
  vein: "rgba(98,148,210,0.78)",
  sparkle: "#F8FAFC",
};

const WORKER_WING_SLEEP_BACK: WingPalette = {
  fill: "rgba(196,220,244,0.46)",
  fillHi: "rgba(218,234,248,0.56)",
  rimHi: "rgba(112,160,218,0.78)",
  rimLo: "rgba(86,132,192,0.74)",
  vein: "rgba(86,134,194,0.68)",
  sparkle: "#E0F2FE",
};

const QUEEN_WING_FRONT: WingPalette = {
  fill: "rgba(254,252,240,0.78)",
  fillHi: "rgba(255,255,250,0.90)",
  rimHi: "rgba(160,206,255,0.96)",
  rimLo: "rgba(120,174,236,0.92)",
  vein: "rgba(106,160,224,0.86)",
  sparkle: "#FFFFFF",
  sparkleSoft: "#FEF9C3",
};

const QUEEN_WING_BACK: WingPalette = {
  fill: "rgba(228,240,255,0.60)",
  fillHi: "rgba(246,250,255,0.72)",
  rimHi: "rgba(138,188,244,0.90)",
  rimLo: "rgba(102,154,218,0.86)",
  vein: "rgba(96,146,210,0.76)",
  sparkle: "#FFFFFF",
  sparkleSoft: "#FEF9C3",
};

const QUEEN_WING_SLEEP_FRONT: WingPalette = {
  fill: "rgba(244,242,234,0.66)",
  fillHi: "rgba(255,253,244,0.76)",
  rimHi: "rgba(146,190,240,0.88)",
  rimLo: "rgba(110,158,216,0.84)",
  vein: "rgba(104,152,212,0.78)",
  sparkle: "#FFFBEB",
};

const QUEEN_WING_SLEEP_BACK: WingPalette = {
  fill: "rgba(212,226,246,0.48)",
  fillHi: "rgba(232,240,252,0.58)",
  rimHi: "rgba(124,170,224,0.78)",
  rimLo: "rgba(96,140,198,0.74)",
  vein: "rgba(94,138,196,0.68)",
  sparkle: "#E0F2FE",
};

function spanRows(spec: ReadonlyArray<[number, number, number]>): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (const [y, x0, x1] of spec) {
    for (let x = x0; x <= x1; x += 1) pts.push([x, y]);
  }
  return pts;
}

function pixelLine(x0: number, y0: number, x1: number, y1: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  let cx = x0;
  let cy = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  while (true) {
    pts.push([cx, cy]);
    if (cx === x1 && cy === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
  }
  return pts;
}

function drawVeinedWing(px: PxFn, spec: WingSpec, pal: WingPalette): void {
  const pts = spanRows(spec.rows);
  const set = new Set(pts.map(([x, y]) => `${x},${y}`));
  const isEdge = (x: number, y: number) => N4.some(([dx, dy]) => !set.has(`${x + dx},${y + dy}`));

  for (const [x, y] of pts) {
    if (isEdge(x, y)) {
      const topLeading = !set.has(`${x},${y - 1}`) || !set.has(`${x - 1},${y}`);
      px(x, y, topLeading ? pal.rimHi : pal.rimLo);
    } else {
      const nearTopEdge = !set.has(`${x},${y - 2}`) || !set.has(`${x - 2},${y}`);
      px(x, y, nearTopEdge ? pal.fillHi : pal.fill);
    }
  }

  for (const [x0, y0, x1, y1] of spec.veins) {
    for (const [vx, vy] of pixelLine(x0, y0, x1, y1)) {
      if (set.has(`${vx},${vy}`) && !isEdge(vx, vy)) {
        px(vx, vy, pal.vein);
      }
    }
  }

  spec.sparkles.forEach(([sx, sy], idx) => {
    if (set.has(`${sx},${sy}`)) {
      px(sx, sy, idx > 1 && pal.sparkleSoft ? pal.sparkleSoft : pal.sparkle);
    }
  });
}

function drawSleepZ(px: PxFn, ox: number, oy: number): void {
  const zPts: ReadonlyArray<[number, number]> = [
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 0],
    [4, 0],
    [3, 1],
    [2, 2],
    [1, 3],
    [0, 4],
    [1, 4],
    [2, 4],
    [3, 4],
    [4, 4],
  ];
  for (const [dx, dy] of zPts) {
    px(ox + dx + 1, oy + dy + 1, "rgba(28,16,4,0.76)");
  }
  for (const [dx, dy] of zPts) {
    px(ox + dx, oy + dy, dy === 0 ? "#FFFBEB" : dy === 4 ? "#FCD34D" : "#FDE68A");
  }
}

const WORKER_WINGS: Record<BeeCanvasPose, ReadonlyArray<{ back: WingSpec; front: WingSpec }>> = {
  flying: [
    // Frame 0: crisp high upstroke
    {
      back: {
        rows: [
          [2, 31, 34],
          [3, 30, 36],
          [4, 29, 37],
          [5, 29, 37],
          [6, 28, 37],
          [7, 28, 36],
          [8, 28, 35],
          [9, 28, 34],
          [10, 28, 33],
          [11, 28, 32],
          [12, 28, 31],
          [13, 28, 30],
        ],
        veins: [
          [29, 12, 33, 4],
          [31, 9, 35, 5],
          [30, 10, 34, 8],
        ],
        sparkles: [
          [31, 4],
          [32, 3],
        ],
      },
      front: {
        rows: [
          [0, 22, 25],
          [1, 20, 27],
          [2, 19, 28],
          [3, 19, 29],
          [4, 19, 29],
          [5, 19, 29],
          [6, 19, 28],
          [7, 20, 28],
          [8, 20, 27],
          [9, 20, 27],
          [10, 21, 26],
          [11, 21, 26],
          [12, 22, 25],
          [13, 22, 24],
        ],
        veins: [
          [23, 12, 23, 2],
          [23, 9, 27, 4],
          [24, 10, 27, 7],
          [23, 6, 21, 3],
        ],
        sparkles: [
          [21, 2],
          [22, 2],
          [21, 3],
        ],
      },
    },
    // Frame 1: dynamic wide downstroke
    {
      back: {
        rows: [
          [5, 32, 36],
          [6, 30, 38],
          [7, 29, 39],
          [8, 29, 40],
          [9, 29, 40],
          [10, 30, 39],
          [11, 30, 37],
          [12, 30, 35],
        ],
        veins: [
          [30, 11, 38, 7],
          [33, 10, 38, 9],
        ],
        sparkles: [
          [32, 7],
          [33, 6],
        ],
      },
      front: {
        rows: [
          [5, 25, 30],
          [6, 23, 33],
          [7, 22, 35],
          [8, 21, 36],
          [9, 21, 36],
          [10, 21, 36],
          [11, 22, 35],
          [12, 22, 33],
          [13, 23, 31],
          [14, 24, 29],
        ],
        veins: [
          [24, 13, 33, 8],
          [27, 11, 34, 10],
          [26, 11, 29, 7],
        ],
        sparkles: [
          [24, 7],
          [25, 7],
          [26, 6],
        ],
      },
    },
  ],
  perched: [
    {
      back: {
        rows: [
          [8, 30, 35],
          [9, 28, 38],
          [10, 27, 39],
          [11, 28, 39],
          [12, 29, 37],
          [13, 30, 35],
        ],
        veins: [[29, 12, 37, 10]],
        sparkles: [[30, 9]],
      },
      front: {
        rows: [
          [9, 25, 32],
          [10, 23, 35],
          [11, 22, 37],
          [12, 22, 37],
          [13, 23, 36],
          [14, 24, 34],
          [15, 26, 31],
        ],
        veins: [
          [23, 13, 35, 11],
          [27, 12, 35, 13],
          [25, 12, 31, 10],
        ],
        sparkles: [
          [25, 10],
          [26, 10],
          [24, 11],
        ],
      },
    },
  ],
  asleep: [
    {
      back: {
        rows: [
          [11, 30, 36],
          [12, 29, 37],
          [13, 30, 37],
          [14, 31, 35],
        ],
        veins: [[30, 13, 36, 12]],
        sparkles: [[31, 12]],
      },
      front: {
        rows: [
          [11, 24, 31],
          [12, 23, 34],
          [13, 23, 36],
          [14, 23, 36],
          [15, 24, 34],
          [16, 26, 31],
        ],
        veins: [
          [24, 14, 34, 13],
          [27, 14, 34, 15],
        ],
        sparkles: [
          [25, 12],
          [26, 12],
        ],
      },
    },
  ],
};

function drawBeeToCanvas(
  cv: HTMLCanvasElement,
  name: string,
  state: BeeVisualState,
  frame: 0 | 1,
  isCoordinator: boolean,
): void {
  cv.width = BEE_W;
  cv.height = BEE_H;
  const ctx = cv.getContext("2d");
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, BEE_W, BEE_H);

  const ramp = beeRamp(name, isCoordinator);
  const pose = beeCanvasPose(state);
  const asleep = pose === "asleep";

  const px: PxFn = (x, y, col) => {
    if (x < 0 || y < 0 || x >= BEE_W || y >= BEE_H) return;
    ctx.fillStyle = col;
    ctx.fillRect(x, y, 1, 1);
  };

  // Cute distinct head + plump slightly tapered fuzzy thorax/abdomen (44x36)
  const hx = 14.2;
  const hy = 21.0;
  const hrx = 7.1;
  const hry = 6.8;

  const bx = 25.0;
  const by = 21.4;
  const brx = 13.7;
  const bry = 9.2;

  const inHead = (x: number, y: number) => {
    const nx = (x + 0.5 - hx) / hrx;
    const ny = (y + 0.5 - hy) / hry;
    return nx * nx + ny * ny <= 1;
  };
  const inBody = (x: number, y: number) => {
    const dx = x + 0.5 - bx;
    const nx = dx / brx;
    const taper = nx > 0 ? 1 - 0.14 * nx * nx : 1;
    const ny = (y + 0.5 - by) / (bry * taper);
    return nx * nx + ny * ny <= 1;
  };
  const inside = (x: number, y: number) => inHead(x, y) || inBody(x, y);

  const rawLight = [-0.42, -0.62, 0.66];
  const lNorm = Math.hypot(...rawLight);
  const L: readonly [number, number, number] = [
    rawLight[0]! / lNorm,
    rawLight[1]! / lNorm,
    rawLight[2]! / lNorm,
  ];

  const wingPair =
    pose === "flying" ? WORKER_WINGS.flying[frame]! : WORKER_WINGS[pose][0]!;
  drawVeinedWing(px, wingPair.back, asleep ? WORKER_WING_SLEEP_BACK : WORKER_WING_BACK);

  // 3 curved dimensional stripes wrapping the 3D abdomen
  const isStripe = (x: number, y: number) => {
    if (x < 19) return false;
    const ny = (y + 0.5 - by) / bry;
    const u = x + 0.5 + 2.35 * ny * ny;
    return (u > 21.6 && u < 25.1) || (u > 28.6 && u < 32.1) || u > 35.3;
  };

  // Rich 5-tone body + head shading (spec, hi, mid, sh, subtle warm belly bounce)
  for (let y = 0; y < BEE_H; y += 1) {
    for (let x = 0; x < BEE_W; x += 1) {
      if (!inside(x, y)) continue;
      // Smooth blend between head dome and plump thorax/abdomen across the neck
      const hnx = (x + 0.5 - hx) / hrx;
      const hny = (y + 0.5 - hy) / hry;
      const bnx = (x + 0.5 - bx) / brx;
      const bny = (y + 0.5 - by) / bry;
      const blend = Math.max(0, Math.min(1, (x + 0.5 - 15.8) / 4.2));
      const nx = hnx * (1 - blend) + bnx * blend;
      const ny = hny * (1 - blend) + bny * blend;
      const rr = Math.min(1, nx * nx + ny * ny);
      const nz = Math.sqrt(1 - rr);
      const I = nx * L[0] + ny * L[1] + nz * L[2];
      const onBellyRim = x >= 15 && bny > 0.68 && bny < 0.91 && I < 0.24;

      let col: string;
      if (isStripe(x, y)) {
        if (I > 0.85) col = ramp.sks;
        else if (I > 0.58) col = ramp.skh;
        else if (I > 0.2) col = ramp.sk;
        else if (onBellyRim) col = ramp.skBounce;
        else col = ramp.skd;
      } else {
        if (I > 0.945) col = ramp.spec;
        else if (I > 0.72) col = ramp.hi;
        else if (I > 0.28) col = ramp.mid;
        else if (onBellyRim) col = ramp.bounce;
        else col = ramp.sh;
      }
      px(x, y, col);
    }
  }

  // Subtle fuzzy thorax shoulder tufts & gentle neck shadow separating cute head from body
  for (const [fx, fy, tone] of [
    [18, 13, ramp.spec],
    [19, 13, ramp.hi],
    [17, 14, ramp.hi],
    [19, 15, ramp.spec],
    [18, 16, ramp.hi],
    [17, 25, ramp.sh],
    [18, 26, ramp.sh],
    [18, 27, ramp.sh],
  ] as ReadonlyArray<[number, number, string]>) {
    if (inside(fx, fy) && !isStripe(fx, fy)) px(fx, fy, tone);
  }

  // Crisp selective 1px pixel outline
  for (let y = 0; y < BEE_H; y += 1) {
    for (let x = 0; x < BEE_W; x += 1) {
      if (inside(x, y)) continue;
      const nbs = N4.filter(([dx, dy]) => inside(x + dx, y + dy));
      if (nbs.length === 0) continue;
      const nextToStripe = nbs.some(([dx, dy]) => isStripe(x + dx, y + dy));
      const nx = (x + 0.5 - bx) / brx;
      const ny = (y + 0.5 - by) / bry;
      const n = Math.hypot(nx, ny) || 1;
      const d = (nx / n) * L[0] + (ny / n) * L[1];
      px(x, y, d > 0.52 && !nextToStripe ? ramp.olLit : ramp.ol);
    }
  }

  // Subtle tapered stinger
  px(39, 21, ramp.skh);
  px(39, 22, ramp.ol);
  px(40, 21, ramp.skd);
  px(41, 21, ramp.ol);

  // Tiny tucked feet when perched (waiting / landed)
  if (pose === "perched") {
    for (const [x, y, col] of [
      // Front tucked foot
      [15, 29, ramp.ol],
      [14, 30, ramp.ol],
      [15, 30, ramp.sk],
      [16, 30, ramp.ol],
      // Mid tucked foot
      [22, 31, ramp.ol],
      [21, 32, ramp.ol],
      [22, 32, ramp.sk],
      [23, 32, ramp.ol],
      // Rear tucked foot
      [29, 30, ramp.ol],
      [28, 31, ramp.ol],
      [29, 31, ramp.sk],
      [30, 31, ramp.ol],
    ] as ReadonlyArray<[number, number, string]>) {
      px(x, y, col);
    }
  }

  // Expressive detailed eyes & rosy cheek blush
  if (asleep) {
    // Peaceful curved dark sleeping eyelash (clean brow above)
    px(10, 20, ramp.ol);
    px(11, 21, ramp.skd);
    px(12, 21, ramp.skd);
    px(13, 21, ramp.skd);
    px(14, 20, ramp.ol);
    px(14, 21, ramp.ol);
  } else {
    // Rounded glossy pixel eye with bright double white glint & subtle lower iris sheen
    for (const [x, y, col] of [
      [11, 18, ramp.skd],
      [12, 18, ramp.skd],
      [13, 18, ramp.ol],
      [10, 19, ramp.skd],
      [11, 19, "#FFFFFF"],
      [12, 19, "#FFFFFF"],
      [13, 19, ramp.skd],
      [10, 20, ramp.skd],
      [11, 20, "#FFFFFF"],
      [12, 20, ramp.skd],
      [13, 20, ramp.skd],
      [10, 21, ramp.skd],
      [11, 21, ramp.skd],
      [12, 21, ramp.skd],
      [13, 21, "#FFFFFF"],
      [11, 22, ramp.sks],
      [12, 22, ramp.skh],
    ] as ReadonlyArray<[number, number, string]>) {
      px(x, y, col);
    }
  }

  // Soft 2-tone rosy cheek blush
  px(8, 23, "rgba(255,126,156,0.42)");
  px(9, 23, "rgba(255,112,146,0.74)");
  px(10, 23, "rgba(255,112,146,0.74)");
  px(11, 23, "rgba(255,126,156,0.42)");
  px(9, 24, "rgba(255,126,156,0.48)");
  px(10, 24, "rgba(255,126,156,0.48)");

  // Delicate curved antennae with rounded shaded tips
  for (const [x, y] of [
    [12, 13],
    [12, 12],
    [11, 11],
    [11, 10],
    [10, 9],
    [9, 8],
  ] as ReadonlyArray<[number, number]>) {
    px(x, y, ramp.ol);
  }
  px(7, 6, ramp.skh);
  px(8, 6, ramp.sk);
  px(7, 7, ramp.sk);
  px(8, 7, ramp.ol);

  for (const [x, y] of [
    [16, 12],
    [16, 11],
    [16, 10],
    [15, 9],
    [15, 8],
    [14, 7],
  ] as ReadonlyArray<[number, number]>) {
    px(x, y, ramp.ol);
  }
  px(12, 5, ramp.skh);
  px(13, 5, ramp.sk);
  px(12, 6, ramp.sk);
  px(13, 6, ramp.ol);

  drawVeinedWing(px, wingPair.front, asleep ? WORKER_WING_SLEEP_FRONT : WORKER_WING_FRONT);

  if (asleep) {
    drawSleepZ(px, 1, 1);
  }
}

const QUEEN_WINGS: Record<BeeCanvasPose, ReadonlyArray<{ back: WingSpec; front: WingSpec }>> = {
  flying: [
    // Frame 0: majestic high upstroke
    {
      back: {
        rows: [
          [2, 41, 45],
          [3, 39, 48],
          [4, 38, 49],
          [5, 37, 50],
          [6, 37, 50],
          [7, 36, 50],
          [8, 36, 49],
          [9, 36, 48],
          [10, 36, 47],
          [11, 36, 46],
          [12, 36, 45],
          [13, 36, 44],
          [14, 36, 42],
          [15, 36, 41],
          [16, 36, 39],
        ],
        veins: [
          [37, 15, 44, 4],
          [40, 11, 48, 6],
          [39, 13, 47, 10],
          [41, 9, 43, 4],
        ],
        sparkles: [
          [40, 4],
          [41, 4],
          [39, 5],
        ],
      },
      front: {
        rows: [
          [0, 30, 34],
          [1, 28, 37],
          [2, 27, 39],
          [3, 26, 40],
          [4, 26, 40],
          [5, 25, 40],
          [6, 25, 40],
          [7, 25, 40],
          [8, 26, 39],
          [9, 26, 39],
          [10, 26, 38],
          [11, 27, 38],
          [12, 27, 37],
          [13, 28, 36],
          [14, 28, 35],
          [15, 29, 34],
          [16, 30, 33],
        ],
        veins: [
          [31, 15, 31, 2],
          [31, 12, 37, 4],
          [32, 13, 38, 8],
          [31, 8, 28, 4],
          [33, 9, 36, 12],
        ],
        sparkles: [
          [28, 3],
          [29, 2],
          [30, 2],
          [28, 4],
        ],
      },
    },
    // Frame 1: powerful wide downstroke
    {
      back: {
        rows: [
          [8, 43, 49],
          [9, 41, 52],
          [10, 40, 54],
          [11, 39, 55],
          [12, 39, 55],
          [13, 39, 55],
          [14, 40, 53],
          [15, 40, 51],
          [16, 41, 48],
        ],
        veins: [
          [41, 15, 52, 11],
          [44, 14, 53, 13],
          [44, 12, 49, 10],
        ],
        sparkles: [
          [43, 10],
          [44, 10],
          [42, 11],
        ],
      },
      front: {
        rows: [
          [6, 32, 39],
          [7, 30, 43],
          [8, 29, 46],
          [9, 28, 47],
          [10, 28, 48],
          [11, 28, 48],
          [12, 28, 47],
          [13, 29, 46],
          [14, 30, 44],
          [15, 31, 41],
          [16, 32, 39],
          [17, 33, 37],
        ],
        veins: [
          [32, 15, 45, 10],
          [36, 13, 46, 12],
          [34, 13, 41, 8],
          [37, 14, 43, 14],
        ],
        sparkles: [
          [31, 8],
          [32, 8],
          [33, 7],
          [30, 9],
        ],
      },
    },
  ],
  perched: [
    {
      back: {
        rows: [
          [10, 38, 46],
          [11, 36, 50],
          [12, 35, 52],
          [13, 35, 52],
          [14, 36, 51],
          [15, 37, 48],
          [16, 38, 45],
        ],
        veins: [
          [37, 15, 50, 12],
          [41, 14, 50, 14],
        ],
        sparkles: [
          [39, 11],
          [40, 11],
        ],
      },
      front: {
        rows: [
          [11, 31, 40],
          [12, 29, 45],
          [13, 28, 48],
          [14, 28, 49],
          [15, 28, 49],
          [16, 29, 47],
          [17, 31, 44],
          [18, 33, 40],
        ],
        veins: [
          [30, 16, 47, 13],
          [34, 15, 47, 15],
          [33, 14, 42, 12],
        ],
        sparkles: [
          [31, 13],
          [32, 12],
          [33, 12],
          [30, 14],
        ],
      },
    },
  ],
  asleep: [
    {
      back: {
        rows: [
          [13, 38, 46],
          [14, 37, 49],
          [15, 37, 50],
          [16, 38, 49],
          [17, 39, 46],
        ],
        veins: [[39, 16, 48, 15]],
        sparkles: [[40, 14]],
      },
      front: {
        rows: [
          [13, 31, 40],
          [14, 29, 45],
          [15, 28, 48],
          [16, 28, 48],
          [17, 29, 47],
          [18, 31, 44],
          [19, 33, 40],
        ],
        veins: [
          [30, 17, 46, 15],
          [34, 17, 46, 17],
        ],
        sparkles: [
          [31, 15],
          [32, 14],
        ],
      },
    },
  ],
};

// Ornate 5-peak jeweled golden crown (17x11): faceted ruby center + twin emeralds + gleaming gold tips
const QUEEN_CROWN_ROWS: ReadonlyArray<string> = [
  ".......ooo.......",
  ".......oWo.......",
  "...ooo.oYo.ooo...",
  ".o.oYo.oGo.oYo.o.",
  "oYo.oGoYGYoGo.oYo",
  "oGoooGGGGGGGoooAo",
  ".oGYYGGGrGGGAAAo.",
  ".oGeEGGwRcGGeEAo.",
  ".oGEmGGcCCGDEmDo.",
  "..oDGGGDDDDDADo..",
  "...ooooooooooo...",
];

const QUEEN_CROWN_PALETTE: Readonly<Record<string, string>> = {
  o: "#4A2306", // crisp dark royal bronze outline
  W: "#FFFFFF", // gleaming pure highlight on center spire tip
  Y: "#FEF08A", // pale sunlit gold spire highlight
  G: "#FCD34D", // radiant royal gold midtone
  A: "#F59E0B", // warm amber shaded gold
  D: "#B45309", // deep antique gold lower band shadow
  r: "#FB7185", // ruby upper rose facet
  w: "#FFFFFF", // ruby specular highlight pixel
  R: "#F43F5E", // vibrant ruby core
  c: "#E11D48", // ruby mid-crimson facet
  C: "#9F1239", // deep faceted ruby shadow
  e: "#A7F3D0", // emerald mint specular pixel
  E: "#34D399", // vibrant emerald gem
  m: "#047857", // deep emerald facet shadow
};

function drawQueenBeeToCanvas(
  cv: HTMLCanvasElement,
  name: string,
  state: BeeVisualState,
  frame: 0 | 1,
): void {
  cv.width = QUEEN_W;
  cv.height = QUEEN_H;
  const ctx = cv.getContext("2d");
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, QUEEN_W, QUEEN_H);

  const ramp = beeRamp(name, true);
  const pose = beeCanvasPose(state);
  const asleep = pose === "asleep";

  const px: PxFn = (x, y, col) => {
    if (x < 0 || y < 0 || x >= QUEEN_W || y >= QUEEN_H) return;
    ctx.fillStyle = col;
    ctx.fillRect(x, y, 1, 1);
  };

  // Distinct Queen Bee anatomy (60x44): sculpted head + thorax + elongated tapered royal abdomen
  const hx = 17.5;
  const hy = 24.6;
  const hrx = 8.3;
  const hry = 7.7;

  const tx = 25.2;
  const ty = 24.4;
  const trx = 6.2;
  const try_ = 7.6;

  const ax = 38.2;
  const ay = 26.0;
  const arx = 17.4;
  const ary = 9.8;

  const inHead = (x: number, y: number) => {
    const nx = (x + 0.5 - hx) / hrx;
    const ny = (y + 0.5 - hy) / hry;
    return nx * nx + ny * ny <= 1;
  };
  const inThorax = (x: number, y: number) => {
    const nx = (x + 0.5 - tx) / trx;
    const ny = (y + 0.5 - ty) / try_;
    return nx * nx + ny * ny <= 1;
  };
  const inAbdomen = (x: number, y: number) => {
    const nx = (x + 0.5 - ax) / arx;
    const taper = nx > 0 ? 1 - 0.25 * nx * nx * nx : 1;
    const ny = (y + 0.5 - ay) / (ary * taper);
    return nx * nx + ny * ny <= 1;
  };
  const inside = (x: number, y: number) => inHead(x, y) || inThorax(x, y) || inAbdomen(x, y);

  const rawLight = [-0.42, -0.62, 0.66];
  const lNorm = Math.hypot(...rawLight);
  const L: readonly [number, number, number] = [
    rawLight[0]! / lNorm,
    rawLight[1]! / lNorm,
    rawLight[2]! / lNorm,
  ];

  const wingPair =
    pose === "flying" ? QUEEN_WINGS.flying[frame]! : QUEEN_WINGS[pose][0]!;
  drawVeinedWing(px, wingPair.back, asleep ? QUEEN_WING_SLEEP_BACK : QUEEN_WING_BACK);

  // 4 sleek curved dark-velvet stripes along elongated royal abdomen
  const isStripe = (x: number, y: number) => {
    if (x < 26) return false;
    const ny = (y + 0.5 - ay) / ary;
    const u = x + 0.5 + 2.8 * ny * ny;
    return (
      (u > 28.6 && u < 31.8) ||
      (u > 35.4 && u < 38.6) ||
      (u > 42.2 && u < 45.4) ||
      u > 48.8
    );
  };

  // Velvet 5-tone shading across head, thorax, and elongated royal abdomen
  for (let y = 0; y < QUEEN_H; y += 1) {
    for (let x = 0; x < QUEEN_W; x += 1) {
      if (!inside(x, y)) continue;
      const headCurve = 22.8 - 1.2 * Math.pow((y + 0.5 - hy) / 8, 2);
      const onHead = inHead(x, y) && x + 0.5 < headCurve;
      const onThorax = !onHead && inThorax(x, y) && x < 28;
      const cxRef = onHead ? hx : onThorax ? tx : ax;
      const cyRef = onHead ? hy : onThorax ? ty : ay;
      const rxRef = onHead ? hrx : onThorax ? trx : arx;
      const ryRef = onHead ? hry : onThorax ? try_ : ary;
      const nx = (x + 0.5 - cxRef) / rxRef;
      const ny = (y + 0.5 - cyRef) / ryRef;
      const rr = Math.min(1, nx * nx + ny * ny);
      const nz = Math.sqrt(1 - rr);
      const I = nx * L[0] + ny * L[1] + nz * L[2];

      const onBellyRim = x >= 24 && ny > 0.68 && ny < 0.92 && I < 0.24;

      let col: string;
      if (isStripe(x, y)) {
        if (I > 0.84) col = ramp.sks;
        else if (I > 0.56) col = ramp.skh;
        else if (I > 0.2) col = ramp.sk;
        else if (onBellyRim) col = ramp.skBounce;
        else col = ramp.skd;
      } else {
        if (I > 0.93) col = ramp.spec;
        else if (I > 0.7) col = ramp.hi;
        else if (I > 0.25) col = ramp.mid;
        else if (onBellyRim) col = ramp.bounce;
        else col = ramp.sh;
      }
      px(x, y, col);
    }
  }

  // Fluffy golden royal collar / mane between sculpted head and abdomen
  const collarRows: ReadonlyArray<[number, number, number, string, string, string]> = [
    // [y, xStart, xEnd, hiCol, midCol, edgeShadow]
    [17, 22, 26, "#FFFBEB", "#FEF08A", "#F59E0B"],
    [18, 21, 27, "#FFFBEB", "#FEF08A", "#F59E0B"],
    [19, 21, 26, "#FEF08A", "#FDE047", "#D97706"],
    [20, 21, 27, "#FEF08A", "#FDE047", "#D97706"],
    [21, 22, 28, "#FEF08A", "#FACC15", "#D97706"],
    [22, 22, 27, "#FDE047", "#FACC15", "#D97706"],
    [23, 22, 28, "#FDE047", "#F59E0B", "#B45309"],
    [24, 22, 27, "#FACC15", "#F59E0B", "#B45309"],
    [25, 22, 28, "#FACC15", "#F59E0B", "#B45309"],
    [26, 21, 27, "#F59E0B", "#D97706", "#92400E"],
    [27, 21, 27, "#F59E0B", "#D97706", "#92400E"],
    [28, 21, 26, "#D97706", "#B45309", "#92400E"],
    [29, 21, 26, "#D97706", "#B45309", "#92400E"],
    [30, 22, 26, "#F59E0B", "#D97706", "#92400E"],
    [31, 23, 25, "#F59E0B", "#B45309", "#78350F"],
  ];
  for (const [cy, x0, x1, hiCol, midCol, shCol] of collarRows) {
    for (let cx = x0; cx <= x1; cx += 1) {
      if (!inside(cx, cy)) continue;
      if (cx === x0) px(cx, cy, hiCol);
      else if (cx === x1) px(cx, cy, shCol);
      else if (cx === x0 + 1 && cy <= 24) px(cx, cy, hiCol);
      else px(cx, cy, midCol);
    }
    // Subtle dark crease behind the fluffy tuft scallops
    if (inside(x1 + 1, cy) && !isStripe(x1 + 1, cy)) {
      px(x1 + 1, cy, "#78350F");
    }
  }

  // Crisp selective 1px pixel outline around Queen silhouette
  for (let y = 0; y < QUEEN_H; y += 1) {
    for (let x = 0; x < QUEEN_W; x += 1) {
      if (inside(x, y)) continue;
      const nbs = N4.filter(([dx, dy]) => inside(x + dx, y + dy));
      if (nbs.length === 0) continue;
      const nextToStripe = nbs.some(([dx, dy]) => isStripe(x + dx, y + dy));
      const topSide = nbs.some(([, dy]) => dy > 0);
      px(x, y, topSide && !nextToStripe ? ramp.olLit : ramp.ol);
    }
  }

  // Royal tapered stinger
  px(56, 25, ramp.skh);
  px(56, 26, ramp.ol);
  px(57, 26, ramp.skd);
  px(58, 26, ramp.ol);

  // Subtle tucked royal feet firmly anchored along the lower comb silhouette
  if (pose === "perched") {
    for (const [x, y, col] of [
      // Front tucked foot (under thorax collar)
      [23, 32, ramp.ol],
      [22, 33, ramp.ol],
      [23, 33, ramp.sk],
      [24, 33, ramp.ol],
      // Mid tucked foot (under mid abdomen)
      [33, 36, ramp.ol],
      [32, 37, ramp.ol],
      [33, 37, ramp.sk],
      [34, 37, ramp.ol],
      // Rear tucked foot (under rear abdomen)
      [43, 35, ramp.ol],
      [42, 36, ramp.ol],
      [43, 36, ramp.sk],
      [44, 36, ramp.ol],
    ] as ReadonlyArray<[number, number, string]>) {
      px(x, y, col);
    }
  }

  // Expressive regal eyes & soft rosy cheek blush
  if (asleep) {
    // Serene curved sleeping lash with graceful curled outer wing
    px(11, 23, ramp.ol);
    px(12, 24, ramp.skd);
    px(13, 24, ramp.skd);
    px(14, 24, ramp.skd);
    px(15, 24, ramp.skd);
    px(16, 23, ramp.ol);
    px(17, 23, ramp.ol);
  } else {
    // Glossy regal eye with double white catchlight, warm amber lower iris, and graceful lash flick
    for (const [x, y, col] of [
      [13, 21, ramp.skd],
      [14, 21, ramp.skd],
      [15, 21, ramp.ol],
      [16, 21, ramp.ol],
      [17, 20, ramp.ol],
      [12, 22, ramp.skd],
      [13, 22, "#FFFFFF"],
      [14, 22, "#FFFFFF"],
      [15, 22, ramp.skd],
      [16, 22, ramp.ol],
      [12, 23, ramp.skd],
      [13, 23, "#FFFFFF"],
      [14, 23, ramp.skd],
      [15, 23, ramp.skd],
      [12, 24, ramp.skd],
      [13, 24, ramp.skd],
      [14, 24, ramp.skd],
      [15, 24, "#FFFFFF"],
      [13, 25, "#D97706"],
      [14, 25, "#F59E0B"],
    ] as ReadonlyArray<[number, number, string]>) {
      px(x, y, col);
    }
  }

  // Soft 2-tone rosy royal cheek blush
  px(10, 26, "rgba(255,126,156,0.44)");
  px(11, 26, "rgba(255,112,146,0.78)");
  px(12, 26, "rgba(255,112,146,0.78)");
  px(13, 26, "rgba(255,126,156,0.44)");
  px(11, 27, "rgba(255,126,156,0.50)");
  px(12, 27, "rgba(255,126,156,0.50)");

  // Continuous delicate curved royal antennae framing the left brow (clear of crown)
  for (const [x, y] of [
    [9, 19],
    [8, 18],
    [7, 17],
    [6, 16],
    [5, 15],
  ] as ReadonlyArray<[number, number]>) {
    px(x, y, ramp.ol);
  }
  px(3, 14, "#B45309");
  px(4, 14, ramp.sk);
  px(3, 15, ramp.sk);
  px(4, 15, ramp.ol);

  for (const [x, y] of [
    [10, 17],
    [9, 16],
    [9, 15],
    [8, 14],
    [8, 13],
    [7, 12],
    [6, 11],
  ] as ReadonlyArray<[number, number]>) {
    px(x, y, ramp.ol);
  }
  px(4, 9, "#B45309");
  px(5, 9, ramp.sk);
  px(4, 10, ramp.sk);
  px(5, 10, ramp.ol);

  // Ornate 5-peak jeweled golden crown nestled atop Queen's head
  const crownX = 9;
  const crownY = 6;
  QUEEN_CROWN_ROWS.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx += 1) {
      const ch = row[dx]!;
      if (ch === ".") continue;
      const col = QUEEN_CROWN_PALETTE[ch];
      if (col) px(crownX + dx, crownY + dy, col);
    }
  });

  drawVeinedWing(px, wingPair.front, asleep ? QUEEN_WING_SLEEP_FRONT : QUEEN_WING_FRONT);

  if (asleep) {
    drawSleepZ(px, 1, 1);
  }
}

const BUMBLE_WING_FRONT = {
  fill: "rgba(246, 250, 255, 0.74)",
  hi: "rgba(255, 255, 255, 0.9)",
  rimHi: "#E2E8F0",
  rimLo: "#94A3B8",
};
const BUMBLE_WING_BACK = {
  fill: "rgba(216, 232, 248, 0.54)",
  hi: "rgba(242, 248, 255, 0.72)",
  rimHi: "#CBD5E1",
  rimLo: "#64748B",
};

function paintBumbleWing(
  px: PxFn,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  tilt: number,
  pal: typeof BUMBLE_WING_FRONT,
): void {
  const pts: Array<[number, number]> = [];
  const set = new Set<string>();
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  for (let y = Math.floor(cy - ry - 3); y <= Math.ceil(cy + ry + 3); y += 1) {
    for (let x = Math.floor(cx - rx - 3); x <= Math.ceil(cx + rx + 3); x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const ux = dx * cos + dy * sin;
      const uy = -dx * sin + dy * cos;
      if ((ux * ux) / (rx * rx) + (uy * uy) / (ry * ry) <= 1) {
        pts.push([x, y]);
        set.add(`${x},${y}`);
      }
    }
  }
  for (const [x, y] of pts) {
    const edge = N4.some(([dx, dy]) => !set.has(`${x + dx},${y + dy}`));
    if (edge) {
      const top = !set.has(`${x},${y - 1}`) || !set.has(`${x - 1},${y}`);
      px(x, y, top ? pal.rimHi : pal.rimLo);
    } else {
      px(x, y, !set.has(`${x},${y - 2}`) ? pal.hi : pal.fill);
    }
  }
  px(Math.round(cx - 1), Math.round(cy - ry * 0.45), "#FFFFFF");
  px(Math.round(cx), Math.round(cy - ry * 0.45), "#FFFFFF");
}

const BUMBLE_WING_SLEEP_FRONT = {
  fill: "rgba(210, 224, 240, 0.54)",
  hi: "rgba(232, 242, 252, 0.72)",
  rimHi: "#CBD5E1",
  rimLo: "#64748B",
};
const BUMBLE_WING_SLEEP_BACK = {
  fill: "rgba(182, 200, 220, 0.40)",
  hi: "rgba(210, 226, 242, 0.56)",
  rimHi: "#94A3B8",
  rimLo: "#475569",
};

function paintBigBumbleWing(
  px: PxFn,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  tilt: number,
  pal: typeof BUMBLE_WING_FRONT,
  veinCol: string,
): void {
  const pts: Array<[number, number]> = [];
  const set = new Set<string>();
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  const pad = Math.ceil(Math.max(rx, ry)) + 3;
  for (let y = Math.floor(cy - pad); y <= Math.ceil(cy + pad); y += 1) {
    for (let x = Math.floor(cx - pad); x <= Math.ceil(cx + pad); x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const ux = dx * cos + dy * sin;
      const uy = -dx * sin + dy * cos;
      if ((ux * ux) / (rx * rx) + (uy * uy) / (ry * ry) <= 1) {
        pts.push([x, y]);
        set.add(`${x},${y}`);
      }
    }
  }
  for (const [x, y] of pts) {
    const edge = N4.some(([dx, dy]) => !set.has(`${x + dx},${y + dy}`));
    if (edge) {
      const top = !set.has(`${x},${y - 1}`) || !set.has(`${x - 1},${y}`);
      px(x, y, top ? pal.rimHi : pal.rimLo);
    } else {
      const dx = x - cx;
      const dy = y - cy;
      const ux = dx * cos + dy * sin;
      const uy = -dx * sin + dy * cos;
      const alongMajor = rx >= ry ? ux / rx : uy / ry;
      const acrossMinor = rx >= ry ? uy / ry : ux / rx;
      const onMainVein = Math.abs(acrossMinor) < 0.14 && alongMajor > -0.62 && alongMajor < 0.62;
      const onFork =
        alongMajor > 0.05 &&
        alongMajor < 0.5 &&
        Math.abs(acrossMinor - (alongMajor - 0.05) * 0.65) < 0.12;
      if (onMainVein || onFork) {
        px(x, y, veinCol);
      } else {
        px(x, y, !set.has(`${x},${y - 2}`) ? pal.hi : pal.fill);
      }
    }
  }
  const gx = Math.round(cx - 1);
  const gy = Math.round(cy - ry * 0.42);
  if (set.has(`${gx},${gy}`)) px(gx, gy, "#FFFFFF");
  if (set.has(`${gx + 1},${gy}`)) px(gx + 1, gy, "#FFFFFF");
  if (set.has(`${gx},${gy + 1}`)) px(gx, gy + 1, "#FFFFFF");
}

function drawBumblebeeToCanvas(
  cv: HTMLCanvasElement,
  name: string,
  state: BeeVisualState,
  frame: 0 | 1,
  isBig: boolean,
): void {
  const W = isBig ? QUEEN_W : BEE_W;
  const H = isBig ? QUEEN_H : BEE_H;
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext("2d");
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, W, H);

  const pose = beeCanvasPose(state);
  const asleep = pose === "asleep";
  const px: PxFn = (x, y, col) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= W || iy >= H) return;
    ctx.fillStyle = col;
    ctx.fillRect(ix, iy, 1, 1);
  };

  // Authentic natural warm golden-amber fur variation per name hash (strictly hue 39..48 deg, never blue/neon).
  const goldHue = 39 + (beeNameHash(name) % 10);
  const gSpec = "#FEF9C3";
  const gHi = hsl2hex(goldHue + 5, 96, 66);
  const gMid = hsl2hex(goldHue, 92, 52);
  const gSh = hsl2hex(goldHue - 7, 84, 36);

  const hx = isBig ? 16.5 : 13.0;
  const hy = isBig ? 25.8 : 21.8;
  const hrx = isBig ? 8.4 : 6.2;
  const hry = isBig ? 8.1 : 6.0;
  const bx = isBig ? 34.2 : 24.8;
  const by = isBig ? 26.2 : 22.0;
  const brx = isBig ? 19.2 : 13.6;
  const bry = isBig ? 13.4 : 10.2;

  const bigBackPal = asleep ? BUMBLE_WING_SLEEP_BACK : BUMBLE_WING_BACK;
  const bigFrontPal = asleep ? BUMBLE_WING_SLEEP_FRONT : BUMBLE_WING_FRONT;
  const bigBackVein = asleep ? "rgba(100, 116, 139, 0.28)" : "rgba(100, 116, 139, 0.38)";
  const bigFrontVein = asleep ? "rgba(148, 163, 184, 0.36)" : "rgba(148, 163, 184, 0.48)";

  if (isBig) {
    if (pose === "flying") {
      paintBigBumbleWing(
        px,
        frame ? 37.5 : 35.0,
        frame ? 11.0 : 8.0,
        frame ? 6.6 : 5.4,
        frame ? 4.2 : 6.8,
        frame ? -0.32 : -0.22,
        bigBackPal,
        bigBackVein,
      );
    } else {
      paintBigBumbleWing(px, 36.5, 12.8, 6.5, 3.2, -0.16, bigBackPal, bigBackVein);
    }
  } else if (pose === "flying") {
    paintBumbleWing(
      px,
      frame ? 27.6 : 25.8,
      frame ? 9.6 : 7.2,
      frame ? 4.6 : 3.8,
      frame ? 3.0 : 4.8,
      frame ? -0.32 : -0.22,
      BUMBLE_WING_BACK,
    );
  } else {
    paintBumbleWing(
      px,
      26.8,
      11.0,
      4.5,
      2.2,
      -0.16,
      BUMBLE_WING_BACK,
    );
  }

  const inside = (x: number, y: number): boolean => {
    const hIn = Math.pow((x + 0.5 - hx) / hrx, 2) + Math.pow((y + 0.5 - hy) / hry, 2) <= 1;
    const nx = (x + 0.5 - bx) / brx;
    const ny = (y + 0.5 - by) / bry;
    const tuft = 0.055 * Math.sin(x * 1.9 + y * 0.7);
    return hIn || nx * nx + ny * ny <= 1 + tuft;
  };

  const L = [-0.421, -0.622, 0.662] as const;
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      if (!inside(x, y)) continue;
      const nx = (x + 0.5 - bx) / brx;
      const ny = (y + 0.5 - by) / bry;
      const nz = Math.sqrt(Math.max(0, 1 - Math.min(1, nx * nx + ny * ny)));
      const li = nx * L[0] + ny * L[1] + nz * L[2] + ((x * 17 + y * 31) % 7 === 0 ? 0.08 : 0);
      const u = x + 0.5 + (isBig ? 2.6 : 1.9) * ny * ny;

      let band: "black" | "gold" | "white";
      if (isBig) {
        band =
          x < 22 ? "black" : u < 32.8 ? "gold" : u < 41.8 ? "black" : u < 47.4 ? "gold" : "white";
      } else {
        band =
          x < 17 ? "black" : u < 24.4 ? "gold" : u < 31.0 ? "black" : u < 34.8 ? "gold" : "white";
      }

      const col =
        band === "gold"
          ? li > 0.88
            ? gSpec
            : li > 0.62
              ? gHi
              : li > 0.28
                ? gMid
                : gSh
          : band === "white"
            ? li > 0.72
              ? "#FFFFFF"
              : li > 0.35
                ? "#FEF3C7"
                : "#D6C5A3"
            : li > 0.75
              ? "#4C4454"
              : li > 0.42
                ? "#2B2533"
                : li > 0.14
                  ? "#1A1621"
                  : "#0F0C14";
      px(x, y, col);
    }
  }

  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      if (inside(x, y)) continue;
      if (N4.some(([dx, dy]) => inside(x + dx, y + dy))) px(x, y, "#0C0910");
    }
  }

  // Cute fuzzy legs
  if (isBig) {
    for (const [lx, ly] of [
      [24, 38],
      [33, 39],
      [42, 38],
    ] as ReadonlyArray<[number, number]>) {
      px(lx, ly, "#0C0910");
      px(lx + 1, ly, "#2B2533");
      px(lx, ly + 1, "#0C0910");
      px(lx + 1, ly + 1, "#2B2533");
      px(lx, ly + 2, "#0C0910");
    }
  } else {
    const legY = 31;
    for (const lx of [18, 25, 31]) {
      px(lx, legY, "#0C0910");
      px(lx + 1, legY, "#2B2533");
      px(lx, legY + 1, "#0C0910");
    }
  }

  // Big glossy eye + soft rosy cheek blush (friendly ordinary bumblebee face, no royal brow)
  if (isBig) {
    const ex = 11;
    const ey = 22;
    if (asleep) {
      px(ex, ey + 2, "#FDE68A");
      px(ex + 1, ey + 3, "#FDE68A");
      px(ex + 2, ey + 3, "#FDE68A");
      px(ex + 3, ey + 3, "#FDE68A");
      px(ex + 4, ey + 2, "#FDE68A");
    } else {
      for (let dy = 0; dy <= 4; dy += 1) {
        for (let dx = 0; dx <= 4; dx += 1) {
          if ((dx === 0 || dx === 4) && (dy === 0 || dy === 4)) continue;
          px(ex + dx, ey + dy, "#050408");
        }
      }
      px(ex + 1, ey + 1, "#FFFFFF");
      px(ex + 2, ey + 1, "#FFFFFF");
      px(ex + 1, ey + 2, "#FFFFFF");
      px(ex + 2, ey + 2, "#E2E8F0");
      px(ex + 3, ey + 3, "#FDE68A");
    }
    px(ex - 1, ey + 6, "rgba(255, 134, 160, 0.52)");
    px(ex, ey + 6, "rgba(255, 134, 160, 0.80)");
    px(ex + 1, ey + 6, "rgba(255, 134, 160, 0.72)");
    px(ex, ey + 7, "rgba(255, 134, 160, 0.45)");
  } else {
    const ex = 9;
    const ey = 19;
    if (asleep) {
      px(ex, ey + 2, "#FDE68A");
      px(ex + 1, ey + 3, "#FDE68A");
      px(ex + 2, ey + 3, "#FDE68A");
      px(ex + 3, ey + 2, "#FDE68A");
    } else {
      for (let dy = 0; dy <= 3; dy += 1) {
        for (let dx = 0; dx <= 3; dx += 1) px(ex + dx, ey + dy, "#050408");
      }
      px(ex + 1, ey + 1, "#FFFFFF");
      px(ex + 2, ey + 1, "#FFFFFF");
      px(ex + 1, ey + 2, "#FFFFFF");
      px(ex + 3, ey + 3, "#FDE68A");
    }
    px(ex - 1, ey + 5, "rgba(255, 134, 160, 0.68)");
    px(ex, ey + 5, "rgba(255, 134, 160, 0.78)");
  }

  // Cute plush antennae atop the head (unobstructed — bumblebees never wear a crown)
  if (isBig) {
    // Left plush antenna
    px(12, 17, "#0C0910");
    px(11, 16, "#0C0910");
    px(10, 15, "#0C0910");
    px(9, 14, "#0C0910");
    px(8, 13, "#2B2533");
    px(7, 13, "#0C0910");
    px(7, 14, "#0C0910");
    // Right plush antenna
    px(18, 17, "#0C0910");
    px(17, 16, "#0C0910");
    px(16, 15, "#0C0910");
    px(15, 14, "#0C0910");
    px(14, 13, "#0C0910");
    px(13, 12, "#2B2533");
    px(12, 12, "#0C0910");
    px(12, 13, "#0C0910");
  } else {
    const ax = 10;
    const ay = 15;
    px(ax, ay, "#0C0910");
    px(ax - 1, ay - 1, "#0C0910");
    px(ax - 2, ay - 2, "#2B2533");
    px(ax - 3, ay - 2, "#0C0910");
    px(ax + 4, ay - 1, "#0C0910");
    px(ax + 3, ay - 2, "#0C0910");
    px(ax + 2, ay - 3, "#2B2533");
    px(ax + 1, ay - 3, "#0C0910");
  }

  if (isBig) {
    if (pose === "flying") {
      paintBigBumbleWing(
        px,
        frame ? 33.5 : 31.0,
        frame ? 12.4 : 9.2,
        frame ? 7.2 : 5.8,
        frame ? 4.5 : 7.2,
        frame ? -0.38 : -0.30,
        bigFrontPal,
        bigFrontVein,
      );
    } else {
      paintBigBumbleWing(px, 33.5, 14.2, 7.0, 3.5, -0.18, bigFrontPal, bigFrontVein);
    }
  } else if (pose === "flying") {
    paintBumbleWing(
      px,
      frame ? 24.8 : 23.0,
      frame ? 10.6 : 8.2,
      frame ? 5.0 : 4.2,
      frame ? 3.2 : 5.0,
      frame ? -0.38 : -0.30,
      BUMBLE_WING_FRONT,
    );
  } else {
    paintBumbleWing(
      px,
      24.6,
      12.0,
      4.9,
      2.4,
      -0.18,
      BUMBLE_WING_FRONT,
    );
  }

  if (asleep) drawSleepZ(px, 1, 1);
}

const spriteCanvasCache = new Map<string, HTMLCanvasElement>();
const spriteDataCache = new Map<string, string>();

function isQueenSprite(name: string, isCoordinator: boolean): boolean {
  return isCoordinator || name === "coordinator";
}

function getCachedBeeCanvas(
  name: string,
  state: BeeVisualState,
  frame: 0 | 1,
  isCoordinator: boolean,
  species: BeeSpecies = "bee",
): HTMLCanvasElement {
  const queen = isQueenSprite(name, isCoordinator);
  const pose = beeCanvasPose(state);
  const effectiveFrame: 0 | 1 = pose === "flying" ? frame : 0;
  const key = `${name}\0${pose}\0${effectiveFrame}\0${queen ? 1 : 0}\0${species}`;
  let cv = spriteCanvasCache.get(key);
  if (!cv) {
    if (spriteCanvasCache.size > 1024) spriteCanvasCache.clear();
    cv = document.createElement("canvas");
    if (species === "bumblebee") {
      drawBumblebeeToCanvas(cv, name, state, effectiveFrame, queen);
    } else if (queen) {
      drawQueenBeeToCanvas(cv, name, state, effectiveFrame);
    } else {
      drawBeeToCanvas(cv, name, state, effectiveFrame, false);
    }
    spriteCanvasCache.set(key, cv);
  }
  return cv;
}

function blitCachedBee(
  dst: HTMLCanvasElement,
  name: string,
  state: BeeVisualState,
  frame: 0 | 1,
  isCoordinator: boolean,
  species: BeeSpecies = "bee",
): void {
  const src = getCachedBeeCanvas(name, state, frame, isCoordinator, species);
  if (dst.width !== src.width) dst.width = src.width;
  if (dst.height !== src.height) dst.height = src.height;
  const ctx = dst.getContext("2d");
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, src.width, src.height);
  ctx.drawImage(src, 0, 0);
}

export function beeDataUrl(
  name: string,
  state: BeeVisualState = "landed",
  frame: 0 | 1 = 0,
  isCoordinator = false,
  species: BeeSpecies = "bee",
): string {
  const queen = isQueenSprite(name, isCoordinator);
  const key = `${name}\0${state}\0${frame}\0${queen ? 1 : 0}\0${species}`;
  const cached = spriteDataCache.get(key);
  if (cached) return cached;
  if (spriteDataCache.size > 1024) spriteDataCache.clear();
  const url = getCachedBeeCanvas(name, state, frame, queen, species).toDataURL();
  spriteDataCache.set(key, url);
  return url;
}

export function PixelBee({
  name,
  state,
  size = "md",
  isCoordinator = false,
  species = "bee",
  harnessProvider = null,
  hasError = false,
  showSleepZ = false,
  swarming = false,
}: {
  name: string;
  state: BeeVisualState;
  size?: BeeSpriteSize;
  isCoordinator?: boolean;
  species?: BeeSpecies;
  harnessProvider?: HarnessProviderMeta | null;
  hasError?: boolean;
  showSleepZ?: boolean;
  swarming?: boolean;
}) {
  const c0Ref = useRef<HTMLCanvasElement | null>(null);
  const c1Ref = useRef<HTMLCanvasElement | null>(null);
  const queen = isQueenSprite(name, isCoordinator);
  const pose = beeCanvasPose(state);
  const needsTwoFrames = pose === "flying";
  const canvasW = queen ? QUEEN_W : BEE_W;
  const canvasH = queen ? QUEEN_H : BEE_H;

  useEffect(() => {
    if (c0Ref.current) blitCachedBee(c0Ref.current, name, state, 0, queen, species);
    if (needsTwoFrames && c1Ref.current) {
      blitCachedBee(c1Ref.current, name, state, 1, queen, species);
    }
  }, [name, state, queen, species, needsTwoFrames]);

  const sizeClass =
    size === "queen"
      ? "sz-queen"
      : size === "queen-md"
        ? "sz-queen-md"
        : size === "queen-sm"
          ? "sz-queen-sm"
          : size === "queen-xs"
            ? "sz-queen-xs"
            : size === "lg"
              ? "sz-lg"
              : size === "sm"
                ? "sz-sm"
                : size === "xs"
                  ? "sz-xs"
                  : "";
  const hashVal = beeNameHash(name);
  const phaseMs = -((hashVal % 19) * 160);
  const glowVars = beeGlowCssVars(name, queen, species);
  const swarmClasses =
    swarming && !queen ? `bee-swarming ${hashVal % 2 === 1 ? "bee-swarm-ccw" : ""}` : "";
  const showHarnessLogos =
    species === "bumblebee" &&
    harnessProvider !== null &&
    size !== "xs" &&
    size !== "queen-xs" &&
    !hasError &&
    state !== "stopped";
  const ProviderIcon = experimental_ProviderIcon;

  return (
    <span
      className={`beebox ${sizeClass} ${queen ? "bee-queen" : ""} ${
        species === "bumblebee" ? "bee-bumblebee" : ""
      } ${swarmClasses} ${hasError ? "bee-has-error" : ""}`}
      data-state={state}
      style={{
        ...glowVars,
        ["--bee-delay" as string]: `${phaseMs}ms`,
      }}
      aria-hidden="true"
    >
      {state === "working" && !hasError && <span className="bee-aura" />}
      {state === "thinking" && !hasError && <span className="bee-think-aura" />}
      {hasError && <span className="bee-error-aura" />}
      <span className="bee-ground-shadow" aria-hidden="true" />
      <span className="bee-focus-glow" aria-hidden="true" />
      <span className="beewrap">
        <canvas ref={c0Ref} width={canvasW} height={canvasH} />
        {needsTwoFrames && <canvas ref={c1Ref} width={canvasW} height={canvasH} />}
      </span>
      {showHarnessLogos && harnessProvider && (
        <span className="bee-harness-particles" aria-hidden="true">
          {[0, 1].map((idx) => (
            <i key={idx}>
              <ProviderIcon
                providerKind="agent"
                provider={harnessProvider}
                className="bee-harness-logo-icon"
                aria-hidden={true}
              />
            </i>
          ))}
        </span>
      )}
      {state === "working" && !hasError && (
        <span className="bee-sparks" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <i />
          <i />
        </span>
      )}
      {state === "thinking" && !hasError && (
        <>
          <span className="bee-sparks bee-sparks-soft" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="bee-think-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </>
      )}
      {hasError && (
        <span className="bee-error-bang" aria-hidden="true">
          !
        </span>
      )}
      {showSleepZ && state === "stopped" && !hasError && <span className="bee-zzz">z</span>}
    </span>
  );
}
