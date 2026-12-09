import type * as React from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  BUILTIN_HIVE_SKINS,
  DEFAULT_HIVE_VISUAL_SETTINGS,
  HIVE_SKIN_SCHEMA_VERSION,
  exportHiveSkinJson,
  getAllHiveSkins,
  validateHiveSkinJson,
  type HiveSkinV1,
  type HiveVisualSettings,
} from "./hive-skins.js";

export interface HiveSettingsPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: HiveVisualSettings;
  onChange: (next: HiveVisualSettings) => void;
  onReset: () => void;
}

const BUILTIN_SKIN_IDS: ReadonlySet<string> = new Set(BUILTIN_HIVE_SKINS.map((s) => s.id));
const MAX_CUSTOM_SKINS = 32;

const BEE_ACTIVITY_PRESETS: ReadonlyArray<{ label: string; value: number }> = [
  { label: "Off", value: 0 },
  { label: "1x", value: 1 },
  { label: "Turbo", value: 1.8 },
];

const PARTICLE_PRESETS: ReadonlyArray<{ label: string; value: number }> = [
  { label: "Off", value: 0 },
  { label: "1x", value: 1 },
  { label: "Burst", value: 1.8 },
];

function toHexByte(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, "0");
}

function toHex6(color: string | null | undefined, fallback: string): string {
  if (!color) return fallback;
  const s = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{8}$/.test(s)) return s.slice(0, 7).toLowerCase();
  if (/^#[0-9a-fA-F]{3,4}$/.test(s)) {
    const r = s[1]!;
    const g = s[2]!;
    const b = s[3]!;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  const rgbMatch = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/i.exec(s);
  if (rgbMatch) {
    return `#${toHexByte(Number(rgbMatch[1]))}${toHexByte(Number(rgbMatch[2]))}${toHexByte(Number(rgbMatch[3]))}`;
  }
  return fallback;
}

function resolveNonCollidingCustomId(id: string): { id: string; renamed: boolean } {
  if (!BUILTIN_SKIN_IDS.has(id)) return { id, renamed: false };
  const stem = id.slice(0, 33).replace(/-+$/, "") || "hive";
  return { id: `${stem}-custom`, renamed: true };
}

function slugifyFilename(raw: string, fallback: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return cleaned || fallback;
}

function hasVisualOverrides(settings: HiveVisualSettings): boolean {
  return (
    settings.skinId !== DEFAULT_HIVE_VISUAL_SETTINGS.skinId ||
    settings.backgroundHueShift !== DEFAULT_HIVE_VISUAL_SETTINGS.backgroundHueShift ||
    settings.emptyCellTint !== null ||
    settings.emptyCellBrightness !== DEFAULT_HIVE_VISUAL_SETTINGS.emptyCellBrightness ||
    settings.activeCellTint !== null ||
    settings.activeCellBrightness !== DEFAULT_HIVE_VISUAL_SETTINGS.activeCellBrightness ||
    settings.beeBrightness !== DEFAULT_HIVE_VISUAL_SETTINGS.beeBrightness ||
    settings.beeSaturation !== DEFAULT_HIVE_VISUAL_SETTINGS.beeSaturation ||
    settings.animationIntensity !== DEFAULT_HIVE_VISUAL_SETTINGS.animationIntensity ||
    settings.particleIntensity !== DEFAULT_HIVE_VISUAL_SETTINGS.particleIntensity
  );
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy copy fallback.
  }
  try {
    if (typeof document === "undefined") return false;
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "true");
    area.style.position = "fixed";
    area.style.opacity = "0";
    area.style.pointerEvents = "none";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function SlidersGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
      <circle cx="5.5" cy="4" r="1.5" fill="currentColor" />
      <circle cx="10.5" cy="8" r="1.5" fill="currentColor" />
      <circle cx="6.5" cy="12" r="1.5" fill="currentColor" />
    </svg>
  );
}

function ResetGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M3 6.5A5 5 0 1 1 4.2 11.2" />
      <path d="M3 3v3.5h3.5" />
    </svg>
  );
}

function CloseGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  );
}

function CopyGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
    </svg>
  );
}

function CheckGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M3.2 8.4 6.5 11.6 12.8 4.8" />
    </svg>
  );
}

function DownloadGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M8 2.5v7.5M5.2 7.5 8 10.3l2.8-2.8M2.8 12.8h10.4" />
    </svg>
  );
}

function UploadGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M8 10.5V3M5.2 5.5 8 2.7l2.8 2.8M2.8 12.8h10.4" />
    </svg>
  );
}

interface SliderControlProps {
  id: string;
  label: string;
  value: number;
  defaultValue: number;
  min: number;
  max: number;
  step: number;
  valueLabel: string;
  onChange: (next: number) => void;
  presets?: ReadonlyArray<{ label: string; value: number }>;
}

function SliderControl({
  id,
  label,
  value,
  defaultValue,
  min,
  max,
  step,
  valueLabel,
  onChange,
  presets,
}: SliderControlProps) {
  const handleReset = () => {
    onChange(defaultValue);
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={id}
          onDoubleClick={handleReset}
          title="Double-click to reset to default"
          className="select-none text-[11px] text-muted-foreground"
        >
          {label}
        </label>
        <div className="flex items-center gap-1">
          {presets &&
            presets.map((preset) => {
              const active = Math.abs(value - preset.value) < 0.001;
              return (
                <button
                  key={preset.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange(preset.value)}
                  className={`rounded border px-1.5 py-[1px] text-[10px] leading-4 transition-colors ${
                    active
                      ? "border-amber-400/70 bg-amber-500/20 font-medium text-amber-200"
                      : "border-amber-500/20 bg-background/60 text-muted-foreground hover:border-amber-500/40 hover:text-foreground"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          <span
            onDoubleClick={handleReset}
            title="Double-click to reset to default"
            className="min-w-[3.1rem] cursor-pointer select-none text-right font-mono text-[11px] tabular-nums text-amber-200/90"
          >
            {valueLabel}
          </span>
        </div>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        title="Double-click to reset to default"
        onDoubleClick={handleReset}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-amber-950/80 accent-amber-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-400/70"
      />
    </div>
  );
}

interface TintPickerRowProps {
  id: string;
  label: string;
  tint: string | null;
  fallbackColor: string;
  onChangeTint: (next: string | null) => void;
}

function TintPickerRow({
  id,
  label,
  tint,
  fallbackColor,
  onChangeTint,
}: TintPickerRowProps) {
  const pickerHex = toHex6(tint ?? fallbackColor, "#d97706");
  const isAuto = tint === null;

  return (
    <div className="flex items-center justify-between gap-2">
      <label htmlFor={id} className="text-[11px] text-muted-foreground">
        {label}
      </label>
      <div className="flex items-center gap-1.5">
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-amber-500/25 bg-background/70 px-1.5 py-0.5 transition-colors hover:border-amber-400/50">
          <input
            id={id}
            type="color"
            aria-label={label}
            value={pickerHex}
            onChange={(e) => onChangeTint(e.target.value.toUpperCase())}
            className="h-4 w-5 cursor-pointer rounded-xs border-0 bg-transparent p-0"
          />
          <span className="font-mono text-[10px] uppercase text-foreground/90">
            {isAuto ? "Skin" : pickerHex}
          </span>
        </label>
        <button
          type="button"
          aria-pressed={isAuto}
          onClick={() => onChangeTint(null)}
          className={`rounded border px-1.5 py-0.5 text-[10px] leading-4 transition-colors ${
            isAuto
              ? "border-amber-400/70 bg-amber-500/20 font-medium text-amber-200"
              : "border-amber-500/20 bg-background/60 text-muted-foreground hover:border-amber-500/40 hover:text-foreground"
          }`}
        >
          Auto
        </button>
      </div>
    </div>
  );
}

interface SkinCardProps {
  skin: HiveSkinV1;
  selected: boolean;
  isCustom: boolean;
  onSelect: () => void;
  onDelete?: () => void;
}

function SkinCard({ skin, selected, isCustom, onSelect, onDelete }: SkinCardProps) {
  return (
    <div
      className={`group relative rounded-lg border transition-all ${
        selected
          ? "border-amber-400/80 bg-amber-500/12 ring-1 ring-amber-400/45 shadow-xs"
          : "border-amber-500/20 bg-background/55 hover:border-amber-500/45 hover:bg-amber-500/6"
      }`}
    >
      <button
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        title={skin.description ?? skin.name}
        className={`flex w-full cursor-pointer flex-col gap-1.5 rounded-lg p-2 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-400/80 ${
          isCustom ? "pr-7" : ""
        }`}
      >
        {/* Mini 4-stop color swatch strip: cavern bg, empty cell, active cell, particle */}
        <div
          className="grid h-4 w-full grid-cols-4 overflow-hidden rounded-sm border border-black/40"
          aria-hidden="true"
        >
          <span
            title="Cavern background"
            style={{
              background: `linear-gradient(135deg, ${skin.cavern.bgLinearStops[0]}, ${skin.cavern.bgLinearStops[2]})`,
            }}
          />
          <span
            title="Unoccupied cell"
            style={{
              background: `radial-gradient(circle at 40% 40%, ${skin.emptyCells.fillOuter}, ${skin.emptyCells.fillInner})`,
              boxShadow: `inset 0 0 0 1px ${skin.emptyCells.stroke}`,
            }}
          />
          <span
            title="Active chamber"
            style={{
              background: `linear-gradient(135deg, ${skin.activeCells.honeyEdge}, ${skin.activeCells.honeyMid})`,
            }}
          />
          <span
            title="Particles"
            className="flex items-center justify-center"
            style={{
              background: skin.cavern.bgLinearStops[1],
            }}
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{
                background: skin.particles.colors[1],
                boxShadow: `0 0 5px ${skin.particles.glowColor}`,
              }}
            />
          </span>
        </div>

        <div className="flex items-center justify-between gap-1.5">
          <span className="truncate text-[11px] font-medium text-foreground">
            {skin.name}
          </span>
          <span className="shrink-0 rounded border border-amber-500/25 bg-amber-500/10 px-1.5 py-[1px] font-mono text-[9.5px] leading-4 text-amber-200/90">
            {skin.surfacePattern}
          </span>
        </div>
      </button>

      {isCustom && onDelete && (
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Delete custom skin ${skin.name}`}
          title={`Delete custom skin "${skin.name}"`}
          className="absolute right-1.5 top-1.5 inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded border border-transparent text-muted-foreground transition-colors hover:border-red-500/40 hover:bg-red-500/15 hover:text-red-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-red-400"
        >
          <span aria-hidden="true" className="text-xs leading-none">
            ×
          </span>
        </button>
      )}
    </div>
  );
}

export function HiveSettingsPanel({
  open,
  onOpenChange,
  settings,
  onChange,
  onReset,
}: HiveSettingsPanelProps): React.ReactElement | null {
  const uid = useId();
  const [activeTab, setActiveTab] = useState<string>("skins");
  const [exportName, setExportName] = useState<string>("");
  const [exportAuthor, setExportAuthor] = useState<string>("");
  const [copiedNotice, setCopiedNotice] = useState<boolean>(false);
  const [importText, setImportText] = useState<string>("");
  const [importFeedback, setImportFeedback] = useState<
    { kind: "ok" | "error"; message: string } | null
  >(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const allSkins = useMemo(() => getAllHiveSkins(settings), [settings]);
  const activeSkin = useMemo(
    () => allSkins.find((s) => s.id === settings.skinId) ?? allSkins[0]!,
    [allSkins, settings.skinId],
  );
  const isCustomized = useMemo(() => hasVisualOverrides(settings), [settings]);

  if (!open) return null;

  const updateSettings = (patch: Partial<HiveVisualSettings>) => {
    onChange({ ...settings, ...patch });
  };

  const handleDeleteCustomSkin = (skinId: string) => {
    if (BUILTIN_SKIN_IDS.has(skinId)) return;
    const nextCustomSkins = settings.customSkins.filter((s) => s.id !== skinId);
    const nextSkinId =
      settings.skinId === skinId ? BUILTIN_HIVE_SKINS[0]!.id : settings.skinId;
    onChange({
      ...settings,
      skinId: nextSkinId,
      customSkins: nextCustomSkins,
    });
  };

  const buildExportPayload = (): { json: string; filenameSlug: string } => {
    const trimmedName = exportName.trim();
    const trimmedAuthor = exportAuthor.trim();
    const rawSlug = trimmedName
      ? slugifyFilename(trimmedName, `${activeSkin.id}-custom`)
      : `${activeSkin.id}-custom`;
    const safeId = resolveNonCollidingCustomId(rawSlug).id;

    const json = exportHiveSkinJson(settings, {
      id: safeId,
      name: trimmedName || undefined,
      author: trimmedAuthor || undefined,
    });
    return { json, filenameSlug: safeId };
  };

  const handleCopyJson = async () => {
    const { json } = buildExportPayload();
    const ok = await copyTextToClipboard(json);
    if (!ok) {
      setImportFeedback({
        kind: "error",
        message: "Clipboard unavailable in this environment. Use Download .json instead.",
      });
      return;
    }
    setCopiedNotice(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopiedNotice(false);
    }, 1800);
  };

  const handleDownloadJson = () => {
    const { json, filenameSlug } = buildExportPayload();
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${filenameSlug}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const applyImportedJson = (rawJson: string) => {
    const trimmed = rawJson.trim();
    if (!trimmed) {
      setImportFeedback({
        kind: "error",
        message: `Paste a ${HIVE_SKIN_SCHEMA_VERSION} JSON skin or upload a .json file first.`,
      });
      return;
    }

    const res = validateHiveSkinJson(trimmed);
    if (!res.ok) {
      setImportFeedback({ kind: "error", message: res.error });
      return;
    }

    const { id: resolvedId, renamed } = resolveNonCollidingCustomId(res.skin.id);
    const finalSkin: HiveSkinV1 =
      renamed ? { ...res.skin, id: resolvedId } : res.skin;

    const existingIdx = settings.customSkins.findIndex((s) => s.id === finalSkin.id);
    let nextCustomSkins: HiveSkinV1[];
    if (existingIdx >= 0) {
      nextCustomSkins = settings.customSkins.map((s, idx) =>
        idx === existingIdx ? finalSkin : s,
      );
    } else if (settings.customSkins.length >= MAX_CUSTOM_SKINS) {
      nextCustomSkins = [...settings.customSkins.slice(1), finalSkin];
    } else {
      nextCustomSkins = [...settings.customSkins, finalSkin];
    }

    onChange({
      ...settings,
      customSkins: nextCustomSkins,
      skinId: finalSkin.id,
      backgroundHueShift: DEFAULT_HIVE_VISUAL_SETTINGS.backgroundHueShift,
      emptyCellTint: DEFAULT_HIVE_VISUAL_SETTINGS.emptyCellTint,
      emptyCellBrightness: DEFAULT_HIVE_VISUAL_SETTINGS.emptyCellBrightness,
      activeCellTint: DEFAULT_HIVE_VISUAL_SETTINGS.activeCellTint,
      activeCellBrightness: DEFAULT_HIVE_VISUAL_SETTINGS.activeCellBrightness,
      beeBrightness: DEFAULT_HIVE_VISUAL_SETTINGS.beeBrightness,
      beeSaturation: DEFAULT_HIVE_VISUAL_SETTINGS.beeSaturation,
    });

    setImportFeedback({
      kind: "ok",
      message: renamed
        ? `Imported & applied "${finalSkin.name}" as "${finalSkin.id}" (avoided built-in ID collision).`
        : `Imported & applied "${finalSkin.name}" (${finalSkin.id}).`,
    });
  };

  const handleFileUpload: React.ChangeEventHandler<HTMLInputElement> = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === "string" ? reader.result : "";
      setImportText(content);
      applyImportedJson(content);
    };
    reader.onerror = () => {
      setImportFeedback({
        kind: "error",
        message: `Failed to read "${file.name}".`,
      });
    };
    reader.readAsText(file);
  };

  return (
    <div
      role="region"
      aria-label="Hive Appearance settings"
      className="rounded-lg border border-amber-500/30 bg-card/95 p-2.5 text-xs shadow-sm backdrop-blur-xs"
      style={{
        backgroundImage:
          "radial-gradient(ellipse 80% 100% at 12% 0%, rgba(245, 158, 11, 0.09), transparent 60%)",
      }}
    >
      {/* Header Row */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/20 pb-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
            <SlidersGlyph className="h-3.5 w-3.5 text-amber-400" />
            <span>Hive Appearance</span>
          </span>
          <Badge
            variant="outline"
            className="h-5 max-w-[11rem] truncate border-amber-500/35 bg-amber-500/12 px-2 py-0 text-[10px] font-medium text-amber-200"
          >
            {activeSkin.name}
          </Badge>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onReset}
            aria-label="Reset hive appearance to defaults"
            className={`h-6 gap-1 rounded px-2 text-[11px] ${
              isCustomized
                ? "border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 hover:text-amber-100"
                : "border-amber-500/20 text-muted-foreground hover:border-amber-500/35 hover:text-foreground"
            }`}
          >
            <ResetGlyph className="h-3 w-3" />
            <span>Reset</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onOpenChange(false)}
            aria-label="Close hive appearance panel"
            className="h-6 gap-1 rounded border border-transparent px-2 text-[11px] text-muted-foreground hover:border-amber-500/25 hover:bg-amber-500/10 hover:text-foreground"
          >
            <CloseGlyph className="h-3 w-3" />
            <span>Close</span>
          </Button>
        </div>
      </div>

      {/* Compact Tabbed Sections */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="h-7 w-full justify-start gap-1 rounded-md border border-amber-500/20 bg-background/70 p-0.5 sm:w-auto">
          <TabsTrigger
            value="skins"
            className="h-6 rounded-sm px-2.5 py-0 text-[11px] text-muted-foreground data-[state=active]:bg-amber-500/18 data-[state=active]:text-amber-200"
          >
            Skins ({allSkins.length})
          </TabsTrigger>
          <TabsTrigger
            value="adjust"
            className="h-6 rounded-sm px-2.5 py-0 text-[11px] text-muted-foreground data-[state=active]:bg-amber-500/18 data-[state=active]:text-amber-200"
          >
            Adjust
          </TabsTrigger>
          <TabsTrigger
            value="custom"
            className="h-6 rounded-sm px-2.5 py-0 text-[11px] text-muted-foreground data-[state=active]:bg-amber-500/18 data-[state=active]:text-amber-200"
          >
            Custom Skin (v1)
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Skins */}
        <TabsContent value="skins" className="mt-2">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {allSkins.map((skin) => {
              const isCustom = !BUILTIN_SKIN_IDS.has(skin.id);
              return (
                <SkinCard
                  key={skin.id}
                  skin={skin}
                  selected={skin.id === activeSkin.id}
                  isCustom={isCustom}
                  onSelect={() => updateSettings({ skinId: skin.id })}
                  onDelete={isCustom ? () => handleDeleteCustomSkin(skin.id) : undefined}
                />
              );
            })}
          </div>
        </TabsContent>

        {/* Tab 2: Adjust */}
        <TabsContent value="adjust" className="mt-2">
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {/* Background & Unoccupied Cells */}
            <div className="space-y-2 rounded-md border border-amber-500/20 bg-background/45 p-2.5">
              <div className="text-[11px] font-semibold text-amber-200/95">
                Background &amp; Empty Cells
              </div>
              <TintPickerRow
                id={`${uid}-empty-tint`}
                label="Tint"
                tint={settings.emptyCellTint}
                fallbackColor={activeSkin.emptyCells.fillOuter}
                onChangeTint={(emptyCellTint) => updateSettings({ emptyCellTint })}
              />
              <SliderControl
                id={`${uid}-empty-bright`}
                label="Brightness"
                value={settings.emptyCellBrightness}
                defaultValue={DEFAULT_HIVE_VISUAL_SETTINGS.emptyCellBrightness}
                min={0.5}
                max={1.6}
                step={0.05}
                valueLabel={`${Math.round(settings.emptyCellBrightness * 100)}%`}
                onChange={(emptyCellBrightness) =>
                  updateSettings({ emptyCellBrightness })
                }
              />
              <SliderControl
                id={`${uid}-bg-hue`}
                label="Background Hue"
                value={settings.backgroundHueShift}
                defaultValue={DEFAULT_HIVE_VISUAL_SETTINGS.backgroundHueShift}
                min={-180}
                max={180}
                step={5}
                valueLabel={`${settings.backgroundHueShift > 0 ? "+" : ""}${Math.round(settings.backgroundHueShift)}°`}
                onChange={(backgroundHueShift) =>
                  updateSettings({ backgroundHueShift })
                }
              />
            </div>

            {/* Active Cells */}
            <div className="space-y-2 rounded-md border border-amber-500/20 bg-background/45 p-2.5">
              <div className="text-[11px] font-semibold text-amber-200/95">
                Active Cells
              </div>
              <TintPickerRow
                id={`${uid}-active-tint`}
                label="Tint"
                tint={settings.activeCellTint}
                fallbackColor={activeSkin.activeCells.honeyEdge}
                onChangeTint={(activeCellTint) => updateSettings({ activeCellTint })}
              />
              <SliderControl
                id={`${uid}-active-bright`}
                label="Brightness"
                value={settings.activeCellBrightness}
                defaultValue={DEFAULT_HIVE_VISUAL_SETTINGS.activeCellBrightness}
                min={0.6}
                max={1.5}
                step={0.05}
                valueLabel={`${Math.round(settings.activeCellBrightness * 100)}%`}
                onChange={(activeCellBrightness) =>
                  updateSettings({ activeCellBrightness })
                }
              />
            </div>

            {/* Bees */}
            <div className="space-y-2 rounded-md border border-amber-500/20 bg-background/45 p-2.5">
              <div className="text-[11px] font-semibold text-amber-200/95">Bees</div>
              <SliderControl
                id={`${uid}-bee-bright`}
                label="Brightness"
                value={settings.beeBrightness}
                defaultValue={DEFAULT_HIVE_VISUAL_SETTINGS.beeBrightness}
                min={0.6}
                max={1.5}
                step={0.05}
                valueLabel={`${Math.round(settings.beeBrightness * 100)}%`}
                onChange={(beeBrightness) => updateSettings({ beeBrightness })}
              />
              <SliderControl
                id={`${uid}-bee-sat`}
                label="Saturation"
                value={settings.beeSaturation}
                defaultValue={DEFAULT_HIVE_VISUAL_SETTINGS.beeSaturation}
                min={0.4}
                max={1.6}
                step={0.05}
                valueLabel={`${Math.round(settings.beeSaturation * 100)}%`}
                onChange={(beeSaturation) => updateSettings({ beeSaturation })}
              />
            </div>

            {/* Animation & Particles */}
            <div className="space-y-2 rounded-md border border-amber-500/20 bg-background/45 p-2.5">
              <div className="text-[11px] font-semibold text-amber-200/95">
                Animation &amp; Particles
              </div>
              <SliderControl
                id={`${uid}-anim-intensity`}
                label="Bee Activity"
                value={settings.animationIntensity}
                defaultValue={DEFAULT_HIVE_VISUAL_SETTINGS.animationIntensity}
                min={0}
                max={2}
                step={0.1}
                valueLabel={`${Math.round(settings.animationIntensity * 100)}%`}
                onChange={(animationIntensity) =>
                  updateSettings({ animationIntensity })
                }
                presets={BEE_ACTIVITY_PRESETS}
              />
              <SliderControl
                id={`${uid}-particle-intensity`}
                label="Particles & Sparks"
                value={settings.particleIntensity}
                defaultValue={DEFAULT_HIVE_VISUAL_SETTINGS.particleIntensity}
                min={0}
                max={2}
                step={0.1}
                valueLabel={`${Math.round(settings.particleIntensity * 100)}%`}
                onChange={(particleIntensity) =>
                  updateSettings({ particleIntensity })
                }
                presets={PARTICLE_PRESETS}
              />
            </div>
          </div>
        </TabsContent>

        {/* Tab 3: Custom Skin (v1) */}
        <TabsContent value="custom" className="mt-2">
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {/* Export current look */}
            <div className="space-y-2 rounded-md border border-amber-500/20 bg-background/45 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-amber-200/95">
                  Export Current Look
                </span>
                <span className="font-mono text-[9.5px] text-muted-foreground">
                  {HIVE_SKIN_SCHEMA_VERSION}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                <div className="space-y-1">
                  <label
                    htmlFor={`${uid}-export-name`}
                    className="block text-[10px] text-muted-foreground"
                  >
                    Skin Name
                  </label>
                  <Input
                    id={`${uid}-export-name`}
                    value={exportName}
                    onChange={(e) => setExportName(e.target.value)}
                    placeholder={`${activeSkin.name} Custom`}
                    maxLength={60}
                    className="h-7 border-amber-500/25 bg-background/70 px-2 text-xs placeholder:text-muted-foreground/60"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor={`${uid}-export-author`}
                    className="block text-[10px] text-muted-foreground"
                  >
                    Author
                  </label>
                  <Input
                    id={`${uid}-export-author`}
                    value={exportAuthor}
                    onChange={(e) => setExportAuthor(e.target.value)}
                    placeholder={activeSkin.author ?? "Optional"}
                    maxLength={60}
                    className="h-7 border-amber-500/25 bg-background/70 px-2 text-xs placeholder:text-muted-foreground/60"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void handleCopyJson();
                  }}
                  className="h-7 gap-1.5 border-amber-500/35 bg-amber-500/12 px-2.5 text-[11px] text-amber-200 hover:bg-amber-500/22 hover:text-amber-100"
                >
                  {copiedNotice ? (
                    <>
                      <CheckGlyph className="h-3.5 w-3.5 text-emerald-400" />
                      <span className="text-emerald-300">Copied!</span>
                    </>
                  ) : (
                    <>
                      <CopyGlyph className="h-3.5 w-3.5" />
                      <span>Copy JSON</span>
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadJson}
                  className="h-7 gap-1.5 border-amber-500/25 bg-background/70 px-2.5 text-[11px] text-foreground hover:border-amber-500/45 hover:bg-amber-500/10"
                >
                  <DownloadGlyph className="h-3.5 w-3.5" />
                  <span>Download .json</span>
                </Button>
              </div>
            </div>

            {/* Import JSON skin */}
            <div className="space-y-2 rounded-md border border-amber-500/20 bg-background/45 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={`${uid}-import-json`}
                  className="text-[11px] font-semibold text-amber-200/95"
                >
                  Import JSON Skin
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileUpload}
                  className="hidden"
                  tabIndex={-1}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-6 gap-1 border-amber-500/25 bg-background/70 px-2 text-[10.5px] text-foreground hover:border-amber-500/45 hover:bg-amber-500/10"
                >
                  <UploadGlyph className="h-3 w-3" />
                  <span>Upload .json</span>
                </Button>
              </div>

              <textarea
                id={`${uid}-import-json`}
                value={importText}
                onChange={(e) => {
                  setImportText(e.target.value);
                  if (importFeedback) setImportFeedback(null);
                }}
                rows={3}
                spellCheck={false}
                placeholder={`Paste ${HIVE_SKIN_SCHEMA_VERSION} JSON here...`}
                className="w-full resize-y rounded-md border border-amber-500/25 bg-background/75 px-2 py-1.5 font-mono text-[11px] leading-4 text-foreground placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-400/70"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => applyImportedJson(importText)}
                  className="h-7 border-amber-400/50 bg-amber-500/18 px-3 text-[11px] font-medium text-amber-100 hover:bg-amber-500/28"
                >
                  Import &amp; Apply
                </Button>

                {importFeedback && (
                  <p
                    role={importFeedback.kind === "error" ? "alert" : "status"}
                    className={`min-w-0 flex-1 text-[10.5px] leading-snug ${
                      importFeedback.kind === "ok"
                        ? "text-emerald-400"
                        : "text-red-400"
                    }`}
                  >
                    {importFeedback.message}
                  </p>
                )}
              </div>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
