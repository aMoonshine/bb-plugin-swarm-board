// Extensible Hive Visual Settings & Versioned Skin Standard (`swarm-board.hive-skin/v1`).
// Pure TypeScript with zero external runtime dependencies so it runs identically in browsers and Node.

export const HIVE_SKIN_SCHEMA_VERSION = "swarm-board.hive-skin/v1" as const;

export type HiveSkinSchemaVersion = typeof HIVE_SKIN_SCHEMA_VERSION;

export type HiveSurfacePattern = "honeycomb" | "lunar-craters" | "circuit" | "crystal";

export type HiveParticleStyle = "pollen" | "stardust" | "sparks" | "snow";

export interface HiveSkinCavern {
  bgRadialStops: [string, string, string];
  bgLinearStops: [string, string, string];
  borderColor: string;
}

export interface HiveSkinEmptyCells {
  fillInner: string;
  fillOuter: string;
  stroke: string;
  litTint: string;
  bevelHighlight: string;
}

export interface HiveSkinActiveCells {
  queen: [string, string];
  busy: [string, string];
  warn: [string, string];
  done: [string, string];
  bad: [string, string];
  idle: [string, string];
  sel: [string, string];
  centerGlow: string;
  spillGlow: string;
  honeyCore: string;
  honeyMid: string;
  honeyEdge: string;
  honeyFullCore: string;
  honeyFullMid: string;
  honeyFullEdge: string;
  honeyDripStops: [string, string, string];
}

export interface HiveSkinBees {
  defaultBrightness: number;
  defaultSaturation: number;
  defaultHueShift: number;
  hoverGlow: string;
  selectedGlowInner: string;
  selectedGlowOuter: string;
  sparkColors: [string, string, string];
}

export interface HiveSkinParticles {
  style: HiveParticleStyle;
  colors: [string, string, string];
  glowColor: string;
}

export interface HiveSkinV1 {
  schemaVersion: HiveSkinSchemaVersion;
  id: string;
  name: string;
  author?: string;
  description?: string;
  surfacePattern: HiveSurfacePattern;
  cavern: HiveSkinCavern;
  emptyCells: HiveSkinEmptyCells;
  activeCells: HiveSkinActiveCells;
  bees: HiveSkinBees;
  particles: HiveSkinParticles;
}

export interface HiveVisualSettings {
  skinId: string;
  customSkins: HiveSkinV1[];
  backgroundHueShift: number;
  emptyCellTint: string | null;
  emptyCellBrightness: number;
  activeCellTint: string | null;
  activeCellBrightness: number;
  beeBrightness: number;
  beeSaturation: number;
  animationIntensity: number;
  particleIntensity: number;
}

export interface HiveSkinExportMeta {
  id?: string;
  name?: string;
  author?: string;
  description?: string;
}

export type HiveSkinValidationResult =
  | { ok: true; skin: HiveSkinV1 }
  | { ok: false; error: string };

export const HIVE_VISUAL_SETTINGS_STORAGE_KEY = "swarm-board:hive-visual-settings:v1" as const;

const SKIN_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const HEX6_RE = /^#[0-9a-fA-F]{6}$/;
const HEX3_RE = /^#[0-9a-fA-F]{3}$/;
const RGB_COLOR_RE =
  /^rgb\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\)$/i;
const RGBA_COLOR_RE =
  /^rgba\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?|\.\d+)\s*\)$/i;
const UNSAFE_TEXT_RE = /[<>`]/;
const UNSAFE_TEXT_GLOBAL_RE = /[<>`]/g;

const VALID_SURFACE_PATTERNS: ReadonlySet<HiveSurfacePattern> = new Set([
  "honeycomb",
  "lunar-craters",
  "circuit",
  "crystal",
]);

const VALID_PARTICLE_STYLES: ReadonlySet<HiveParticleStyle> = new Set([
  "pollen",
  "stardust",
  "sparks",
  "snow",
]);

const MAX_CUSTOM_SKINS = 32;

interface ParsedRgba {
  r: number;
  g: number;
  b: number;
  a: number;
  hasAlpha: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, decimals = 3): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function formatNumber(value: number, decimals = 3): string {
  const rounded = roundTo(value, decimals);
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

function sanitizeNumber(raw: unknown, fallback: number, min: number, max: number): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback;
  return clamp(raw, min, max);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseColor(input: string): ParsedRgba | null {
  const s = input.trim();
  if (s.length === 0 || s.length > 64) return null;

  if (HEX_COLOR_RE.test(s)) {
    const hex = s.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0]! + hex[0]!, 16);
      const g = parseInt(hex[1]! + hex[1]!, 16);
      const b = parseInt(hex[2]! + hex[2]!, 16);
      const a = hex.length === 4 ? parseInt(hex[3]! + hex[3]!, 16) / 255 : 1;
      return { r, g, b, a, hasAlpha: hex.length === 4 };
    }
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a, hasAlpha: hex.length === 8 };
  }

  const rgbMatch = RGB_COLOR_RE.exec(s);
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    if (r <= 255 && g <= 255 && b <= 255) {
      return { r, g, b, a: 1, hasAlpha: false };
    }
    return null;
  }

  const rgbaMatch = RGBA_COLOR_RE.exec(s);
  if (rgbaMatch) {
    const r = Number(rgbaMatch[1]);
    const g = Number(rgbaMatch[2]);
    const b = Number(rgbaMatch[3]);
    const a = Number(rgbaMatch[4]);
    if (r <= 255 && g <= 255 && b <= 255 && a >= 0 && a <= 1) {
      return { r, g, b, a, hasAlpha: true };
    }
    return null;
  }

  return null;
}

