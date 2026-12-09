import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  BUILTIN_HIVE_SKINS,
  CYBER_AMBER_SKIN,
  DEFAULT_HIVE_VISUAL_SETTINGS,
  exportHiveSkinJson,
  getAllHiveSkins,
  GOLDEN_HONEYCOMB_SKIN,
  HIVE_SKIN_SCHEMA_VERSION,
  HIVE_VISUAL_SETTINGS_STORAGE_KEY,
  hiveVisualCssVars,
  loadHiveVisualSettings,
  LUNAR_CRATERS_SKIN,
  resolveEffectiveHiveSkin,
  sanitizeHiveVisualSettings,
  saveHiveVisualSettings,
  validateHiveSkinJson,
  type HiveSkinV1,
  type HiveVisualSettings,
} from "../hive-skins.ts";

function parseHexRgb(hex: string): [number, number, number] {
  assert.match(hex, /^#[0-9A-Fa-f]{6}$/);
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function luma(hex: string): number {
  const [r, g, b] = parseHexRgb(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test("built-in skins validate cleanly and match golden-honeycomb palette faithfully", () => {
  assert.equal(BUILTIN_HIVE_SKINS.length, 3);
  assert.deepEqual(
    BUILTIN_HIVE_SKINS.map((s) => s.id),
    ["golden-honeycomb", "lunar-craters", "cyber-amber"],
  );

  for (const skin of BUILTIN_HIVE_SKINS) {
    const res = validateHiveSkinJson(skin);
    assert.equal(res.ok, true, `Built-in skin ${skin.id} failed validation`);
    assert.equal(skin.schemaVersion, HIVE_SKIN_SCHEMA_VERSION);
  }

  // Exact Golden Honeycomb fidelity against hive-map.tsx & bee-sprites.css
  assert.equal(GOLDEN_HONEYCOMB_SKIN.surfacePattern, "honeycomb");
  assert.equal(GOLDEN_HONEYCOMB_SKIN.particles.style, "pollen");
  assert.equal(GOLDEN_HONEYCOMB_SKIN.cavern.borderColor, "rgba(245, 184, 61, 0.28)");
  assert.deepEqual(GOLDEN_HONEYCOMB_SKIN.cavern.bgLinearStops, ["#251808", "#181006", "#120B04"]);
  assert.equal(GOLDEN_HONEYCOMB_SKIN.emptyCells.fillInner, "#171008");
  assert.equal(GOLDEN_HONEYCOMB_SKIN.emptyCells.fillOuter, "#312211");
  assert.equal(GOLDEN_HONEYCOMB_SKIN.emptyCells.stroke, "#B88234");
  assert.deepEqual(GOLDEN_HONEYCOMB_SKIN.activeCells.queen, ["#3D2910", "#5E401A"]);
  assert.deepEqual(GOLDEN_HONEYCOMB_SKIN.activeCells.busy, ["#362611", "#543C1C"]);
  assert.deepEqual(GOLDEN_HONEYCOMB_SKIN.activeCells.done, ["#332411", "#4F381B"]);
  assert.deepEqual(GOLDEN_HONEYCOMB_SKIN.activeCells.bad, ["#342016", "#4E3020"]);
  for (const hex of GOLDEN_HONEYCOMB_SKIN.activeCells.done) {
    const [r, g, b] = parseHexRgb(hex);
    assert.ok(r > g && g > b, `Expected warm amber-wax done cell body, got ${hex}`);
  }
  assert.deepEqual(GOLDEN_HONEYCOMB_SKIN.activeCells.honeyDripStops, [
    "#5C2708",
    "#CC7416",
    "#E39524",
  ]);
  assert.equal(GOLDEN_HONEYCOMB_SKIN.bees.defaultBrightness, 1);
  assert.equal(GOLDEN_HONEYCOMB_SKIN.bees.defaultSaturation, 1);
  assert.equal(GOLDEN_HONEYCOMB_SKIN.bees.defaultHueShift, 0);

  // Concave optics: honey center glow is richer/brighter than recessed outer perimeter walls
  assert.ok(
    luma(GOLDEN_HONEYCOMB_SKIN.activeCells.honeyCore) >
      luma(GOLDEN_HONEYCOMB_SKIN.activeCells.honeyEdge),
  );
  assert.ok(
    luma(GOLDEN_HONEYCOMB_SKIN.activeCells.honeyFullCore) >
      luma(GOLDEN_HONEYCOMB_SKIN.activeCells.honeyFullEdge),
  );
  assert.ok(
    luma(CYBER_AMBER_SKIN.activeCells.honeyCore) > luma(CYBER_AMBER_SKIN.activeCells.honeyEdge),
  );

  // All built-in skins must drip pure golden honey (no cyan/green hues in honeyDripStops)
  for (const skin of BUILTIN_HIVE_SKINS) {
    for (const hex of skin.activeCells.honeyDripStops) {
      const [r, g, b] = parseHexRgb(hex);
      assert.ok(r > g && g > b, `Expected pure honey drip stop in ${skin.id}, got ${hex}`);
    }
  }

  // Cyber Amber keeps all active chamber bodies in unified warm amber beeswax
  // and keeps bee hoverGlow + sparkColors warm (no cyan/greenish glow on golden honey)
  for (const tone of ["queen", "busy", "warn", "done", "bad", "idle", "sel"] as const) {
    for (const hex of CYBER_AMBER_SKIN.activeCells[tone]) {
      const [r, g, b] = parseHexRgb(hex);
      assert.ok(r > g && g > b, `Expected warm amber-wax Cyber Amber ${tone} stop, got ${hex}`);
    }
  }
  for (const hex of CYBER_AMBER_SKIN.bees.sparkColors) {
    const [r, g, b] = parseHexRgb(hex);
    assert.ok(r >= g && g > b, `Expected warm spark color on Cyber Amber, got ${hex}`);
  }
  assert.ok(
    !CYBER_AMBER_SKIN.bees.hoverGlow.includes("34, 211, 238"),
    "Cyber Amber bee hover glow must not be cyan",
  );

  // Thematic properties of Lunar Craters and Cyber Amber
  assert.equal(LUNAR_CRATERS_SKIN.surfacePattern, "lunar-craters");
  assert.equal(LUNAR_CRATERS_SKIN.particles.style, "stardust");
  assert.equal(CYBER_AMBER_SKIN.surfacePattern, "circuit");
  assert.equal(CYBER_AMBER_SKIN.particles.style, "sparks");
});

test("sanitizeHiveVisualSettings clamps bounds, normalizes tints, and filters invalid custom skins", () => {
  const fromNull = sanitizeHiveVisualSettings(null);
  assert.deepEqual(fromNull, DEFAULT_HIVE_VISUAL_SETTINGS);

  const customLunar: HiveSkinV1 = {
    ...LUNAR_CRATERS_SKIN,
    id: "custom-moon",
    name: "Custom Moon",
  };
  const builtinCollision: HiveSkinV1 = {
    ...LUNAR_CRATERS_SKIN,
    id: "golden-honeycomb",
    name: "Hijack Attempt",
  };

  const sanitized = sanitizeHiveVisualSettings({
    skinId: "custom-moon",
    customSkins: [customLunar, customLunar, builtinCollision, { broken: true }],
    backgroundHueShift: -500,
    emptyCellTint: "#3bf",
    emptyCellBrightness: 99,
    activeCellTint: "not-a-color",
    activeCellBrightness: 0.1,
    beeBrightness: Number.NaN,
    beeSaturation: 0.05,
    animationIntensity: 5,
    particleIntensity: -3,
  });

  assert.equal(sanitized.skinId, "custom-moon");
  assert.equal(sanitized.customSkins.length, 1);
  assert.equal(sanitized.customSkins[0]?.id, "custom-moon");
  assert.equal(sanitized.backgroundHueShift, -180);
  assert.equal(sanitized.emptyCellTint, "#33BBFF");
  assert.equal(sanitized.emptyCellBrightness, 1.6);
  assert.equal(sanitized.activeCellTint, null);
  assert.equal(sanitized.activeCellBrightness, 0.6);
  assert.equal(sanitized.beeBrightness, 1);
  assert.equal(sanitized.beeSaturation, 0.4);
  assert.equal(sanitized.animationIntensity, 2);
  assert.equal(sanitized.particleIntensity, 0);

  const unknownSkinFallback = sanitizeHiveVisualSettings({ skinId: "does-not-exist" });
  assert.equal(unknownSkinFallback.skinId, "golden-honeycomb");

  const all = getAllHiveSkins(sanitized);
  assert.deepEqual(
    all.map((s) => s.id),
    ["golden-honeycomb", "lunar-craters", "cyber-amber", "custom-moon"],
  );
});

test("loadHiveVisualSettings and saveHiveVisualSettings are Node-safe and persist when storage exists", () => {
  // In Node without localStorage, load returns defaults and save does not throw.
  assert.doesNotThrow(() => saveHiveVisualSettings(DEFAULT_HIVE_VISUAL_SETTINGS));
  const nodeLoaded = loadHiveVisualSettings();
  assert.deepEqual(nodeLoaded, DEFAULT_HIVE_VISUAL_SETTINGS);

  // Mock localStorage on globalThis to verify round-trip persistence.
  const store = new Map<string, string>();
  const mockStorage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  } satisfies Storage;

  const prev = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    writable: true,
    value: mockStorage,
  });
  try {
    const custom: HiveVisualSettings = {
      ...DEFAULT_HIVE_VISUAL_SETTINGS,
      skinId: "lunar-craters",
      emptyCellTint: "#38bdf8",
      animationIntensity: 1.5,
      particleIntensity: 0.5,
    };
    saveHiveVisualSettings(custom);
    assert.ok(store.has(HIVE_VISUAL_SETTINGS_STORAGE_KEY));

    const reloaded = loadHiveVisualSettings();
    assert.equal(reloaded.skinId, "lunar-craters");
    assert.equal(reloaded.emptyCellTint, "#38BDF8");
    assert.equal(reloaded.animationIntensity, 1.5);
    assert.equal(reloaded.particleIntensity, 0.5);

    // Corrupt JSON in storage gracefully falls back to defaults.
    store.set(HIVE_VISUAL_SETTINGS_STORAGE_KEY, "{not-valid-json");
    assert.deepEqual(loadHiveVisualSettings(), DEFAULT_HIVE_VISUAL_SETTINGS);
  } finally {
    if (prev) {
      Object.defineProperty(globalThis, "localStorage", prev);
    } else {
      Reflect.deleteProperty(globalThis, "localStorage");
    }
  }
});

test("resolveEffectiveHiveSkin blends empty/active tint and brightness without mutating built-ins", () => {
  const unchanged = resolveEffectiveHiveSkin(DEFAULT_HIVE_VISUAL_SETTINGS);
  assert.deepEqual(unchanged, GOLDEN_HONEYCOMB_SKIN);
  assert.notEqual(unchanged, GOLDEN_HONEYCOMB_SKIN);

  // Empty cell tinting toward cool blue (#3B82F6) shifts empty cells while preserving active cells.
  const tintedEmpty = resolveEffectiveHiveSkin({
    ...DEFAULT_HIVE_VISUAL_SETTINGS,
    emptyCellTint: "#3B82F6",
  });
  assert.deepEqual(tintedEmpty.activeCells, GOLDEN_HONEYCOMB_SKIN.activeCells);
  assert.notEqual(tintedEmpty.emptyCells.fillInner, GOLDEN_HONEYCOMB_SKIN.emptyCells.fillInner);
  const [ir, , ib] = parseHexRgb(tintedEmpty.emptyCells.fillInner);
  const [sr, , sb] = parseHexRgb(tintedEmpty.emptyCells.stroke);
  assert.ok(ib > ir, `Expected blue-dominant empty fillInner, got ${tintedEmpty.emptyCells.fillInner}`);
  assert.ok(sb > sr, `Expected blue-dominant empty stroke, got ${tintedEmpty.emptyCells.stroke}`);
  assert.ok(
    luma(tintedEmpty.emptyCells.fillInner) < luma(tintedEmpty.emptyCells.fillOuter),
    "Inner cavity should remain darker than outer wall",
  );

  // Active cell tinting toward emerald (#10B981) shifts active cells while leaving empty cells intact.
  const tintedActive = resolveEffectiveHiveSkin({
    ...DEFAULT_HIVE_VISUAL_SETTINGS,
    activeCellTint: "#10B981",
  });
  assert.deepEqual(tintedActive.emptyCells, GOLDEN_HONEYCOMB_SKIN.emptyCells);
  const [qr, qg, qb] = parseHexRgb(tintedActive.activeCells.queen[1]);
  assert.ok(qg > qr && qg > qb, `Expected green-tinted queen cell, got ${tintedActive.activeCells.queen[1]}`);

  // Brightness scaling is strictly monotonic (dark < baseline < bright).
  const darkEmpty = resolveEffectiveHiveSkin({
    ...DEFAULT_HIVE_VISUAL_SETTINGS,
    emptyCellBrightness: 0.5,
  });
  const brightEmpty = resolveEffectiveHiveSkin({
    ...DEFAULT_HIVE_VISUAL_SETTINGS,
    emptyCellBrightness: 1.6,
  });
  assert.ok(luma(darkEmpty.emptyCells.stroke) < luma(GOLDEN_HONEYCOMB_SKIN.emptyCells.stroke));
  assert.ok(luma(GOLDEN_HONEYCOMB_SKIN.emptyCells.stroke) < luma(brightEmpty.emptyCells.stroke));

  const darkActive = resolveEffectiveHiveSkin({
    ...DEFAULT_HIVE_VISUAL_SETTINGS,
    activeCellBrightness: 0.6,
  });
  const brightActive = resolveEffectiveHiveSkin({
    ...DEFAULT_HIVE_VISUAL_SETTINGS,
    activeCellBrightness: 1.5,
  });
  assert.ok(
    luma(darkActive.activeCells.honeyEdge) < luma(GOLDEN_HONEYCOMB_SKIN.activeCells.honeyEdge),
  );
  assert.ok(
    luma(GOLDEN_HONEYCOMB_SKIN.activeCells.honeyEdge) < luma(brightActive.activeCells.honeyEdge),
  );

  // Original built-in object remains untouched.
  assert.equal(GOLDEN_HONEYCOMB_SKIN.emptyCells.stroke, "#B88234");
});

test("hiveVisualCssVars handles animation and particle extremes (0, 1, 2) and bee filter composition", () => {
  const stillOff = hiveVisualCssVars(
    {
      ...DEFAULT_HIVE_VISUAL_SETTINGS,
      animationIntensity: 0,
      particleIntensity: 0,
    },
    GOLDEN_HONEYCOMB_SKIN,
  );
  assert.equal(stillOff["--hive-anim-speed"], "0");
  assert.equal(stillOff["--hive-anim-amp"], "0");
  assert.equal(stillOff["--hive-anim-play-state"], "paused");
  assert.equal(stillOff["--hive-spark-boost"], "0");
  assert.equal(stillOff["--hive-particle-opacity"], "0");

  const standard = hiveVisualCssVars(DEFAULT_HIVE_VISUAL_SETTINGS, GOLDEN_HONEYCOMB_SKIN);
  assert.equal(standard["--hive-anim-speed"], "1");
  assert.equal(standard["--hive-anim-amp"], "1");
  assert.equal(standard["--hive-anim-play-state"], "running");
  assert.equal(standard["--hive-spark-boost"], "1");
  assert.equal(standard["--hive-particle-opacity"], "1");
  assert.equal(standard["--hive-bee-brightness"], "1");
  assert.equal(standard["--hive-bee-saturation"], "1");
  assert.equal(standard["--hive-bee-hue-rotate"], "0deg");
  assert.equal(standard["--hive-bee-filter"], "brightness(1) saturate(1) hue-rotate(0deg)");
  assert.equal(standard["--hive-cavern-border"], GOLDEN_HONEYCOMB_SKIN.cavern.borderColor);
  assert.ok(standard["--hive-cavern-bg"]?.includes("radial-gradient("));
  assert.ok(standard["--hive-cavern-bg"]?.includes("linear-gradient("));
  assert.equal(standard["--hive-spark-color-1"], GOLDEN_HONEYCOMB_SKIN.bees.sparkColors[0]);
  assert.equal(standard["--hive-particle-glow"], GOLDEN_HONEYCOMB_SKIN.particles.glowColor);

  const hyperSettings: HiveVisualSettings = {
    ...DEFAULT_HIVE_VISUAL_SETTINGS,
    skinId: "lunar-craters",
    backgroundHueShift: 150,
    beeBrightness: 1.25,
    beeSaturation: 1.2,
    animationIntensity: 2,
    particleIntensity: 2,
  };
  const hyperSkin = resolveEffectiveHiveSkin(hyperSettings);
  assert.notDeepEqual(hyperSkin.cavern, LUNAR_CRATERS_SKIN.cavern);
  assert.notDeepEqual(hyperSkin.emptyCells, LUNAR_CRATERS_SKIN.emptyCells);
  assert.deepEqual(hyperSkin.activeCells, LUNAR_CRATERS_SKIN.activeCells);

  const hyper = hiveVisualCssVars(hyperSettings, hyperSkin);
  assert.equal(hyper["--hive-anim-speed"], "2");
  assert.ok(Number(hyper["--hive-anim-amp"]) > 1);
  assert.equal(hyper["--hive-anim-play-state"], "running");
  assert.equal(hyper["--hive-spark-boost"], "2");
  assert.ok(Number(hyper["--hive-particle-opacity"]) > 1);
  // Lunar defaultBrightness (1.04) * 1.25 = 1.3; bees keep skin's defaultHueShift (0deg)
  assert.equal(hyper["--hive-bee-brightness"], "1.3");
  assert.equal(hyper["--hive-bee-hue-rotate"], "0deg");
  assert.notEqual(hyper["--hive-cavern-border"], LUNAR_CRATERS_SKIN.cavern.borderColor);
  assert.equal(hyper["--hive-bee-hover-glow"], LUNAR_CRATERS_SKIN.bees.hoverGlow);
  assert.equal(hyper["--hive-bee-sel-glow-inner"], LUNAR_CRATERS_SKIN.bees.selectedGlowInner);
  assert.equal(hyper["--hive-bee-sel-glow-outer"], LUNAR_CRATERS_SKIN.bees.selectedGlowOuter);
});

test("validateHiveSkinJson accepts valid JSON/objects and rejects unsafe or malformed payloads", () => {
  // Validate the copy-pasteable JSON example inside docs/HIVE_SKINS.md itself!
  const here = dirname(fileURLToPath(import.meta.url));
  const docText = readFileSync(join(here, "..", "docs", "HIVE_SKINS.md"), "utf8");
  const jsonMatch = /```json\s*([\s\S]*?)```/.exec(docText);
  assert.ok(jsonMatch?.[1], "Expected JSON example block in docs/HIVE_SKINS.md");
  const docRes = validateHiveSkinJson(jsonMatch[1]);
  assert.equal(docRes.ok, true, docRes.ok ? "" : docRes.error);
  if (docRes.ok) {
    assert.equal(docRes.skin.id, "lunar-eclipse-silver");
    assert.equal(docRes.skin.surfacePattern, "lunar-craters");
  }

  // Invalid JSON string
  const badJson = validateHiveSkinJson("{bad json");
  assert.equal(badJson.ok, false);

  // Wrong schemaVersion
  const wrongSchema = validateHiveSkinJson({
    ...LUNAR_CRATERS_SKIN,
    schemaVersion: "swarm-board.hive-skin/v99",
  });
  assert.equal(wrongSchema.ok, false);

  // Invalid slug id
  for (const badId of ["", "UpperCase", "-leading-dash", "has spaces", "a".repeat(41)]) {
    const res = validateHiveSkinJson({ ...LUNAR_CRATERS_SKIN, id: badId });
    assert.equal(res.ok, false, `Expected id "${badId}" to be rejected`);
  }

  // CSS / script injection attempts in color fields
  const dangerousColors = [
    "red; background: url(javascript:alert(1))",
    "url(https://evil.example/x.svg)",
    "var(--injected)",
    "expression(alert(1))",
    "<script>alert(1)</script>",
    "rgba(300, 0, 0, 1)",
    "rgba(0, 0, 0, 1.5)",
    "not-a-color",
  ];
  for (const badColor of dangerousColors) {
    const res = validateHiveSkinJson({
      ...GOLDEN_HONEYCOMB_SKIN,
      emptyCells: { ...GOLDEN_HONEYCOMB_SKIN.emptyCells, stroke: badColor },
    });
    assert.equal(res.ok, false, `Expected unsafe color "${badColor}" to be rejected`);
  }

  // HTML/script injection in metadata text
  const xssName = validateHiveSkinJson({
    ...GOLDEN_HONEYCOMB_SKIN,
    name: "<img src=x onerror=alert(1)>",
  });
  assert.equal(xssName.ok, false);

  // Invalid surfacePattern & particles.style
  const badPattern = validateHiveSkinJson({
    ...GOLDEN_HONEYCOMB_SKIN,
    surfacePattern: "lava",
  });
  assert.equal(badPattern.ok, false);

  const badParticle = validateHiveSkinJson({
    ...GOLDEN_HONEYCOMB_SKIN,
    particles: { ...GOLDEN_HONEYCOMB_SKIN.particles, style: "confetti" },
  });
  assert.equal(badParticle.ok, false);

  // Out-of-bounds bee numeric defaults
  const badBeeNum = validateHiveSkinJson({
    ...GOLDEN_HONEYCOMB_SKIN,
    bees: { ...GOLDEN_HONEYCOMB_SKIN.bees, defaultHueShift: 999 },
  });
  assert.equal(badBeeNum.ok, false);

  // Wrong tuple length
  const shortTuple = validateHiveSkinJson({
    ...GOLDEN_HONEYCOMB_SKIN,
    activeCells: {
      ...GOLDEN_HONEYCOMB_SKIN.activeCells,
      queen: ["#3D2910"],
    },
  });
  assert.equal(shortTuple.ok, false);
});

test("exportHiveSkinJson -> validateHiveSkinJson round-trips baked settings cleanly", () => {
  const customized: HiveVisualSettings = {
    ...DEFAULT_HIVE_VISUAL_SETTINGS,
    skinId: "lunar-craters",
    backgroundHueShift: 65,
    emptyCellTint: "#6366F1",
    emptyCellBrightness: 1.25,
    activeCellTint: "#F59E0B",
    activeCellBrightness: 1.15,
    beeBrightness: 1.2,
    beeSaturation: 1.1,
    animationIntensity: 1.5,
    particleIntensity: 1.8,
  };

  const expectedEffective = resolveEffectiveHiveSkin(customized);
  const exportedJson = exportHiveSkinJson(customized, {
    id: "My Lunar Gold!!",
    name: "Lunar Gold Remix",
    author: "Alice",
    description: "Warm moon-gold remix over cratered indigo hexes.",
  });

  const validated = validateHiveSkinJson(exportedJson);
  assert.equal(validated.ok, true, validated.ok ? "" : validated.error);
  if (!validated.ok) return;

  assert.equal(validated.skin.schemaVersion, HIVE_SKIN_SCHEMA_VERSION);
  assert.equal(validated.skin.id, "my-lunar-gold");
  assert.equal(validated.skin.name, "Lunar Gold Remix");
  assert.equal(validated.skin.author, "Alice");
  assert.equal(validated.skin.surfacePattern, "lunar-craters");
  assert.deepEqual(validated.skin.cavern, expectedEffective.cavern);
  assert.deepEqual(validated.skin.emptyCells, expectedEffective.emptyCells);
  assert.deepEqual(validated.skin.activeCells, expectedEffective.activeCells);
  // Baked bee defaults: 1.04 * 1.2 = 1.248, 0.92 * 1.1 = 1.012, skin defaultHueShift = 0
  assert.equal(validated.skin.bees.defaultBrightness, 1.248);
  assert.equal(validated.skin.bees.defaultSaturation, 1.012);
  assert.equal(validated.skin.bees.defaultHueShift, 0);

  // Re-importing the exported skin into clean settings reproduces identical effective cells & CSS vars.
  const reimportedSettings = sanitizeHiveVisualSettings({
    skinId: validated.skin.id,
    customSkins: [validated.skin],
  });
  assert.equal(reimportedSettings.skinId, "my-lunar-gold");
  const reimportedEffective = resolveEffectiveHiveSkin(reimportedSettings);
  assert.deepEqual(reimportedEffective.emptyCells, expectedEffective.emptyCells);
  assert.deepEqual(reimportedEffective.activeCells, expectedEffective.activeCells);

  const origCss = hiveVisualCssVars(customized, expectedEffective);
  const reimportedCss = hiveVisualCssVars(reimportedSettings, reimportedEffective);
  assert.equal(reimportedCss["--hive-bee-brightness"], origCss["--hive-bee-brightness"]);
  assert.equal(reimportedCss["--hive-bee-saturation"], origCss["--hive-bee-saturation"]);
  assert.equal(reimportedCss["--hive-bee-hue-rotate"], origCss["--hive-bee-hue-rotate"]);

  // Regression: exportHiveSkinJson strips ALL unsafe characters (<, >, `) across metadata fields.
  const sanitizedExport = exportHiveSkinJson(DEFAULT_HIVE_VISUAL_SETTINGS, {
    name: "<script>Test</script>",
    author: "A`B`C",
    description: "Safe <tag> `code` > text",
  });
  const sanitizedRes = validateHiveSkinJson(sanitizedExport);
  assert.equal(sanitizedRes.ok, true, sanitizedRes.ok ? "" : sanitizedRes.error);
  if (sanitizedRes.ok) {
    assert.equal(sanitizedRes.skin.name, "scriptTest/script");
    assert.equal(sanitizedRes.skin.author, "ABC");
    assert.equal(sanitizedRes.skin.description, "Safe tag code  text");
  }
});


test("HiveSettingsPanel resets baked tint/hue/bee-filter overrides on custom skin import while keeping motion intensities", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const panelSrc = readFileSync(join(here, "..", "hive-settings-panel.tsx"), "utf8");

  // Importing a baked skin JSON must reset color/filter sliders so adjustments are never double-applied.
  const importBlock = /const applyImportedJson =[\s\S]*?onChange\(\{[\s\S]*?\}\);/.exec(panelSrc)?.[0] ?? "";
  assert.ok(importBlock.length > 0, "Expected applyImportedJson in hive-settings-panel.tsx");
  for (const field of [
    "backgroundHueShift",
    "emptyCellTint",
    "emptyCellBrightness",
    "activeCellTint",
    "activeCellBrightness",
    "beeBrightness",
    "beeSaturation",
  ]) {
    assert.match(
      importBlock,
      new RegExp(`${field}:\\s*DEFAULT_HIVE_VISUAL_SETTINGS\\.${field}`),
      `applyImportedJson must reset ${field} to DEFAULT_HIVE_VISUAL_SETTINGS`,
    );
  }
  assert.doesNotMatch(
    importBlock,
    /animationIntensity:\s*DEFAULT_HIVE_VISUAL_SETTINGS/,
    "applyImportedJson must preserve user animationIntensity",
  );
  assert.doesNotMatch(
    importBlock,
    /particleIntensity:\s*DEFAULT_HIVE_VISUAL_SETTINGS/,
    "applyImportedJson must preserve user particleIntensity",
  );

  // Blob download revokes object URL asynchronously so Chromium never aborts the download.
  assert.match(panelSrc, /setTimeout\(\(\)\s*=>\s*URL\.revokeObjectURL\(url\)/);

  // TintPickerRow should associate only a single <label htmlFor={id}> with the color input.
  const tintRowBlock = /function TintPickerRow\([\s\S]*?interface SkinCardProps/.exec(panelSrc)?.[0] ?? "";
  assert.equal((tintRowBlock.match(/htmlFor=\{id\}/g) ?? []).length, 1);
});