function isSafeCssColor(value: unknown): value is string {
  return typeof value === "string" && parseColor(value) !== null;
}

function normalizeHexTint(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (HEX6_RE.test(trimmed)) return trimmed.toUpperCase();
  if (HEX3_RE.test(trimmed)) {
    const [, c0, c1, c2] = trimmed;
    return `#${c0}${c0}${c1}${c1}${c2}${c2}`.toUpperCase();
  }
  return null;
}

function toHexByte(n: number): string {
  return clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0").toUpperCase();
}

function formatColor(c: ParsedRgba): string {
  const r = clamp(Math.round(c.r), 0, 255);
  const g = clamp(Math.round(c.g), 0, 255);
  const b = clamp(Math.round(c.b), 0, 255);
  if (c.hasAlpha) {
    return `rgba(${r}, ${g}, ${b}, ${formatNumber(clamp(c.a, 0, 1), 3)})`;
  }
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  } else if (max === gn) {
    h = ((bn - rn) / d + 2) * 60;
  } else {
    h = ((rn - gn) / d + 4) * 60;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = ((h % 360) + 360) % 360 / 360;
  if (s === 0) {
    const v = l * 255;
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t: number): number => {
    let tn = t;
    if (tn < 0) tn += 1;
    if (tn > 1) tn -= 1;
    if (tn < 1 / 6) return p + (q - p) * 6 * tn;
    if (tn < 1 / 2) return q;
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
    return p;
  };
  return [hue2rgb(hn + 1 / 3) * 255, hue2rgb(hn) * 255, hue2rgb(hn - 1 / 3) * 255];
}

function rotateColorHue(color: string, hueShiftDeg: number): string {
  if (hueShiftDeg === 0) return color;
  const base = parseColor(color);
  if (!base) return color;
  const [h, s, l] = rgbToHsl(base.r, base.g, base.b);
  if (s < 0.01) return color;
  const [r, g, b] = hslToRgb(h + hueShiftDeg, s, l);
  return formatColor({ r, g, b, a: base.a, hasAlpha: base.hasAlpha });
}

function applyTintAndBrightness(
  color: string,
  tintHex: string | null,
  brightness: number,
  tintStrength = 0.78,
): string {
  if (!tintHex && brightness === 1) return color;
  const base = parseColor(color);
  if (!base) return color;

  let r = base.r;
  let g = base.g;
  let b = base.b;

  if (tintHex) {
    const tint = parseColor(tintHex);
    if (tint) {
      const [, bs, bl] = rgbToHsl(r, g, b);
      const [th, ts, tl] = rgbToHsl(tint.r, tint.g, tint.b);
      if (ts > 0.04) {
        const targetS = clamp(bs * 0.35 + ts * 0.65, 0, 1);
        const targetL = clamp(bl * 0.84 + tl * 0.16, 0.02, 0.97);
        const [tr, tg, tb] = hslToRgb(th, targetS, targetL);
        r = r + (tr - r) * tintStrength;
        g = g + (tg - g) * tintStrength;
        b = b + (tb - b) * tintStrength;
      } else {
        const mix = tintStrength * 0.55;
        r = r + (tint.r - r) * mix;
        g = g + (tint.g - g) * mix;
        b = b + (tint.b - b) * mix;
      }
    }
  }

  if (brightness !== 1) {
    if (brightness < 1) {
      r *= brightness;
      g *= brightness;
      b *= brightness;
    } else {
      const lift = (brightness - 1) * 16;
      r = r * brightness + lift;
      g = g * brightness + lift;
      b = b * brightness + lift;
    }
  }

  return formatColor({ r, g, b, a: base.a, hasAlpha: base.hasAlpha });
}

export const GOLDEN_HONEYCOMB_SKIN: HiveSkinV1 = {
  schemaVersion: HIVE_SKIN_SCHEMA_VERSION,
  id: "golden-honeycomb",
  name: "Golden Honeycomb",
  author: "Swarm Board",
  description:
    "Warm amber honeycomb cavern with recessed raw-wax empty cells, glowing honey chambers, and drifting golden pollen.",
  surfacePattern: "honeycomb",
  cavern: {
    bgRadialStops: [
      "rgba(162, 100, 18, 0.34)",
      "rgba(72, 44, 10, 0.40)",
      "rgba(20, 13, 6, 0.96)",
    ],
    bgLinearStops: ["#251808", "#181006", "#120B04"],
    borderColor: "rgba(245, 184, 61, 0.28)",
  },
  emptyCells: {
    fillInner: "#171008",
    fillOuter: "#312211",
    stroke: "#B88234",
    litTint: "#F5B83D",
    bevelHighlight: "#FDE68A",
  },
  activeCells: {
    queen: ["#3D2910", "#5E401A"],
    busy: ["#362611", "#543C1C"],
    warn: ["#342412", "#50381C"],
    done: ["#332411", "#4F381B"],
    bad: ["#342016", "#4E3020"],
    idle: ["#2E2419", "#453626"],
    sel: ["#422E14", "#664720"],
    centerGlow: "#FEF08A",
    spillGlow: "#FCD34D",
    honeyCore: "#DF8618",
    honeyMid: "#BD610E",
    honeyEdge: "#7A3408",
    honeyFullCore: "#EE9B22",
    honeyFullMid: "#CC6E10",
    honeyFullEdge: "#8C3E08",
    honeyDripStops: ["#5C2708", "#CC7416", "#E39524"],
  },
  bees: {
    defaultBrightness: 1,
    defaultSaturation: 1,
    defaultHueShift: 0,
    hoverGlow: "rgba(251, 191, 36, 0.55)",
    selectedGlowInner: "rgba(254, 240, 138, 0.92)",
    selectedGlowOuter: "rgba(251, 191, 36, 0.68)",
    sparkColors: ["#FEF08A", "#FDE047", "#FBBF24"],
  },
  particles: {
    style: "pollen",
    colors: ["#FFFBEB", "#FEF08A", "#F59E0B"],
    glowColor: "rgba(251, 191, 36, 0.78)",
  },
};

export const LUNAR_CRATERS_SKIN: HiveSkinV1 = {
  schemaVersion: HIVE_SKIN_SCHEMA_VERSION,
  id: "lunar-craters",
  name: "Lunar Craters",
  author: "Swarm Board",
  description:
    "Moonlit slate and regolith cavern with cratered silver-blue empty hexes, luminous moon-gold and ice-cyan active chambers, and drifting stardust.",
  surfacePattern: "lunar-craters",
  cavern: {
    bgRadialStops: [
      "rgba(96, 134, 184, 0.28)",
      "rgba(33, 47, 74, 0.44)",
      "rgba(9, 13, 24, 0.96)",
    ],
    bgLinearStops: ["#121B2E", "#0C1322", "#070B15"],
    borderColor: "rgba(148, 197, 255, 0.30)",
  },
  emptyCells: {
    fillInner: "#101726",
    fillOuter: "#23304A",
    stroke: "#7D94B8",
    litTint: "#93C5FD",
    bevelHighlight: "#E2EEFF",
  },
  activeCells: {
    queen: ["#352F21", "#574C33"],
    busy: ["#1C2B42", "#2D4568"],
    warn: ["#1D283E", "#2E4062"],
    done: ["#1B273B", "#2C405E"],
    bad: ["#262238", "#3B3554"],
    idle: ["#182234", "#273752"],
    sel: ["#243852", "#3A5880"],
    centerGlow: "#E0F2FE",
    spillGlow: "#BAE6FD",
    honeyCore: "#82BAE6",
    honeyMid: "#5182AE",
    honeyEdge: "#2B405E",
    honeyFullCore: "#EAD086",
    honeyFullMid: "#7BAFD4",
    honeyFullEdge: "#354D70",
    honeyDripStops: ["#5C4418", "#C89B3C", "#F2DA8E"],
  },
  bees: {
    defaultBrightness: 1.04,
    defaultSaturation: 0.92,
    defaultHueShift: 0,
    hoverGlow: "rgba(186, 230, 253, 0.58)",
    selectedGlowInner: "rgba(248, 250, 252, 0.94)",
    selectedGlowOuter: "rgba(229, 200, 120, 0.72)",
    sparkColors: ["#F8FAFC", "#BAE6FD", "#FDE68A"],
  },
  particles: {
    style: "stardust",
    colors: ["#F8FAFC", "#BAE6FD", "#E5C878"],
    glowColor: "rgba(186, 230, 253, 0.78)",
  },
};

export const CYBER_AMBER_SKIN: HiveSkinV1 = {
  schemaVersion: HIVE_SKIN_SCHEMA_VERSION,
  id: "cyber-amber",
  name: "Cyber Amber",
  author: "Swarm Board",
  description:
    "Deep obsidian and indigo circuit cavern with etched dark-slate empty cells, vivid neon-amber and cyan chambers, and electric sparks.",
  surfacePattern: "circuit",
  cavern: {
    bgRadialStops: [
      "rgba(56, 44, 118, 0.34)",
      "rgba(24, 20, 56, 0.48)",
      "rgba(7, 8, 18, 0.98)",
    ],
    bgLinearStops: ["#101128", "#0A0C1D", "#060712"],
    borderColor: "rgba(34, 211, 238, 0.32)",
  },
  emptyCells: {
    fillInner: "#0B0E1A",
    fillOuter: "#182036",
    stroke: "#3B527A",
    litTint: "#22D3EE",
    bevelHighlight: "#67E8F9",
  },
  activeCells: {
    queen: ["#3B2209", "#663A0E"],
    busy: ["#39230A", "#613A10"],
    warn: ["#36220B", "#5B3711"],
    done: ["#33200B", "#553511"],
    bad: ["#3B1D0D", "#5E2E14"],
    idle: ["#2F1F0D", "#4D3214"],
    sel: ["#452A0C", "#704414"],
    centerGlow: "#FDE047",
    spillGlow: "#F59E0B",
    honeyCore: "#F59E0B",
    honeyMid: "#C2410C",
    honeyEdge: "#6B2408",
    honeyFullCore: "#FBBF24",
    honeyFullMid: "#EA580C",
    honeyFullEdge: "#7C2D08",
    honeyDripStops: ["#6B2806", "#D97706", "#FBBF24"],
  },
  bees: {
    defaultBrightness: 1.06,
    defaultSaturation: 1.14,
    defaultHueShift: 0,
    hoverGlow: "rgba(251, 191, 36, 0.62)",
    selectedGlowInner: "rgba(254, 240, 138, 0.95)",
    selectedGlowOuter: "rgba(245, 158, 11, 0.78)",
    sparkColors: ["#FEF08A", "#FACC15", "#FB923C"],
  },
  particles: {
    style: "sparks",
    colors: ["#E0F2FE", "#22D3EE", "#F59E0B"],
    glowColor: "rgba(34, 211, 238, 0.82)",
  },
};

export const BUILTIN_HIVE_SKINS: readonly HiveSkinV1[] = [
  GOLDEN_HONEYCOMB_SKIN,
  LUNAR_CRATERS_SKIN,
  CYBER_AMBER_SKIN,
];

const BUILTIN_SKIN_IDS: ReadonlySet<string> = new Set(BUILTIN_HIVE_SKINS.map((s) => s.id));

export const DEFAULT_HIVE_VISUAL_SETTINGS: HiveVisualSettings = {
  skinId: GOLDEN_HONEYCOMB_SKIN.id,
  customSkins: [],
  backgroundHueShift: 0,
  emptyCellTint: null,
  emptyCellBrightness: 1,
  activeCellTint: null,
  activeCellBrightness: 1,
  beeBrightness: 1,
  beeSaturation: 1,
  animationIntensity: 1,
  particleIntensity: 1,
};

function cloneSkin(skin: HiveSkinV1): HiveSkinV1 {
  const cloned: HiveSkinV1 = {
    schemaVersion: skin.schemaVersion,
    id: skin.id,
    name: skin.name,
    surfacePattern: skin.surfacePattern,
    cavern: {
      bgRadialStops: [...skin.cavern.bgRadialStops],
      bgLinearStops: [...skin.cavern.bgLinearStops],
      borderColor: skin.cavern.borderColor,
    },
    emptyCells: { ...skin.emptyCells },
    activeCells: {
      queen: [...skin.activeCells.queen],
      busy: [...skin.activeCells.busy],
      warn: [...skin.activeCells.warn],
      done: [...skin.activeCells.done],
      bad: [...skin.activeCells.bad],
      idle: [...skin.activeCells.idle],
      sel: [...skin.activeCells.sel],
      centerGlow: skin.activeCells.centerGlow,
      spillGlow: skin.activeCells.spillGlow,
      honeyCore: skin.activeCells.honeyCore,
      honeyMid: skin.activeCells.honeyMid,
      honeyEdge: skin.activeCells.honeyEdge,
      honeyFullCore: skin.activeCells.honeyFullCore,
      honeyFullMid: skin.activeCells.honeyFullMid,
      honeyFullEdge: skin.activeCells.honeyFullEdge,
      honeyDripStops: [...skin.activeCells.honeyDripStops],
    },
    bees: {
      ...skin.bees,
      sparkColors: [...skin.bees.sparkColors],
    },
    particles: {
      style: skin.particles.style,
      colors: [...skin.particles.colors],
      glowColor: skin.particles.glowColor,
    },
  };
  if (skin.author !== undefined) cloned.author = skin.author;
  if (skin.description !== undefined) cloned.description = skin.description;
  return cloned;
}

function validateColorField(
  obj: Record<string, unknown>,
  key: string,
  path: string,
): { ok: true; value: string } | { ok: false; error: string } {
  const val = obj[key];
  if (!isSafeCssColor(val)) {
    return { ok: false, error: `Invalid or unsafe color at ${path}.${key}` };
  }
  return { ok: true, value: val.trim() };
}

function validateColorTuple2(
  obj: Record<string, unknown>,
  key: string,
  path: string,
): { ok: true; value: [string, string] } | { ok: false; error: string } {
  const val = obj[key];
  if (!Array.isArray(val) || val.length !== 2) {
    return { ok: false, error: `Expected 2-color tuple at ${path}.${key}` };
  }
  if (!isSafeCssColor(val[0]) || !isSafeCssColor(val[1])) {
    return { ok: false, error: `Invalid or unsafe color in ${path}.${key}` };
  }
  return { ok: true, value: [val[0].trim(), val[1].trim()] };
}

function validateColorTuple3(
  obj: Record<string, unknown>,
  key: string,
  path: string,
): { ok: true; value: [string, string, string] } | { ok: false; error: string } {
  const val = obj[key];
  if (!Array.isArray(val) || val.length !== 3) {
    return { ok: false, error: `Expected 3-color tuple at ${path}.${key}` };
  }
  if (!isSafeCssColor(val[0]) || !isSafeCssColor(val[1]) || !isSafeCssColor(val[2])) {
    return { ok: false, error: `Invalid or unsafe color in ${path}.${key}` };
  }
  return { ok: true, value: [val[0].trim(), val[1].trim(), val[2].trim()] };
}

function validateBoundedNumber(
  obj: Record<string, unknown>,
  key: string,
  path: string,
  min: number,
  max: number,
): { ok: true; value: number } | { ok: false; error: string } {
  const val = obj[key];
  if (typeof val !== "number" || !Number.isFinite(val) || val < min || val > max) {
    return {
      ok: false,
      error: `Expected number in [${min}, ${max}] at ${path}.${key}`,
    };
  }
  return { ok: true, value: val };
}

function validateOptionalText(
  raw: unknown,
  field: string,
  maxLen: number,
): { ok: true; value: string | undefined } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, value: undefined };
  if (typeof raw !== "string") {
    return { ok: false, error: `Expected string at ${field}` };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { ok: true, value: undefined };
  if (trimmed.length > maxLen || UNSAFE_TEXT_RE.test(trimmed)) {
    return {
      ok: false,
      error: `Invalid text at ${field} (max ${maxLen} chars, no HTML/script characters)`,
    };
  }
  return { ok: true, value: trimmed };
}

export function validateHiveSkinJson(input: unknown): HiveSkinValidationResult {
  let raw: unknown = input;
  if (typeof input === "string") {
    try {
      raw = JSON.parse(input);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "malformed JSON";
      return { ok: false, error: `Invalid JSON: ${msg}` };
    }
  }

  if (!isRecord(raw)) {
    return { ok: false, error: "Skin payload must be a JSON object" };
  }

  if (raw.schemaVersion !== HIVE_SKIN_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Unsupported schemaVersion (expected "${HIVE_SKIN_SCHEMA_VERSION}")`,
    };
  }

  if (typeof raw.id !== "string" || !SKIN_ID_RE.test(raw.id)) {
    return {
      ok: false,
      error: "Invalid skin id (must match ^[a-z0-9][a-z0-9-]{0,39}$)",
    };
  }

  if (typeof raw.name !== "string") {
    return { ok: false, error: "Skin name must be a non-empty string" };
  }
  const name = raw.name.trim();
  if (name.length === 0 || name.length > 60 || UNSAFE_TEXT_RE.test(name)) {
    return {
      ok: false,
      error: "Invalid skin name (1..60 chars, no HTML/script characters)",
    };
  }

  const authorRes = validateOptionalText(raw.author, "author", 60);
  if (!authorRes.ok) return authorRes;

  const descRes = validateOptionalText(raw.description, "description", 240);
  if (!descRes.ok) return descRes;

  if (
    typeof raw.surfacePattern !== "string" ||
    !VALID_SURFACE_PATTERNS.has(raw.surfacePattern as HiveSurfacePattern)
  ) {
    return {
      ok: false,
      error: 'Invalid surfacePattern (expected "honeycomb" | "lunar-craters" | "circuit" | "crystal")',
    };
  }

  if (!isRecord(raw.cavern)) {
    return { ok: false, error: "Missing or invalid cavern object" };
  }
  const bgRadialStops = validateColorTuple3(raw.cavern, "bgRadialStops", "cavern");
  if (!bgRadialStops.ok) return bgRadialStops;
  const bgLinearStops = validateColorTuple3(raw.cavern, "bgLinearStops", "cavern");
  if (!bgLinearStops.ok) return bgLinearStops;
  const borderColor = validateColorField(raw.cavern, "borderColor", "cavern");
  if (!borderColor.ok) return borderColor;

  if (!isRecord(raw.emptyCells)) {
    return { ok: false, error: "Missing or invalid emptyCells object" };
  }
  const fillInner = validateColorField(raw.emptyCells, "fillInner", "emptyCells");
  if (!fillInner.ok) return fillInner;
  const fillOuter = validateColorField(raw.emptyCells, "fillOuter", "emptyCells");
  if (!fillOuter.ok) return fillOuter;
  const stroke = validateColorField(raw.emptyCells, "stroke", "emptyCells");
  if (!stroke.ok) return stroke;
  const litTint = validateColorField(raw.emptyCells, "litTint", "emptyCells");
  if (!litTint.ok) return litTint;
  const bevelHighlight = validateColorField(raw.emptyCells, "bevelHighlight", "emptyCells");
  if (!bevelHighlight.ok) return bevelHighlight;

  if (!isRecord(raw.activeCells)) {
    return { ok: false, error: "Missing or invalid activeCells object" };
  }
  const queen = validateColorTuple2(raw.activeCells, "queen", "activeCells");
  if (!queen.ok) return queen;
  const busy = validateColorTuple2(raw.activeCells, "busy", "activeCells");
  if (!busy.ok) return busy;
  const warn = validateColorTuple2(raw.activeCells, "warn", "activeCells");
  if (!warn.ok) return warn;
  const done = validateColorTuple2(raw.activeCells, "done", "activeCells");
  if (!done.ok) return done;
  const bad = validateColorTuple2(raw.activeCells, "bad", "activeCells");
  if (!bad.ok) return bad;
  const idle = validateColorTuple2(raw.activeCells, "idle", "activeCells");
  if (!idle.ok) return idle;
  const sel = validateColorTuple2(raw.activeCells, "sel", "activeCells");
  if (!sel.ok) return sel;
  const centerGlow = validateColorField(raw.activeCells, "centerGlow", "activeCells");
  if (!centerGlow.ok) return centerGlow;
  const spillGlow = validateColorField(raw.activeCells, "spillGlow", "activeCells");
  if (!spillGlow.ok) return spillGlow;
  const honeyCore = validateColorField(raw.activeCells, "honeyCore", "activeCells");
  if (!honeyCore.ok) return honeyCore;
  const honeyMid = validateColorField(raw.activeCells, "honeyMid", "activeCells");
  if (!honeyMid.ok) return honeyMid;
  const honeyEdge = validateColorField(raw.activeCells, "honeyEdge", "activeCells");
  if (!honeyEdge.ok) return honeyEdge;
  const honeyFullCore = validateColorField(raw.activeCells, "honeyFullCore", "activeCells");
  if (!honeyFullCore.ok) return honeyFullCore;
  const honeyFullMid = validateColorField(raw.activeCells, "honeyFullMid", "activeCells");
  if (!honeyFullMid.ok) return honeyFullMid;
  const honeyFullEdge = validateColorField(raw.activeCells, "honeyFullEdge", "activeCells");
  if (!honeyFullEdge.ok) return honeyFullEdge;
  const honeyDripStops = validateColorTuple3(raw.activeCells, "honeyDripStops", "activeCells");
  if (!honeyDripStops.ok) return honeyDripStops;

  if (!isRecord(raw.bees)) {
    return { ok: false, error: "Missing or invalid bees object" };
  }
  const defaultBrightness = validateBoundedNumber(
    raw.bees,
    "defaultBrightness",
    "bees",
    0.5,
    1.8,
  );
  if (!defaultBrightness.ok) return defaultBrightness;
  const defaultSaturation = validateBoundedNumber(
    raw.bees,
    "defaultSaturation",
    "bees",
    0.2,
    2.0,
  );
  if (!defaultSaturation.ok) return defaultSaturation;
  const defaultHueShift = validateBoundedNumber(
    raw.bees,
    "defaultHueShift",
    "bees",
    -180,
    180,
  );
  if (!defaultHueShift.ok) return defaultHueShift;
  const hoverGlow = validateColorField(raw.bees, "hoverGlow", "bees");
  if (!hoverGlow.ok) return hoverGlow;
  const selectedGlowInner = validateColorField(raw.bees, "selectedGlowInner", "bees");
  if (!selectedGlowInner.ok) return selectedGlowInner;
  const selectedGlowOuter = validateColorField(raw.bees, "selectedGlowOuter", "bees");
  if (!selectedGlowOuter.ok) return selectedGlowOuter;
  const sparkColors = validateColorTuple3(raw.bees, "sparkColors", "bees");
  if (!sparkColors.ok) return sparkColors;

  if (!isRecord(raw.particles)) {
    return { ok: false, error: "Missing or invalid particles object" };
  }
  if (
    typeof raw.particles.style !== "string" ||
    !VALID_PARTICLE_STYLES.has(raw.particles.style as HiveParticleStyle)
  ) {
    return {
      ok: false,
      error: 'Invalid particles.style (expected "pollen" | "stardust" | "sparks" | "snow")',
    };
  }
  const particleColors = validateColorTuple3(raw.particles, "colors", "particles");
  if (!particleColors.ok) return particleColors;
  const glowColor = validateColorField(raw.particles, "glowColor", "particles");
  if (!glowColor.ok) return glowColor;

  const skin: HiveSkinV1 = {
    schemaVersion: HIVE_SKIN_SCHEMA_VERSION,
    id: raw.id,
    name,
    surfacePattern: raw.surfacePattern as HiveSurfacePattern,
    cavern: {
      bgRadialStops: bgRadialStops.value,
      bgLinearStops: bgLinearStops.value,
      borderColor: borderColor.value,
    },
    emptyCells: {
      fillInner: fillInner.value,
      fillOuter: fillOuter.value,
      stroke: stroke.value,
      litTint: litTint.value,
      bevelHighlight: bevelHighlight.value,
    },
    activeCells: {
      queen: queen.value,
      busy: busy.value,
      warn: warn.value,
      done: done.value,
      bad: bad.value,
      idle: idle.value,
      sel: sel.value,
      centerGlow: centerGlow.value,
      spillGlow: spillGlow.value,
      honeyCore: honeyCore.value,
      honeyMid: honeyMid.value,
      honeyEdge: honeyEdge.value,
      honeyFullCore: honeyFullCore.value,
      honeyFullMid: honeyFullMid.value,
      honeyFullEdge: honeyFullEdge.value,
      honeyDripStops: honeyDripStops.value,
    },
    bees: {
      defaultBrightness: defaultBrightness.value,
      defaultSaturation: defaultSaturation.value,
      defaultHueShift: defaultHueShift.value,
      hoverGlow: hoverGlow.value,
      selectedGlowInner: selectedGlowInner.value,
      selectedGlowOuter: selectedGlowOuter.value,
      sparkColors: sparkColors.value,
    },
    particles: {
      style: raw.particles.style as HiveParticleStyle,
      colors: particleColors.value,
      glowColor: glowColor.value,
    },
  };

  if (authorRes.value !== undefined) skin.author = authorRes.value;
  if (descRes.value !== undefined) skin.description = descRes.value;

  return { ok: true, skin };
}

export function sanitizeHiveVisualSettings(raw: unknown): HiveVisualSettings {
  if (!isRecord(raw)) {
    return { ...DEFAULT_HIVE_VISUAL_SETTINGS, customSkins: [] };
  }

  const customSkins: HiveSkinV1[] = [];
  const seenCustomIds = new Set<string>();
  if (Array.isArray(raw.customSkins)) {
    for (const candidate of raw.customSkins) {
      if (customSkins.length >= MAX_CUSTOM_SKINS) break;
      const res = validateHiveSkinJson(candidate);
      if (!res.ok) continue;
      if (BUILTIN_SKIN_IDS.has(res.skin.id) || seenCustomIds.has(res.skin.id)) continue;
      seenCustomIds.add(res.skin.id);
      customSkins.push(res.skin);
    }
  }

  const rawSkinId = typeof raw.skinId === "string" ? raw.skinId.trim() : "";
  const skinId =
    BUILTIN_SKIN_IDS.has(rawSkinId) || seenCustomIds.has(rawSkinId)
      ? rawSkinId
      : DEFAULT_HIVE_VISUAL_SETTINGS.skinId;

  return {
    skinId,
    customSkins,
    backgroundHueShift: sanitizeNumber(raw.backgroundHueShift, 0, -180, 180),
    emptyCellTint: normalizeHexTint(raw.emptyCellTint),
    emptyCellBrightness: sanitizeNumber(raw.emptyCellBrightness, 1, 0.5, 1.6),
    activeCellTint: normalizeHexTint(raw.activeCellTint),
    activeCellBrightness: sanitizeNumber(raw.activeCellBrightness, 1, 0.6, 1.5),
    beeBrightness: sanitizeNumber(raw.beeBrightness, 1, 0.6, 1.5),
    beeSaturation: sanitizeNumber(raw.beeSaturation, 1, 0.4, 1.6),
    animationIntensity: sanitizeNumber(raw.animationIntensity, 1, 0, 2),
    particleIntensity: sanitizeNumber(raw.particleIntensity, 1, 0, 2),
  };
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window === "undefined") {
      const desc = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
      if (!desc || !("value" in desc) || !desc.value) return null;
      const storage = desc.value as Storage;
      return typeof storage.getItem === "function" && typeof storage.setItem === "function"
        ? storage
        : null;
    }
    const storage = window.localStorage;
    if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") {
      return null;
    }
    return storage;
  } catch {
    return null;
  }
}

export function loadHiveVisualSettings(): HiveVisualSettings {
  const storage = getSafeStorage();
  if (!storage) {
    return { ...DEFAULT_HIVE_VISUAL_SETTINGS, customSkins: [] };
  }
  try {
    const raw = storage.getItem(HIVE_VISUAL_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_HIVE_VISUAL_SETTINGS, customSkins: [] };
    return sanitizeHiveVisualSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_HIVE_VISUAL_SETTINGS, customSkins: [] };
  }
}

export function saveHiveVisualSettings(settings: HiveVisualSettings): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    const clean = sanitizeHiveVisualSettings(settings);
    storage.setItem(HIVE_VISUAL_SETTINGS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota or security errors in restricted environments.
  }
}

export function getAllHiveSkins(settings: HiveVisualSettings): HiveSkinV1[] {
  const seen = new Set<string>(BUILTIN_SKIN_IDS);
  const all: HiveSkinV1[] = BUILTIN_HIVE_SKINS.map(cloneSkin);
  if (Array.isArray(settings.customSkins)) {
    for (const candidate of settings.customSkins) {
      const res = validateHiveSkinJson(candidate);
      if (!res.ok || seen.has(res.skin.id)) continue;
      seen.add(res.skin.id);
      all.push(res.skin);
    }
  }
  return all;
}

export function resolveEffectiveHiveSkin(settings: HiveVisualSettings): HiveSkinV1 {
  const all = getAllHiveSkins(settings);
  const base = all.find((s) => s.id === settings.skinId) ?? all[0]!;
  const resolved = cloneSkin(base);

  const emptyTint = normalizeHexTint(settings.emptyCellTint);
  const emptyBright = sanitizeNumber(settings.emptyCellBrightness, 1, 0.5, 1.6);
  if (emptyTint !== null || emptyBright !== 1) {
    resolved.emptyCells = {
      fillInner: applyTintAndBrightness(resolved.emptyCells.fillInner, emptyTint, emptyBright, 0.78),
      fillOuter: applyTintAndBrightness(resolved.emptyCells.fillOuter, emptyTint, emptyBright, 0.78),
      stroke: applyTintAndBrightness(resolved.emptyCells.stroke, emptyTint, emptyBright, 0.82),
      litTint: applyTintAndBrightness(resolved.emptyCells.litTint, emptyTint, emptyBright, 0.84),
      bevelHighlight: applyTintAndBrightness(
        resolved.emptyCells.bevelHighlight,
        emptyTint,
        emptyBright,
        0.72,
      ),
    };
  }

  const activeTint = normalizeHexTint(settings.activeCellTint);
  const activeBright = sanitizeNumber(settings.activeCellBrightness, 1, 0.6, 1.5);
  if (activeTint !== null || activeBright !== 1) {
    const blendPair = (pair: [string, string], strength = 0.78): [string, string] => [
      applyTintAndBrightness(pair[0], activeTint, activeBright, strength),
      applyTintAndBrightness(pair[1], activeTint, activeBright, strength),
    ];
    const ac = resolved.activeCells;
    resolved.activeCells = {
      queen: blendPair(ac.queen, 0.78),
      busy: blendPair(ac.busy, 0.78),
      warn: blendPair(ac.warn, 0.72),
      done: blendPair(ac.done, 0.45),
      bad: blendPair(ac.bad, 0.45),
      idle: blendPair(ac.idle, 0.75),
      sel: blendPair(ac.sel, 0.8),
      centerGlow: applyTintAndBrightness(ac.centerGlow, activeTint, activeBright, 0.75),
      spillGlow: applyTintAndBrightness(ac.spillGlow, activeTint, activeBright, 0.82),
      honeyCore: applyTintAndBrightness(ac.honeyCore, activeTint, activeBright, 0.8),
      honeyMid: applyTintAndBrightness(ac.honeyMid, activeTint, activeBright, 0.82),
      honeyEdge: applyTintAndBrightness(ac.honeyEdge, activeTint, activeBright, 0.82),
      honeyFullCore: applyTintAndBrightness(ac.honeyFullCore, activeTint, activeBright, 0.8),
      honeyFullMid: applyTintAndBrightness(ac.honeyFullMid, activeTint, activeBright, 0.82),
      honeyFullEdge: applyTintAndBrightness(ac.honeyFullEdge, activeTint, activeBright, 0.82),
      honeyDripStops: [
        applyTintAndBrightness(ac.honeyDripStops[0], activeTint, activeBright, 0.8),
        applyTintAndBrightness(ac.honeyDripStops[1], activeTint, activeBright, 0.82),
        applyTintAndBrightness(ac.honeyDripStops[2], activeTint, activeBright, 0.82),
      ],
    };
  }

  const bgHueShift = sanitizeNumber(settings.backgroundHueShift, 0, -180, 180);
  if (bgHueShift !== 0) {
    resolved.cavern = {
      bgRadialStops: [
        rotateColorHue(resolved.cavern.bgRadialStops[0], bgHueShift),
        rotateColorHue(resolved.cavern.bgRadialStops[1], bgHueShift),
        rotateColorHue(resolved.cavern.bgRadialStops[2], bgHueShift),
      ],
      bgLinearStops: [
        rotateColorHue(resolved.cavern.bgLinearStops[0], bgHueShift),
        rotateColorHue(resolved.cavern.bgLinearStops[1], bgHueShift),
        rotateColorHue(resolved.cavern.bgLinearStops[2], bgHueShift),
      ],
      borderColor: rotateColorHue(resolved.cavern.borderColor, bgHueShift),
    };
    resolved.emptyCells = {
      fillInner: rotateColorHue(resolved.emptyCells.fillInner, bgHueShift),
      fillOuter: rotateColorHue(resolved.emptyCells.fillOuter, bgHueShift),
      stroke: rotateColorHue(resolved.emptyCells.stroke, bgHueShift),
      litTint: rotateColorHue(resolved.emptyCells.litTint, bgHueShift),
      bevelHighlight: rotateColorHue(resolved.emptyCells.bevelHighlight, bgHueShift),
    };
  }

  return resolved;
}

export function hiveVisualCssVars(
  settings: HiveVisualSettings,
  skin: HiveSkinV1,
): Record<string, string> {
  const beeBrightSetting = sanitizeNumber(settings.beeBrightness, 1, 0.6, 1.5);
  const beeSatSetting = sanitizeNumber(settings.beeSaturation, 1, 0.4, 1.6);
  const animIntensity = sanitizeNumber(settings.animationIntensity, 1, 0, 2);
  const partIntensity = sanitizeNumber(settings.particleIntensity, 1, 0, 2);

  const effBeeBright = clamp(skin.bees.defaultBrightness * beeBrightSetting, 0.4, 2.2);
  const effBeeSat = clamp(skin.bees.defaultSaturation * beeSatSetting, 0.2, 2.4);
  const effBeeHue = clamp(skin.bees.defaultHueShift, -360, 360);

  const animSpeed = animIntensity;
  const animAmp = animIntensity <= 1 ? animIntensity : 1 + (animIntensity - 1) * 0.65;
  const sparkBoost = partIntensity;
  const particleOpacity = partIntensity <= 1 ? partIntensity : 1 + (partIntensity - 1) * 0.45;

  const [r0, r1, r2] = skin.cavern.bgRadialStops;
  const [l0, l1, l2] = skin.cavern.bgLinearStops;
  const [p0, p1, p2] = skin.particles.colors;
  const [sp0, sp1, sp2] = skin.bees.sparkColors;

  const brightStr = formatNumber(effBeeBright, 3);
  const satStr = formatNumber(effBeeSat, 3);
  const hueStr = `${formatNumber(effBeeHue, 1)}deg`;

  return {
    "--hive-cavern-bg": `radial-gradient(ellipse 68% 66% at 50% 50%, ${r0} 0%, ${r1} 48%, ${r2} 100%), linear-gradient(180deg, ${l0} 0%, ${l1} 55%, ${l2} 100%)`,
    "--hive-cavern-border": skin.cavern.borderColor,
    "--hive-bee-brightness": brightStr,
    "--hive-bee-saturation": satStr,
    "--hive-bee-hue-rotate": hueStr,
    "--hive-bee-filter": `brightness(${brightStr}) saturate(${satStr}) hue-rotate(${hueStr})`,
    "--hive-bee-hover-glow": skin.bees.hoverGlow,
    "--hive-bee-sel-glow-inner": skin.bees.selectedGlowInner,
    "--hive-bee-sel-glow-outer": skin.bees.selectedGlowOuter,
    "--hive-spark-color-1": sp0,
    "--hive-spark-color-2": sp1,
    "--hive-spark-color-3": sp2,
    "--hive-particle-color-1": p0,
    "--hive-particle-color-2": p1,
    "--hive-particle-color-3": p2,
    "--hive-particle-glow": skin.particles.glowColor,
    "--hive-particle-bg": `radial-gradient(circle, ${p0} 0%, ${p1} 38%, ${p2} 74%, transparent 100%)`,
    "--hive-anim-speed": formatNumber(animSpeed, 3),
    "--hive-anim-amp": formatNumber(animAmp, 3),
    "--hive-anim-play-state": animSpeed <= 0 ? "paused" : "running",
    "--hive-spark-boost": formatNumber(sparkBoost, 3),
    "--hive-particle-opacity": formatNumber(particleOpacity, 3),
  };
}

function slugifySkinId(raw: string, fallback: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  if (SKIN_ID_RE.test(cleaned)) return cleaned;
  return fallback;
}

function sanitizeExportText(raw: string | undefined, maxLen: number): string | undefined {
  if (raw === undefined) return undefined;
  const cleaned = raw.replace(UNSAFE_TEXT_GLOBAL_RE, "").trim().slice(0, maxLen).trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

export function exportHiveSkinJson(
  settings: HiveVisualSettings,
  meta?: HiveSkinExportMeta,
): string {
  const effective = resolveEffectiveHiveSkin(settings);
  const beeBrightSetting = sanitizeNumber(settings.beeBrightness, 1, 0.6, 1.5);
  const beeSatSetting = sanitizeNumber(settings.beeSaturation, 1, 0.4, 1.6);

  const defaultSlug = slugifySkinId(`${effective.id}-custom`, "custom-hive-skin");
  const id = meta?.id ? slugifySkinId(meta.id, defaultSlug) : defaultSlug;
  const name =
    sanitizeExportText(meta?.name, 60) ??
    sanitizeExportText(`${effective.name} Custom`, 60) ??
    "Custom Hive Skin";
  const author = sanitizeExportText(meta?.author, 60) ?? effective.author;
  const description = sanitizeExportText(meta?.description, 240) ?? effective.description;

  const exported: HiveSkinV1 = {
    ...effective,
    schemaVersion: HIVE_SKIN_SCHEMA_VERSION,
    id,
    name,
    bees: {
      ...effective.bees,
      defaultBrightness: roundTo(clamp(effective.bees.defaultBrightness * beeBrightSetting, 0.5, 1.8), 3),
      defaultSaturation: roundTo(clamp(effective.bees.defaultSaturation * beeSatSetting, 0.2, 2.0), 3),
      defaultHueShift: roundTo(clamp(effective.bees.defaultHueShift, -180, 180), 1),
    },
  };

  if (author !== undefined) {
    exported.author = author;
  } else {
    delete exported.author;
  }
  if (description !== undefined) {
    exported.description = description;
  } else {
    delete exported.description;
  }

  return JSON.stringify(exported, null, 2);
}
