import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { experimental_ProviderIcon } from "@get-bb/plugin-sdk/app";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  beeAccentColor,
  beeGlowCssVars,
  beeTileStyle,
  PixelBee,
  type BeeSpecies,
  type BeeVisualState,
  type HarnessProviderMeta,
} from "./bee-sprites.js";
import {
  buildHiveCells,
  buildMemberDigests,
  computeHiveLayout,
  computeHiveLinks,
  formatBeeStatusText,
  HEX_K,
  hexPath,
  resolveBeeState,
  shortModelName,
  sortBeesByPriority,
  type GluedBridge,
  type HiveCell,
  type HiveCellHoney,
  type HiveCellTone,
  type PositionedBee,
} from "./hive-layout.js";
import { HiveSettingsPanel } from "./hive-settings-panel.js";
import {
  DEFAULT_HIVE_VISUAL_SETTINGS,
  GOLDEN_HONEYCOMB_SKIN,
  hiveVisualCssVars,
  loadHiveVisualSettings,
  resolveEffectiveHiveSkin,
  saveHiveVisualSettings,
  type HiveSkinActiveCells,
  type HiveSurfacePattern,
  type HiveVisualSettings,
} from "./hive-skins.js";
import type { SwarmBoardSnapshot, SwarmMember } from "./swarm-contract.js";

export { formatBeeStatusText, resolveBeeState };

const POLLEN_SPECS: ReadonlyArray<{
  left: string;
  top: string;
  size: number;
  dur: string;
  del: string;
  x1: string;
  y1: string;
  x2: string;
  y2: string;
  x3: string;
  y3: string;
  op: number;
}> = [
  { left: "5%", top: "18%", size: 4, dur: "12.4s", del: "-1.2s", x1: "36px", y1: "-18px", x2: "74px", y2: "12px", x3: "108px", y3: "-24px", op: 0.78 },
  { left: "9%", top: "68%", size: 2.5, dur: "10.8s", del: "-4.6s", x1: "-22px", y1: "-28px", x2: "16px", y2: "-58px", x3: "48px", y3: "-82px", op: 0.62 },
  { left: "15%", top: "42%", size: 3.5, dur: "14.6s", del: "-9.1s", x1: "28px", y1: "24px", x2: "64px", y2: "-14px", x3: "92px", y3: "18px", op: 0.58 },
  { left: "19%", top: "85%", size: 3, dur: "11.5s", del: "-2.9s", x1: "30px", y1: "-34px", x2: "-12px", y2: "-68px", x3: "26px", y3: "-98px", op: 0.72 },
  { left: "23%", top: "14%", size: 4.5, dur: "15.2s", del: "-6.4s", x1: "42px", y1: "22px", x2: "18px", y2: "56px", x3: "-16px", y3: "78px", op: 0.66 },
  { left: "28%", top: "54%", size: 2.5, dur: "9.8s", del: "-0.8s", x1: "-32px", y1: "-16px", x2: "-62px", y2: "14px", x3: "-88px", y3: "-18px", op: 0.74 },
  { left: "34%", top: "30%", size: 4, dur: "13.8s", del: "-5.3s", x1: "24px", y1: "-26px", x2: "62px", y2: "-8px", x3: "84px", y3: "-42px", op: 0.60 },
  { left: "38%", top: "77%", size: 3, dur: "12.1s", del: "-8.2s", x1: "-26px", y1: "-30px", x2: "14px", y2: "-54px", x3: "-18px", y3: "-86px", op: 0.68 },
  { left: "44%", top: "16%", size: 3.5, dur: "13.2s", del: "-7.0s", x1: "26px", y1: "28px", x2: "-18px", y2: "52px", x3: "14px", y3: "84px", op: 0.64 },
  { left: "48%", top: "58%", size: 4, dur: "16.4s", del: "-11.5s", x1: "34px", y1: "-22px", x2: "12px", y2: "-62px", x3: "56px", y3: "-88px", op: 0.56 },
  { left: "53%", top: "89%", size: 3, dur: "10.6s", del: "-1.9s", x1: "-20px", y1: "-32px", x2: "-48px", y2: "-58px", x3: "-22px", y3: "-92px", op: 0.74 },
  { left: "58%", top: "33%", size: 2.5, dur: "11.9s", del: "-4.1s", x1: "38px", y1: "14px", x2: "68px", y2: "-20px", x3: "36px", y3: "-52px", op: 0.72 },
  { left: "63%", top: "73%", size: 4.5, dur: "15.8s", del: "-10.2s", x1: "-36px", y1: "-18px", x2: "-72px", y2: "-42px", x3: "-44px", y3: "-76px", op: 0.54 },
  { left: "68%", top: "21%", size: 3, dur: "10.4s", del: "-2.2s", x1: "-24px", y1: "-24px", x2: "-52px", y2: "10px", x3: "-80px", y3: "-22px", op: 0.76 },
  { left: "73%", top: "56%", size: 4, dur: "14.4s", del: "-3.8s", x1: "-34px", y1: "16px", x2: "-12px", y2: "-28px", x3: "-52px", y3: "-58px", op: 0.60 },
  { left: "78%", top: "84%", size: 3.5, dur: "13.5s", del: "-6.7s", x1: "28px", y1: "-28px", x2: "58px", y2: "-48px", x3: "24px", y3: "-84px", op: 0.66 },
  { left: "83%", top: "24%", size: 3.5, dur: "12.2s", del: "-1.5s", x1: "-36px", y1: "18px", x2: "-68px", y2: "-12px", x3: "-96px", y3: "22px", op: 0.70 },
  { left: "87%", top: "48%", size: 2.5, dur: "10.2s", del: "-7.6s", x1: "-24px", y1: "-28px", x2: "-48px", y2: "-54px", x3: "-18px", y3: "-78px", op: 0.74 },
  { left: "91%", top: "74%", size: 3, dur: "13.9s", del: "-4.9s", x1: "-32px", y1: "-22px", x2: "-66px", y2: "8px", x3: "-94px", y3: "-32px", op: 0.64 },
  { left: "94%", top: "31%", size: 4, dur: "15.0s", del: "-9.8s", x1: "-40px", y1: "20px", x2: "-76px", y2: "44px", x3: "-104px", y3: "12px", op: 0.56 },
];

function beeTooltipText(member: SwarmMember, taskOrSummary?: string): string {
  const parts = [`@${member.name} (${formatBeeStatusText(member)})`];
  if (taskOrSummary && taskOrSummary !== formatBeeStatusText(member)) parts.push(taskOrSummary);
  const model = shortModelName(member.model);
  if (model) parts.push(model);
  if (typeof member.steps === "number") parts.push(`${member.steps} steps`);
  if (member.lastError) parts.push(`Error: ${member.lastError}`);
  return parts.join(" · ");
}

function statusBadgeClass(state: BeeVisualState, hasError: boolean): string {
  if (hasError) return "border-red-500/40 bg-red-500/15 text-red-400";
  if (state === "working") return "border-emerald-500/40 bg-emerald-500/15 text-emerald-400";
  if (state === "thinking") return "border-amber-300/45 bg-emerald-500/12 text-amber-200";
  if (state === "waiting") return "border-amber-500/40 bg-amber-500/15 text-amber-400";
  return "border-amber-500/20 bg-amber-500/10 text-muted-foreground";
}

type Pt2D = readonly [number, number];

const HEX_ANGLES_RAD: readonly number[] = [0, 60, 120, 180, 240, 300].map(
  (deg) => (deg * Math.PI) / 180,
);

function hexVertices(cx: number, cy: number, radius: number): Pt2D[] {
  return HEX_ANGLES_RAD.map((a) => [cx + radius * Math.cos(a), cy + radius * Math.sin(a)] as const);
}

function lerpPt(a: Pt2D, b: Pt2D, t: number): Pt2D {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as const;
}

function quadPath(p0: Pt2D, p1: Pt2D, p2: Pt2D, p3: Pt2D): string {
  return (
    `M${p0[0].toFixed(1)} ${p0[1].toFixed(1)} ` +
    `L${p1[0].toFixed(1)} ${p1[1].toFixed(1)} ` +
    `L${p2[0].toFixed(1)} ${p2[1].toFixed(1)} ` +
    `L${p3[0].toFixed(1)} ${p3[1].toFixed(1)} Z`
  );
}

function polarPt(cx: number, cy: number, r: number, deg: number): Pt2D {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
}

function hexTopHighlightPath(cx: number, cy: number, radius: number): string {
  // Top-left 3 vertices of flat-top hex (angles 180°, 240°, 300°) for sunlit wax bevel
  const pts = [180, 240, 300].map((deg) => {
    const a = (deg * Math.PI) / 180;
    return `${(cx + radius * Math.cos(a)).toFixed(1)} ${(cy + radius * Math.sin(a)).toFixed(1)}`;
  });
  return `M${pts[0]} L${pts[1]} L${pts[2]}`;
}

function linkPadForSize(size: PositionedBee["size"]): number {
  if (size === "queen") return 58;
  if (size === "queen-md") return 46;
  if (size === "queen-sm" || size === "lg") return 34;
  if (size === "queen-xs") return 20;
  if (size === "md") return 26;
  if (size === "sm") return 21;
  return 16;
}

function curvedLinkGeometry(a: PositionedBee, b: PositionedBee, kind: "beam" | "wait") {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const padA = linkPadForSize(a.size);
  const padB = linkPadForSize(b.size);
  if (len < padA + padB + 10) return null;

  const vx = dx / len;
  const vy = dy / len;
  const x1 = a.x + vx * padA;
  const y1 = a.y + vy * padA;
  const x2 = b.x - vx * padB;
  const y2 = b.y - vy * padB;
  const bend = Math.min(44, Math.max(18, (len - padA - padB) * 0.28));
  const mx = (x1 + x2) / 2 - vy * bend;
  const my = (y1 + y2) / 2 + vx * bend;

  const cut = kind === "wait" ? 8 : 0;
  const hl = Math.hypot(x2 - mx, y2 - my) || 1;
  const tx = (x2 - mx) / hl;
  const ty = (y2 - my) / hl;
  const ex = x2 - tx * cut;
  const ey = y2 - ty * cut;
  const path = `M${x1.toFixed(1)} ${y1.toFixed(1)} Q${mx.toFixed(1)} ${my.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;

  const bx = x2 - tx * 9;
  const by = y2 - ty * 9;
  const arrowPath = `M${x2.toFixed(1)} ${y2.toFixed(1)} L${(bx - ty * 3.8).toFixed(1)} ${(by + tx * 3.8).toFixed(1)} L${(bx + ty * 3.8).toFixed(1)} ${(by - tx * 3.8).toFixed(1)} Z`;

  return { path, arrowPath, x2, y2 };
}

/** Smooth figure-8 / elliptical flight path inside a bustling honeycomb chamber. */
function cellBuzzPath(cx: number, cy: number, rx: number, ry: number): string {
  const xL = (cx - rx).toFixed(1);
  const xR = (cx + rx).toFixed(1);
  const yT = (cy - ry).toFixed(1);
  const yB = (cy + ry).toFixed(1);
  const cX = cx.toFixed(1);
  const cY = cy.toFixed(1);
  return `M${cX} ${cY} C${xR} ${yT} ${xR} ${yB} ${cX} ${cY} C${xL} ${yT} ${xL} ${yB} ${cX} ${cY} Z`;
}

export function memberSpeciesAndProvider(
  member: Pick<SwarmMember, "kind" | "providerId">,
  providersById?: ReadonlyMap<string, HarnessProviderMeta>,
): { species: BeeSpecies; harnessProvider: HarnessProviderMeta | null } {
  const species: BeeSpecies = member.kind === "bb-thread" ? "bumblebee" : "bee";
  const harnessProvider =
    member.providerId && providersById ? providersById.get(member.providerId) ?? null : null;
  return { species, harnessProvider };
}

export function cellStatusPillLabel(cell: HiveCell): string {
  const isGlued = cell.groupPartCount > 1;
  const partSuffix = isGlued ? ` · ${cell.groupPartIndex + 1}/${cell.groupPartCount}` : "";

  if (Boolean(cell.isHubOrchestrator)) {
    if (cell.tone === "bad" || cell.bees.some((b) => Boolean(b.lastError) && !b.killed)) {
      return `error${partSuffix}`;
    }
    if (
      cell.bees.some((b) => {
        const st = resolveBeeState(b);
        return st === "working" || st === "thinking";
      })
    ) {
      return `active${partSuffix}`;
    }
    const allStopped = cell.bees.length > 0 && cell.bees.every((b) => resolveBeeState(b) === "stopped");
    return `${allStopped ? "archived" : "ready"}${partSuffix}`;
  }

  if (cell.isObserverOnly) {
    if (cell.tone === "bad") return `error${partSuffix}`;
    const allStopped = cell.bees.length > 0 && cell.bees.every((b) => resolveBeeState(b) === "stopped");
    return `${allStopped ? "done" : "watching"}${partSuffix}`;
  }

  if (cell.cellSource === "bb-thread") {
    if (cell.tone === "bad") return `error${partSuffix}`;
    let activeCount = 0;
    let liveCount = 0;
    for (const b of cell.bees) {
      const st = resolveBeeState(b);
      if (st === "working" || st === "thinking") activeCount += 1;
      if (st !== "stopped") liveCount += 1;
    }
    if (activeCount > 0) return `${activeCount} active${partSuffix}`;
    if (liveCount === 0) return `archived${partSuffix}`;
    const readyLbl = cell.bees.length <= 1 ? "ready" : `${cell.bees.length} ready`;
    return `${readyLbl}${partSuffix}`;
  }

  const isFullDone = cell.total > 0 && cell.done >= cell.total && cell.tone !== "bad";
  if (isGlued) return `${cell.done}/${cell.total}${partSuffix}`;
  return isFullDone ? `${cell.done}/${cell.total} ✓` : `${cell.done}/${cell.total}`;
}

export function HiveTeamSection({
  data,
  selectedAgent,
  onSelectAgent,
  providersById,
  onOpenSubthread,
}: {
  data: SwarmBoardSnapshot;
  selectedAgent: string | null;
  onSelectAgent: (agent: string | null) => void;
  providersById?: ReadonlyMap<string, HarnessProviderMeta>;
  onOpenSubthread?: (bbThreadId: string) => void;
}) {
  const [crewFilter, setCrewFilter] = useState<"all" | "active" | "done">("all");
  const digests = useMemo(() => buildMemberDigests(data), [data]);
  const coordinator =
    data.members.find((m) => m.role === "coordinator") ??
    data.members.find((m) => m.name === "coordinator");

  const hubOrchestrators = useMemo(
    () => data.members.filter((m) => m.role === "hub" && m.name !== coordinator?.name),
    [data.members, coordinator?.name],
  );

  const orchestrators = useMemo(
    () => [...(coordinator ? [coordinator] : []), ...hubOrchestrators],
    [coordinator, hubOrchestrators],
  );

  const allWorkers = useMemo(() => {
    const orchestratorNames = new Set(orchestrators.map((m) => m.name));
    return sortBeesByPriority(
      data.members.filter(
        (m) => m.role !== "coordinator" && m.role !== "hub" && !orchestratorNames.has(m.name),
      ),
    );
  }, [data.members, orchestrators]);

  const hasSubthreads = allWorkers.some((w) => w.kind === "bb-thread");
  const activeWorkerCount = useMemo(
    () => allWorkers.filter((w) => resolveBeeState(w) !== "stopped").length,
    [allWorkers],
  );
  const doneWorkerCount = allWorkers.length - activeWorkerCount;

  const visibleWorkers = useMemo(() => {
    if (crewFilter === "active") return allWorkers.filter((w) => resolveBeeState(w) !== "stopped");
    if (crewFilter === "done") return allWorkers.filter((w) => resolveBeeState(w) === "stopped");
    return allWorkers;
  }, [allWorkers, crewFilter]);
  const ProviderIcon = experimental_ProviderIcon;

  return (
    <section className="swarm-hive-root space-y-3">
      {orchestrators.length > 0 && (
        <div
          className="grid gap-2"
          style={
            orchestrators.length > 1
              ? { gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }
              : undefined
          }
        >
          {orchestrators.map((orch) => {
            const st = resolveBeeState(orch);
            const hasErr = Boolean(orch.lastError) && !orch.killed;
            const digest = digests.get(orch.name);
            const selected = selectedAgent === orch.name;
            const model = shortModelName(orch.model);
            const isHub = orch.role === "hub";
            const { species: resolvedSpecies, harnessProvider } = memberSpeciesAndProvider(
              orch,
              providersById,
            );
            const species: BeeSpecies = isHub ? "bumblebee" : resolvedSpecies;
            const canOpen = Boolean(orch.bbThreadId && onOpenSubthread && (isHub || species === "bumblebee"));
            return (
              <Tooltip key={orch.name}>
                <TooltipTrigger asChild>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectAgent(selected ? null : orch.name)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectAgent(selected ? null : orch.name);
                      }
                    }}
                    className={`flex w-full cursor-pointer items-center gap-3 rounded-xl border p-2.5 text-left transition-all ${
                      selected
                        ? "border-amber-400/75 bg-amber-500/12 shadow-[0_0_0_1px_rgba(251,191,36,0.28)]"
                        : "border-amber-500/25 bg-card/90 hover:border-amber-400/50 hover:bg-amber-500/8"
                    }`}
                  >
                    <span
                      className="relative flex h-[78px] w-[106px] shrink-0 items-center justify-center rounded-xl border border-amber-400/45 shadow-inner"
                      style={beeTileStyle(orch.name, true, species)}
                    >
                      <PixelBee
                        name={orch.name}
                        state={st}
                        size="queen-md"
                        isCoordinator
                        species={species}
                        harnessProvider={harnessProvider}
                        hasError={hasErr}
                        showSleepZ
                      />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-foreground">
                          {species === "bumblebee" ? "Main Thread Hub" : "Queen Coordinator"}
                        </span>
                        <Badge
                          variant="outline"
                          className={`px-1.5 py-0 text-[10px] font-medium ${statusBadgeClass(st, hasErr)}`}
                        >
                          {formatBeeStatusText(orch)}
                        </Badge>
                        {harnessProvider && (
                          <span className="inline-flex items-center gap-1 rounded border border-border/70 bg-background/50 px-1.5 py-0 text-[9.5px] text-muted-foreground">
                            <ProviderIcon
                              providerKind="agent"
                              provider={harnessProvider}
                              className="h-2.5 w-2.5"
                              aria-hidden={true}
                            />
                            {harnessProvider.displayName}
                          </span>
                        )}
                        {digest && digest.postCount > 0 && (
                          <span className="text-[10px] text-muted-foreground">
                            {digest.postCount} {digest.postCount === 1 ? "post" : "posts"}
                          </span>
                        )}
                        {canOpen && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenSubthread?.(orch.bbThreadId!);
                            }}
                            className="ml-auto inline-flex shrink-0 items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-200 hover:bg-amber-500/25"
                            title="Open thread"
                          >
                            <span>Open thread</span>
                            <span aria-hidden="true">↗</span>
                          </button>
                        )}
                      </div>
                      <p
                        className={`mt-0.5 truncate text-[11px] ${
                          (st === "working" || st === "thinking") && orch.activity
                            ? "swarm-shimmer-text font-medium"
                            : "text-muted-foreground"
                        }`}
                      >
                        {digest?.summary ??
                          (species === "bumblebee"
                            ? "Main BB thread orchestrator"
                            : "Coordinating swarm tasks")}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-muted-foreground/85">
                        {model && <span>{model}</span>}
                        {typeof orch.steps === "number" && (
                          <>
                            {model && <span>·</span>}
                            <span>{orch.steps} steps</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">
                  {beeTooltipText(orch, digest?.summary)}
                </TooltipContent>
              </Tooltip>
            );
          })}
        </div>
      )}

      {allWorkers.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted-foreground">
              {hasSubthreads ? `Bees & Subthreads (${allWorkers.length})` : `Worker Bees (${allWorkers.length})`}
            </span>
            {allWorkers.length > 3 && (
              <div className="flex items-center gap-1 text-[10px]">
                {(
                  [
                    ["all", `All (${allWorkers.length})`],
                    ["active", `Active (${activeWorkerCount})`],
                    ["done", `Done (${doneWorkerCount})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCrewFilter(key)}
                    className={`rounded-full border px-2 py-0.5 transition-colors ${
                      crewFilter === key
                        ? "border-amber-400/60 bg-amber-500/15 font-medium text-foreground"
                        : "border-border bg-card/70 text-muted-foreground hover:border-amber-500/35 hover:text-foreground"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {visibleWorkers.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border/70 px-3 py-4 text-center text-[11px] text-muted-foreground">
              No workers in this filter.
            </div>
          ) : (
            <div
              className="grid gap-2"
              style={{ gridTemplateColumns: "repeat(auto-fill, minmax(195px, 1fr))" }}
            >
              {visibleWorkers.map((member) => {
                const st = resolveBeeState(member);
                const hasErr = Boolean(member.lastError) && !member.killed;
                const selected = selectedAgent === member.name;
                const digest = digests.get(member.name);
                const model = shortModelName(member.model);
                const { species, harnessProvider } = memberSpeciesAndProvider(member, providersById);
                const accent = beeAccentColor(member.name, false, species);
                const canOpen = Boolean(member.kind === "bb-thread" && member.bbThreadId && onOpenSubthread);

                return (
                  <Tooltip key={member.name}>
                    <TooltipTrigger asChild>
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => onSelectAgent(selected ? null : member.name)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onSelectAgent(selected ? null : member.name);
                          }
                        }}
                        className={`group flex min-w-0 cursor-pointer items-center gap-2.5 rounded-xl border p-2 text-left transition-all ${
                          selected
                            ? "border-amber-400/75 bg-amber-500/12 shadow-[0_0_0_1px_rgba(251,191,36,0.25)]"
                            : "border-border/80 bg-card/80 hover:border-amber-500/40 hover:bg-amber-500/6"
                        }`}
                      >
                        <span
                          className="relative flex h-[44px] w-[52px] shrink-0 items-center justify-center rounded-lg border"
                          style={{
                            ...beeTileStyle(member.name, false, species),
                            borderColor: `color-mix(in srgb, ${accent} 38%, rgba(251,191,36,0.22))`,
                          }}
                        >
                          <PixelBee
                            name={member.name}
                            state={st}
                            size="md"
                            species={species}
                            harnessProvider={harnessProvider}
                            hasError={hasErr}
                            showSleepZ
                          />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate text-[11.5px] font-semibold text-foreground">
                              {species === "bumblebee" ? member.name : `@${member.name}`}
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              {canOpen && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenSubthread?.(member.bbThreadId!);
                                  }}
                                  className="rounded border border-amber-500/35 bg-amber-500/10 px-1 py-0 text-[9.5px] font-semibold text-amber-300 hover:bg-amber-500/25"
                                  title="Open subthread"
                                >
                                  ↗
                                </button>
                              )}
                              <Badge
                                variant="outline"
                                className={`shrink-0 px-1.5 py-0 text-[9.5px] font-medium ${statusBadgeClass(
                                  st,
                                  hasErr,
                                )}`}
                              >
                                {hasErr
                                  ? "error"
                                  : species === "bumblebee"
                                    ? st === "stopped"
                                      ? "archived"
                                      : st === "waiting"
                                        ? "ready"
                                        : st
                                    : st === "stopped"
                                      ? "done"
                                      : st}
                              </Badge>
                            </div>
                          </div>
                          <p
                            className={`mt-0.5 truncate text-[10.5px] ${
                              (st === "working" || st === "thinking") && member.activity
                                ? "swarm-shimmer-text font-medium"
                                : "text-muted-foreground"
                            }`}
                          >
                            {digest?.summary ?? formatBeeStatusText(member)}
                          </p>
                          <div className="mt-0.5 flex items-center gap-1 truncate text-[9.5px] text-muted-foreground/80">
                            {harnessProvider && (
                              <ProviderIcon
                                providerKind="agent"
                                provider={harnessProvider}
                                className="h-2.5 w-2.5 shrink-0"
                                aria-hidden={true}
                              />
                            )}
                            {model && <span className="truncate">{model}</span>}
                            {typeof member.steps === "number" && (
                              <span className="shrink-0">· {member.steps}s</span>
                            )}
                            {digest && digest.postCount > 0 && (
                              <span className="shrink-0">· {digest.postCount}p</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </TooltipTrigger>
                    <TooltipContent className="max-w-xs">
                      {beeTooltipText(member, digest?.summary)}
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function formatCompactTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M tok`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}k tok`;
  return `${tokens} tok`;
}

function formatHoneySummaryLine(honey: HiveCellHoney): string {
  const parts: string[] = [];
  if (honey.toolCalls > 0) parts.push(`${honey.toolCalls} tools`);
  else if (honey.steps > 0) parts.push(`${honey.steps} steps`);
  if (honey.tokens > 0) parts.push(formatCompactTokens(honey.tokens));
  if (honey.posts > 0) parts.push(`${honey.posts} ${honey.posts === 1 ? "post" : "posts"}`);
  if (honey.sharePct > 0 && honey.sharePct < 100) parts.push(`${honey.sharePct}% of hive`);
  return parts.join(" · ");
}

const HONEY_RADIUS_FRACS = [0, 0.56, 0.63, 0.70, 0.77, 0.84, 0.90, 0.96] as const;

function parseRgbColor(input: string): [number, number, number] | null {
  const s = input.trim();
  if (s.startsWith("#")) {
    const hex = s.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0]! + hex[0]!, 16);
      const g = parseInt(hex[1]! + hex[1]!, 16);
      const b = parseInt(hex[2]! + hex[2]!, 16);
      return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
    }
    return null;
  }
  const m = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/i.exec(s);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function mixSvgColor(a: string, b: string, t: number): string {
  const ca = parseRgbColor(a);
  const cb = parseRgbColor(b);
  if (!ca || !cb) return t < 0.5 ? a : b;
  const clamped = Math.min(1, Math.max(0, t));
  const r = Math.round(ca[0] + (cb[0] - ca[0]) * clamped);
  const g = Math.round(ca[1] + (cb[1] - ca[1]) * clamped);
  const bl = Math.round(ca[2] + (cb[2] - ca[2]) * clamped);
  const hex = (n: number) => Math.min(255, Math.max(0, n)).toString(16).padStart(2, "0").toUpperCase();
  return `#${hex(r)}${hex(g)}${hex(bl)}`;
}

function hashTextureSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeSeededRand(seed: string): () => number {
  let state = hashTextureSeed(seed) || 1337;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function svgArcPath(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const s = polarPt(cx, cy, r, startDeg);
  const e = polarPt(cx, cy, r, endDeg);
  const span = ((endDeg - startDeg) % 360 + 360) % 360;
  const largeArc = span > 180 ? 1 : 0;
  return `M${s[0].toFixed(1)} ${s[1].toFixed(1)} A${r.toFixed(1)} ${r.toFixed(1)} 0 ${largeArc} 1 ${e[0].toFixed(1)} ${e[1].toFixed(1)}`;
}

/**
 * Deterministic thematic surface pattern rendered cleanly inside empty hexes and active chambers.
 * `"honeycomb"` renders nothing so the default Golden Honeycomb wax remains untouched.
 */
const HexSurfaceTexture = memo(function HexSurfaceTexture({
  pattern,
  cx,
  cy,
  R,
  seed,
  strokeColor,
  highlightColor,
  mode,
}: {
  pattern: HiveSurfacePattern;
  cx: number;
  cy: number;
  R: number;
  seed: string;
  strokeColor: string;
  highlightColor: string;
  mode: "ambient" | "chamber";
}) {
  if (pattern === "honeycomb" || R < 16) return null;
  const rand = makeSeededRand(seed);
  const isAmbient = mode === "ambient";

  if (pattern === "lunar-craters") {
    if (isAmbient) {
      const a1 = rand() * 360;
      const r1 = R * (0.19 + rand() * 0.08);
      const d1 = R * (0.11 + rand() * 0.14);
      const c1 = polarPt(cx, cy, d1, a1);

      const a2 = a1 + 135 + rand() * 90;
      const r2 = R * (0.1 + rand() * 0.055);
      const d2 = Math.min(R * 0.56 - r2, R * (0.28 + rand() * 0.14));
      const c2 = polarPt(cx, cy, Math.max(R * 0.14, d2), a2);

      const micros = [0, 1, 2].map((idx) => {
        const ma = a1 + 70 + idx * 108 + (rand() - 0.5) * 34;
        const mr = Math.max(1.2, R * (0.042 + rand() * 0.025));
        const md = Math.min(R * 0.66 - mr, R * (0.32 + rand() * 0.22));
        const mp = polarPt(cx, cy, md, ma);
        return { x: mp[0], y: mp[1], r: mr };
      });

      return (
        <g className="pointer-events-none" aria-hidden="true">
          {/* Primary lunar crater: shaded regolith depression + upper-left cast rim + sunlit lower-right crescent */}
          <circle
            cx={c1[0].toFixed(1)}
            cy={c1[1].toFixed(1)}
            r={(r1 * 1.16).toFixed(1)}
            fill="none"
            stroke={highlightColor}
            strokeOpacity={0.11}
            strokeWidth={0.85}
          />
          <circle
            cx={c1[0].toFixed(1)}
            cy={c1[1].toFixed(1)}
            r={r1.toFixed(1)}
            fill="#04070E"
            fillOpacity={0.42}
          />
          <circle
            cx={(c1[0] - r1 * 0.14).toFixed(1)}
            cy={(c1[1] - r1 * 0.14).toFixed(1)}
            r={(r1 * 0.72).toFixed(1)}
            fill="#02040A"
            fillOpacity={0.28}
          />
          <path
            d={svgArcPath(c1[0], c1[1], r1, 185, 315)}
            fill="none"
            stroke="#02040A"
            strokeOpacity={0.48}
            strokeWidth={1.15}
            strokeLinecap="round"
          />
          <path
            d={svgArcPath(c1[0], c1[1], r1, 10, 138)}
            fill="none"
            stroke={highlightColor}
            strokeOpacity={0.36}
            strokeWidth={1.1}
            strokeLinecap="round"
          />

          {/* Secondary crater */}
          <circle
            cx={c2[0].toFixed(1)}
            cy={c2[1].toFixed(1)}
            r={r2.toFixed(1)}
            fill="#04070E"
            fillOpacity={0.35}
          />
          <path
            d={svgArcPath(c2[0], c2[1], r2, 188, 312)}
            fill="none"
            stroke="#02040A"
            strokeOpacity={0.38}
            strokeWidth={0.85}
            strokeLinecap="round"
          />
          <path
            d={svgArcPath(c2[0], c2[1], r2, 12, 136)}
            fill="none"
            stroke={highlightColor}
            strokeOpacity={0.28}
            strokeWidth={0.85}
            strokeLinecap="round"
          />

          {/* Micro-craters */}
          {micros.map((m, i) => (
            <g key={`mc-${i}`}>
              <circle
                cx={m.x.toFixed(1)}
                cy={m.y.toFixed(1)}
                r={m.r.toFixed(1)}
                fill="#03060C"
                fillOpacity={0.36}
              />
              <path
                d={svgArcPath(m.x, m.y, m.r, 15, 135)}
                fill="none"
                stroke={highlightColor}
                strokeOpacity={0.24}
                strokeWidth={0.65}
                strokeLinecap="round"
              />
            </g>
          ))}
        </g>
      );
    }

    // Active chamber lunar regolith: tasteful crater rings around the floor perimeter
    const ca1 = rand() * 360;
    const cr1 = R * (0.14 + rand() * 0.05);
    const cd1 = R * 0.38;
    const cp1 = polarPt(cx, cy, cd1, ca1);
    const ca2 = ca1 + 150 + rand() * 60;
    const cr2 = R * (0.08 + rand() * 0.04);
    const cp2 = polarPt(cx, cy, R * 0.42, ca2);
    const cp3 = polarPt(cx, cy, R * 0.24, ca1 + 255);

    return (
      <g className="pointer-events-none" aria-hidden="true">
        <circle
          cx={cp1[0].toFixed(1)}
          cy={cp1[1].toFixed(1)}
          r={cr1.toFixed(1)}
          fill="#050914"
          fillOpacity={0.2}
          stroke={strokeColor}
          strokeOpacity={0.14}
          strokeWidth={0.7}
        />
        <path
          d={svgArcPath(cp1[0], cp1[1], cr1, 14, 138)}
          fill="none"
          stroke={highlightColor}
          strokeOpacity={0.24}
          strokeWidth={0.95}
          strokeLinecap="round"
        />
        <circle
          cx={cp2[0].toFixed(1)}
          cy={cp2[1].toFixed(1)}
          r={cr2.toFixed(1)}
          fill="#050914"
          fillOpacity={0.17}
        />
        <path
          d={svgArcPath(cp2[0], cp2[1], cr2, 16, 134)}
          fill="none"
          stroke={highlightColor}
          strokeOpacity={0.2}
          strokeWidth={0.75}
          strokeLinecap="round"
        />
        <circle
          cx={cp3[0].toFixed(1)}
          cy={cp3[1].toFixed(1)}
          r={(R * 0.055).toFixed(1)}
          fill="#050914"
          fillOpacity={0.2}
        />
        <path
          d={svgArcPath(cp3[0], cp3[1], R * 0.055, 15, 135)}
          fill="none"
          stroke={highlightColor}
          strokeOpacity={0.22}
          strokeWidth={0.65}
          strokeLinecap="round"
        />
      </g>
    );
  }

  if (pattern === "circuit") {
    const baseAngle = Math.floor(rand() * 6) * 60;
    const pStartA = polarPt(cx, cy, R * 0.66, baseAngle + 180);
    const pElbowA = polarPt(cx, cy, R * 0.24, baseAngle + 150);
    const pEndA = polarPt(cx, cy, R * 0.44, baseAngle + 30);

    const pStartB = polarPt(cx, cy, R * 0.62, baseAngle + 60);
    const pElbowB = polarPt(cx, cy, R * 0.34, baseAngle + 95);
    const pEndB = polarPt(cx, cy, R * 0.56, baseAngle + 280);

    const viaR = Math.max(1.5, R * 0.042);
    const lineOp = isAmbient ? 0.3 : 0.19;
    const nodeOp = isAmbient ? 0.42 : 0.25;

    return (
      <g className="pointer-events-none" aria-hidden="true">
        <path
          d={`M${pStartA[0].toFixed(1)} ${pStartA[1].toFixed(1)} L${pElbowA[0].toFixed(1)} ${pElbowA[1].toFixed(1)} L${pEndA[0].toFixed(1)} ${pEndA[1].toFixed(1)}`}
          fill="none"
          stroke={strokeColor}
          strokeOpacity={lineOp}
          strokeWidth={isAmbient ? 0.95 : 0.85}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d={`M${pStartB[0].toFixed(1)} ${pStartB[1].toFixed(1)} L${pElbowB[0].toFixed(1)} ${pElbowB[1].toFixed(1)} L${pEndB[0].toFixed(1)} ${pEndB[1].toFixed(1)}`}
          fill="none"
          stroke={highlightColor}
          strokeOpacity={lineOp * 0.78}
          strokeWidth={0.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {[pEndA, pElbowB, pEndB].map((pt, idx) => (
          <g key={`via-${idx}`}>
            <circle
              cx={pt[0].toFixed(1)}
              cy={pt[1].toFixed(1)}
              r={viaR.toFixed(1)}
              fill="#060914"
              fillOpacity={0.75}
              stroke={highlightColor}
              strokeOpacity={nodeOp}
              strokeWidth={0.85}
            />
            <circle
              cx={pt[0].toFixed(1)}
              cy={pt[1].toFixed(1)}
              r={(viaR * 0.36).toFixed(1)}
              fill={highlightColor}
              fillOpacity={nodeOp * 0.85}
            />
          </g>
        ))}
      </g>
    );
  }

  // "crystal": crisp diagonal crystalline facets & specular ridge lines
  const tilt = (Math.floor(rand() * 3) - 1) * 28;
  const fA0 = polarPt(cx, cy, R * 0.72, 215 + tilt);
  const fA1 = polarPt(cx, cy, R * 0.68, 285 + tilt);
  const fA2 = polarPt(cx, cy, R * 0.24, 15 + tilt);
  const fA3 = polarPt(cx, cy, R * 0.42, 130 + tilt);

  const fB0 = polarPt(cx, cy, R * 0.64, 345 + tilt);
  const fB1 = polarPt(cx, cy, R * 0.7, 55 + tilt);
  const fB2 = polarPt(cx, cy, R * 0.2, 115 + tilt);

  const fillOpA = isAmbient ? 0.085 : 0.055;
  const fillOpB = isAmbient ? 0.06 : 0.04;
  const lineOp = isAmbient ? 0.28 : 0.17;

  return (
    <g className="pointer-events-none" aria-hidden="true">
      <path
        d={quadPath(fA0, fA1, fA2, fA3)}
        fill={highlightColor}
        fillOpacity={fillOpA}
      />
      <path
        d={`M${fB0[0].toFixed(1)} ${fB0[1].toFixed(1)} L${fB1[0].toFixed(1)} ${fB1[1].toFixed(1)} L${fB2[0].toFixed(1)} ${fB2[1].toFixed(1)} Z`}
        fill={strokeColor}
        fillOpacity={fillOpB}
      />
      <line
        x1={fA0[0].toFixed(1)}
        y1={fA0[1].toFixed(1)}
        x2={fA2[0].toFixed(1)}
        y2={fA2[1].toFixed(1)}
        stroke={highlightColor}
        strokeOpacity={lineOp}
        strokeWidth={0.8}
        strokeLinecap="round"
      />
      <line
        x1={fA1[0].toFixed(1)}
        y1={fA1[1].toFixed(1)}
        x2={fA3[0].toFixed(1)}
        y2={fA3[1].toFixed(1)}
        stroke={highlightColor}
        strokeOpacity={lineOp * 0.68}
        strokeWidth={0.7}
        strokeLinecap="round"
      />
    </g>
  );
});

/**
 * True Top-Down 3D Concave Hexagonal Well + Capillary Meniscus Honey Fill (level 0..7):
 * - Uses true concave (crater) optics for overhead top-left light: upper-left inner walls sit in
 *   cast shadow from the overhanging wax rim, while lower-right inner walls softly catch light.
 * - Center remains a dark, calm concave depression so golden pixel bees stay the unmistakable hero.
 * - Honey pools gently at the deep floor first (Lvl 1) and climbs UP the 6 slanted inner walls &
 *   sharp corners via surface tension (capillary meniscus, Lvl 2..7) as rich translucent amber
 *   — never a bright convex dome.
 */
const HoneyChamberFill = memo(function HoneyChamberFill({
  svgUid,
  cx,
  cy,
  R,
  honey,
  isQueen = false,
  activeCells = GOLDEN_HONEYCOMB_SKIN.activeCells,
}: {
  svgUid: string;
  cx: number;
  cy: number;
  R: number;
  honey: HiveCellHoney;
  isQueen?: boolean;
  activeCells?: HiveSkinActiveCells;
}) {
  const innerR = Math.max(8, R - 2.6);
  const floorR = innerR * 0.56;
  const halfH = HEX_K * innerR;
  const lvl = honey.level;
  const dryFactor = lvl === 0 ? 1 : lvl === 1 ? 0.56 : Math.max(0.08, 0.36 - lvl * 0.04);

  const outerPts = hexVertices(cx, cy, innerR);
  const floorPts = hexVertices(cx, cy, floorR);
  const honeyDeep = mixSvgColor(activeCells.honeyCore, activeCells.honeyMid, 0.52);
  const honeyBright = activeCells.honeyDripStops[2];
  const honeySpec = activeCells.centerGlow;

  // Symmetric upper wall shading (matching 2 o'clock) + gentle lower-right warm reflection:
  const wallFacets: ReadonlyArray<{ fill: string; opacity: number }> = [
    { fill: isQueen ? "#C69A4C" : "#AB884F", opacity: (isQueen ? 0.125 : 0.098) * dryFactor },
    { fill: isQueen ? "#AE8642" : "#937544", opacity: (isQueen ? 0.095 : 0.075) * dryFactor },
    { fill: "#0A0704", opacity: 0.11 * dryFactor },
    { fill: "#0A0704", opacity: 0.125 * dryFactor },
    { fill: "#0A0704", opacity: 0.125 * dryFactor },
    { fill: "#0A0704", opacity: 0.125 * dryFactor },
  ];

  const honeyR = lvl >= 2 ? innerR * (HONEY_RADIUS_FRACS[lvl] ?? 0) : 0;
  const honeyPts = lvl >= 2 ? hexVertices(cx, cy, honeyR) : null;
  const poolOpacity = Math.min(0.95, 0.74 + lvl * 0.03);
  const subDepthScale = Math.max(0.45, 1.08 - lvl * 0.085);
  const subMidTone = mixSvgColor(activeCells.honeyEdge, "#241103", 0.35);
  const subShadeTone = mixSvgColor(activeCells.honeyEdge, "#1A0B02", 0.42);

  return (
    <g className="pointer-events-none" aria-hidden="true">
      {/* 1. Always-visible 3D concave hexagonal cup: 6 receding wax walls (fading smoothly under honey) */}
      {wallFacets.map((facet, k) => {
        const next = (k + 1) % 6;
        return (
          <path
            key={`wall-${k}`}
            d={quadPath(outerPts[k]!, outerPts[next]!, floorPts[next]!, floorPts[k]!)}
            fill={facet.fill}
            fillOpacity={facet.opacity}
          />
        );
      })}

      {/* Dark recessed empty wax pocket (dominant at lvl 0, fades away under luminous honey) */}
      <path d={hexPath(cx, cy, innerR, 0)} fill={`url(#${svgUid}-wax-depth)`} opacity={0.58 * dryFactor} />
      <path
        d={hexPath(cx, cy, floorR, 0)}
        fill="#140D05"
        fillOpacity={0.34 * dryFactor}
        stroke="rgba(235, 196, 128, 0.14)"
        strokeOpacity={dryFactor}
        strokeWidth={0.75}
      />

      {/* Recessed inner corner creases (subtle, fades cleanly under honey) */}
      {outerPts.map((op, k) => {
        const fp = floorPts[k]!;
        const stroke =
          k === 0 || k === 1
            ? "rgba(232, 190, 115, 0.12)"
            : "rgba(170, 136, 80, 0.08)";
        return (
          <line
            key={`ridge-${k}`}
            x1={op[0].toFixed(1)}
            y1={op[1].toFixed(1)}
            x2={fp[0].toFixed(1)}
            y2={fp[1].toFixed(1)}
            stroke={stroke}
            strokeOpacity={dryFactor}
            strokeWidth={0.8}
          />
        );
      })}

      {/* 2. Level 1: glowing golden nectar pool in the deepest center + tiny corner droplets */}
      {lvl === 1 && (
        <g>
          <path
            d={hexPath(cx, cy, floorR * 1.06, 0)}
            fill={`url(#${svgUid}-honey-glaze)`}
            fillOpacity={0.82}
          />
          {floorPts.map((fp, k) => {
            const bead = lerpPt(fp, outerPts[k]!, 0.08);
            const dropR = Math.max(1.4, innerR * 0.03);
            const lit = k === 0 || k === 1;
            return (
              <circle
                key={`bead-${k}`}
                cx={bead[0].toFixed(1)}
                cy={bead[1].toFixed(1)}
                r={dropR.toFixed(1)}
                fill={lit ? honeyBright : honeyDeep}
                fillOpacity={lit ? 0.65 : 0.45}
              />
            );
          })}
        </g>
      )}

      {/* 3. Levels 2..7: luminous honey deepest/richest in center, recessed shadow hugging the outer walls */}
      {lvl >= 2 && honeyPts && (
        <g>
          <path
            d={hexPath(cx, cy, honeyR, 0)}
            fill={`url(#${svgUid}-${lvl >= 7 ? "honey-well-full" : "honey-well"})`}
            fillOpacity={poolOpacity}
          />

          {/* Balanced subtle translucent wall depth across all 6 submerged inner facets */}
          {[0, 1, 2, 3, 4, 5].map((k) => {
            const next = (k + 1) % 6;
            const isLit = k === 0 || k === 1;
            const isMid = k === 2 || k === 5;
            const fill = isLit ? honeyBright : isMid ? subMidTone : subShadeTone;
            const opacity = Number(((isLit ? 0.125 : isMid ? 0.145 : 0.165) * subDepthScale).toFixed(3));
            return (
              <path
                key={`sub-facet-${k}`}
                d={quadPath(honeyPts[k]!, honeyPts[next]!, floorPts[next]!, floorPts[k]!)}
                fill={fill}
                fillOpacity={opacity}
              />
            );
          })}

          {/* Subtle translucent submerged hex floor outline & inner corner creases */}
          <path
            d={hexPath(cx, cy, floorR, 0)}
            fill="none"
            stroke={honeyDeep}
            strokeOpacity={Number((0.14 * subDepthScale).toFixed(3))}
            strokeWidth={0.75}
          />
          {honeyPts.map((hp, k) => {
            const fp = floorPts[k]!;
            return (
              <line
                key={`sub-ridge-${k}`}
                x1={hp[0].toFixed(1)}
                y1={hp[1].toFixed(1)}
                x2={fp[0].toFixed(1)}
                y2={fp[1].toFixed(1)}
                stroke={k === 0 || k === 1 ? honeyBright : honeyDeep}
                strokeOpacity={Number((0.125 * subDepthScale).toFixed(3))}
                strokeWidth={0.75}
              />
            );
          })}

          {/* Concave inset rim shadow pulling the liquid bowl inward symmetrically */}
          <path
            d={hexPath(cx, cy, honeyR, 0)}
            fill={`url(#${svgUid}-honey-inset-shadow)`}
          />

          {/* Subtle wet curved gloss highlight hugging only the sunlit lower-right inner meniscus */}
          {[0, 1].map((k) => {
            const p0 = lerpPt(honeyPts[k]!, [cx, cy], 0.05);
            const p1 = lerpPt(honeyPts[(k + 1) % 6]!, [cx, cy], 0.05);
            const mid = lerpPt(p0, p1, 0.5);
            const seg = `M${lerpPt(p0, mid, 0.18)[0].toFixed(1)} ${lerpPt(p0, mid, 0.18)[1].toFixed(1)} L${lerpPt(mid, p1, 0.82)[0].toFixed(1)} ${lerpPt(mid, p1, 0.82)[1].toFixed(1)}`;
            return (
              <path
                key={`gloss-${k}`}
                d={seg}
                fill="none"
                stroke={k === 0 ? honeySpec : honeyBright}
                strokeOpacity={lvl >= 5 ? 0.32 : 0.20}
                strokeWidth={k === 0 ? 1.05 : 0.8}
                strokeLinecap="round"
              />
            );
          })}
        </g>
      )}

      {/* 4. Subtle contrast scrims when brimming honey approaches the top/bottom labels */}
      {lvl >= 6 && !isQueen && (
        <rect
          x={(cx - innerR).toFixed(1)}
          y={(cy - halfH).toFixed(1)}
          width={(innerR * 2).toFixed(1)}
          height={(halfH * 0.78).toFixed(1)}
          fill={`url(#${svgUid}-title-scrim)`}
        />
      )}
      {lvl >= 6 && isQueen && (
        <rect
          x={(cx - innerR).toFixed(1)}
          y={(cy + halfH * 0.2).toFixed(1)}
          width={(innerR * 2).toFixed(1)}
          height={(halfH * 0.8).toFixed(1)}
          fill={`url(#${svgUid}-queen-bottom-scrim)`}
        />
      )}
    </g>
  );
});

function viscousDripPaths(
  x: number,
  y: number,
  halfBaseW: number,
  neckW: number,
  bulbW: number,
  len: number,
) {
  const yNeck = y + len * 0.44;
  const yBulb = y + len * 0.78;
  const yTip = y + len;
  const body =
    `M${(x - halfBaseW).toFixed(1)} ${y.toFixed(1)} ` +
    `L${(x + halfBaseW).toFixed(1)} ${y.toFixed(1)} ` +
    `C${(x + halfBaseW * 0.55).toFixed(1)} ${(y + len * 0.18).toFixed(1)} ${(x + neckW).toFixed(1)} ${(yNeck - len * 0.08).toFixed(1)} ${(x + neckW).toFixed(1)} ${yNeck.toFixed(1)} ` +
    `C${(x + neckW).toFixed(1)} ${(yNeck + len * 0.14).toFixed(1)} ${(x + bulbW).toFixed(1)} ${(yBulb - len * 0.12).toFixed(1)} ${(x + bulbW).toFixed(1)} ${yBulb.toFixed(1)} ` +
    `C${(x + bulbW).toFixed(1)} ${(yTip + 0.1).toFixed(1)} ${(x + bulbW * 0.48).toFixed(1)} ${yTip.toFixed(1)} ${x.toFixed(1)} ${yTip.toFixed(1)} ` +
    `C${(x - bulbW * 0.48).toFixed(1)} ${yTip.toFixed(1)} ${(x - bulbW).toFixed(1)} ${(yTip + 0.1).toFixed(1)} ${(x - bulbW).toFixed(1)} ${yBulb.toFixed(1)} ` +
    `C${(x - bulbW).toFixed(1)} ${(yBulb - len * 0.12).toFixed(1)} ${(x - neckW).toFixed(1)} ${(yNeck + len * 0.14).toFixed(1)} ${(x - neckW).toFixed(1)} ${yNeck.toFixed(1)} ` +
    `C${(x - neckW).toFixed(1)} ${(yNeck - len * 0.08).toFixed(1)} ${(x - halfBaseW * 0.55).toFixed(1)} ${(y + len * 0.18).toFixed(1)} ${(x - halfBaseW).toFixed(1)} ${y.toFixed(1)} Z`;
  return {
    body,
    glintX: x - bulbW * 0.34,
    glintY: yBulb - bulbW * 0.16,
    glintRx: Math.max(0.65, bulbW * 0.27),
    glintRy: Math.max(1.1, bulbW * 0.52),
    neckLine: `M${(x - neckW * 0.42).toFixed(1)} ${(y + len * 0.22).toFixed(1)} L${(x - neckW * 0.48).toFixed(1)} ${(yNeck + len * 0.08).toFixed(1)}`,
  };
}

function seamRunGeometry(
  start: Pt2D,
  dirX: number,
  dirY: number,
  len: number,
  baseHalfW: number,
  bulbR: number,
) {
  const px = -dirY;
  const py = dirX;
  const neckW = bulbR * 0.48;
  const pMidX = start[0] + dirX * len * 0.52;
  const pMidY = start[1] + dirY * len * 0.52;
  const pEndX = start[0] + dirX * len;
  const pEndY = start[1] + dirY * len;

  const sL = [start[0] + px * baseHalfW, start[1] + py * baseHalfW] as const;
  const sR = [start[0] - px * baseHalfW, start[1] - py * baseHalfW] as const;
  const mL = [pMidX + px * neckW, pMidY + py * neckW] as const;
  const mR = [pMidX - px * neckW, pMidY - py * neckW] as const;
  const bL = [pEndX + px * bulbR, pEndY + py * bulbR] as const;
  const bR = [pEndX - px * bulbR, pEndY - py * bulbR] as const;
  const tip = [pEndX + dirX * bulbR * 1.15, pEndY + dirY * bulbR * 1.15] as const;

  const path =
    `M${sL[0].toFixed(1)} ${sL[1].toFixed(1)} ` +
    `C${mL[0].toFixed(1)} ${mL[1].toFixed(1)} ${bL[0].toFixed(1)} ${bL[1].toFixed(1)} ${tip[0].toFixed(1)} ${tip[1].toFixed(1)} ` +
    `C${bR[0].toFixed(1)} ${bR[1].toFixed(1)} ${mR[0].toFixed(1)} ${mR[1].toFixed(1)} ${sR[0].toFixed(1)} ${sR[1].toFixed(1)} Z`;

  return {
    path,
    glintX: pEndX - px * bulbR * 0.25,
    glintY: pEndY - py * bulbR * 0.25,
    glintR: Math.max(0.6, bulbR * 0.32),
  };
}

function buildWavyBottomHoneyLipPath(v2: Pt2D, v1: Pt2D, u: number, r1: number, r2: number, r3: number): string {
  const anchors: Array<{ pt: Pt2D; dy: number }> = [
    { pt: v2, dy: 0 },
    { pt: lerpPt(v2, v1, 0.24), dy: (2.6 + r1 * 0.4) * u },
    { pt: lerpPt(v2, v1, 0.37), dy: 1.5 * u },
    { pt: lerpPt(v2, v1, 0.5), dy: (3.2 + r2 * 0.4) * u },
    { pt: lerpPt(v2, v1, 0.63), dy: 1.5 * u },
    { pt: lerpPt(v2, v1, 0.76), dy: (2.6 + r3 * 0.4) * u },
    { pt: v1, dy: 0 },
  ];
  let d = `M${anchors[0]!.pt[0].toFixed(1)} ${anchors[0]!.pt[1].toFixed(1)}`;
  for (let i = 0; i < anchors.length - 1; i += 1) {
    const a = anchors[i]!;
    const b = anchors[i + 1]!;
    const ax = a.pt[0];
    const ay = a.pt[1] + a.dy;
    const bx = b.pt[0];
    const by = b.pt[1] + b.dy;
    const c1x = ax + (bx - ax) * 0.45;
    const c2x = ax + (bx - ax) * 0.55;
    d += ` C${c1x.toFixed(1)} ${ay.toFixed(1)} ${c2x.toFixed(1)} ${by.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;
  }
  const topY = v1[1] - 0.8 * u;
  return `${d} L${v1[0].toFixed(1)} ${topY.toFixed(1)} L${v2[0].toFixed(1)} ${topY.toFixed(1)} Z`;
}

/**
 * Symmetric Perimeter + Gravity Honey Overflow rendered in a dedicated overlay layer on brimming (`Lvl 7`) cells:
 * honey spreads evenly around all 6 Voronoi inter-cell grooves (`v0..v5`), wicks outward into upper/side seams,
 * streams farthest down gravity-fed lower seams (`60°` & `120°`), and hangs in 3 balanced bottom teardrops.
 */
const HoneyOverflowDrips = memo(function HoneyOverflowDrips({
  svgUid,
  cx,
  cy,
  R,
  gap = 6,
  seed = "cell",
  activeCells = GOLDEN_HONEYCOMB_SKIN.activeCells,
  layer = "both",
}: {
  svgUid: string;
  cx: number;
  cy: number;
  R: number;
  gap?: number;
  seed?: string;
  activeCells?: HiveSkinActiveCells;
  layer?: "static" | "drops" | "both";
}) {
  if (R < 52) return null;
  const rand = makeSeededRand(`overflow:${seed}`);
  const dripStroke = activeCells.honeyDripStops[0];
  const dripSheen = activeCells.centerGlow;
  const u = Math.min(1.26, Math.max(0.62, R / 94));
  const trenchR = R + gap * 0.5;
  const verts = hexVertices(cx, cy, trenchR);
  const v0 = verts[0]!; // 0° right
  const v1 = verts[1]!; // 60° lower-right triple junction
  const v2 = verts[2]!; // 120° lower-left triple junction
  const v3 = verts[3]!; // 180° left
  const v4 = verts[4]!; // 240° upper-left triple junction
  const v5 = verts[5]!; // 300° upper-right triple junction

  const flankL = lerpPt(v3, v4, 0.52);
  const flankR = lerpPt(v0, v5, 0.52);
  const overflowArc =
    `M${flankL[0].toFixed(1)} ${flankL[1].toFixed(1)} ` +
    `L${v3[0].toFixed(1)} ${v3[1].toFixed(1)} ` +
    `L${v2[0].toFixed(1)} ${v2[1].toFixed(1)} ` +
    `L${v1[0].toFixed(1)} ${v1[1].toFixed(1)} ` +
    `L${v0[0].toFixed(1)} ${v0[1].toFixed(1)} ` +
    `L${flankR[0].toFixed(1)} ${flankR[1].toFixed(1)}`;

  // Symmetric outward inter-cell seam spreads (capillary upper -> horizontal sides -> gravity downward)
  const upperWickL = seamRunGeometry(v4, -0.5, -HEX_K, R * 0.09, 1.45 * u, 1.2 * u);
  const upperWickR = seamRunGeometry(v5, 0.5, -HEX_K, R * 0.09, 1.45 * u, 1.2 * u);

  const jitterA = (rand() - 0.5) * 0.02;
  const sideLen = R * (0.2 + jitterA);
  const sideSeamL = seamRunGeometry(v3, -1, 0, sideLen, 2.0 * u, 1.85 * u);
  const sideSeamR = seamRunGeometry(v0, 1, 0, sideLen, 2.0 * u, 1.85 * u);

  const jitterB = (rand() - 0.5) * 0.025;
  const downLen = R * (0.3 + jitterB);
  const downSeamL = seamRunGeometry(v2, -0.5, HEX_K, downLen, 2.45 * u, 2.3 * u);
  const downSeamR = seamRunGeometry(v1, 0.5, HEX_K, downLen, 2.45 * u, 2.3 * u);

  const waveLipPath = buildWavyBottomHoneyLipPath(v2, v1, u, rand(), rand(), rand());

  const pLeft = lerpPt(v2, v1, 0.24);
  const pMid = lerpPt(v2, v1, 0.5);
  const pRight = lerpPt(v2, v1, 0.76);
  const flankLenBase = 7.8 + rand() * 0.6;
  const drips = [
    {
      ...viscousDripPaths(
        pLeft[0],
        pLeft[1] + 0.8 * u,
        3.4 * u,
        1.18 * u,
        2.15 * u,
        (flankLenBase + rand() * 0.4) * u,
      ),
      cls: "hive-drip-alt",
    },
    {
      ...viscousDripPaths(
        pMid[0],
        pMid[1] + 0.8 * u,
        4.2 * u,
        1.45 * u,
        2.65 * u,
        (10.8 + rand() * 1.4) * u,
      ),
      cls: "hive-drip",
    },
    {
      ...viscousDripPaths(
        pRight[0],
        pRight[1] + 0.8 * u,
        3.4 * u,
        1.18 * u,
        2.15 * u,
        (flankLenBase + rand() * 0.4) * u,
      ),
      cls: "hive-drip-alt",
    },
  ];

  const mainSeams = [sideSeamL, sideSeamR, downSeamL, downSeamR];
  const renderStatic = layer !== "drops";
  const renderDrops = layer !== "static";

  return (
    <g className="pointer-events-none" aria-hidden="true">
      {renderStatic && (
        <>
          {/* Subtle continuous honey glaze around the entire hex groove */}
          <path
            d={hexPath(cx, cy, trenchR, 0)}
            fill="none"
            stroke={dripStroke}
            strokeOpacity={0.62}
            strokeWidth={(2.2 * u).toFixed(1)}
            strokeLinejoin="round"
          />
          <path
            d={hexPath(cx, cy, trenchR, 0)}
            fill="none"
            stroke={`url(#${svgUid}-drip-gold)`}
            strokeOpacity={0.82}
            strokeWidth={(1.45 * u).toFixed(1)}
            strokeLinejoin="round"
          />

          {/* Richer symmetric overflow pool wrapping flanks & bottom groove */}
          <path
            d={overflowArc}
            fill="none"
            stroke={dripStroke}
            strokeOpacity={0.78}
            strokeWidth={(4.0 * u).toFixed(1)}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={overflowArc}
            fill="none"
            stroke={`url(#${svgUid}-drip-gold)`}
            strokeWidth={(2.65 * u).toFixed(1)}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Subtle upper capillary wicks into adjacent seams */}
          <g opacity={0.76}>
            {[upperWickL, upperWickR].map((run, idx) => (
              <path
                key={`upper-wick-${idx}`}
                d={run.path}
                fill={`url(#${svgUid}-drip-gold)`}
                stroke={dripStroke}
                strokeOpacity={0.65}
                strokeWidth={0.65}
                strokeLinejoin="round"
              />
            ))}
          </g>

          {/* Continuous wavy molten bottom lip */}
          <path
            d={waveLipPath}
            fill={`url(#${svgUid}-drip-gold)`}
            stroke={dripStroke}
            strokeOpacity={0.55}
            strokeWidth={0.7}
            strokeLinejoin="round"
          />

          {/* Symmetric side & gravity-fed downward seam streams */}
          {mainSeams.map((run, idx) => (
            <g key={`seam-run-${idx}`}>
              <path
                d={run.path}
                fill={`url(#${svgUid}-drip-gold)`}
                stroke={dripStroke}
                strokeOpacity={0.7}
                strokeWidth={0.7}
                strokeLinejoin="round"
              />
              <circle
                cx={run.glintX.toFixed(1)}
                cy={run.glintY.toFixed(1)}
                r={run.glintR.toFixed(1)}
                fill={dripSheen}
                fillOpacity={0.54}
              />
            </g>
          ))}
        </>
      )}

      {/* 3 balanced gravity teardrops */}
      {renderDrops &&
        drips.map((d, idx) => (
          <g key={`drip-${idx}`} className={d.cls}>
            <path
              d={d.body}
              fill={`url(#${svgUid}-drip-gold)`}
              stroke={dripStroke}
              strokeOpacity={0.68}
              strokeWidth={0.72}
              strokeLinejoin="round"
            />
            <path
              d={d.neckLine}
              fill="none"
              stroke={dripSheen}
              strokeOpacity={0.4}
              strokeWidth={(0.65 * u).toFixed(1)}
              strokeLinecap="round"
            />
            <ellipse
              cx={d.glintX.toFixed(1)}
              cy={d.glintY.toFixed(1)}
              rx={d.glintRx.toFixed(1)}
              ry={d.glintRy.toFixed(1)}
              fill={dripSheen}
              fillOpacity={0.64}
            />
          </g>
        ))}
    </g>
  );
});

/** Molten honey seam bridge visually welding two adjacent glued cells of the same group. */
function gluedBridgeGeometry(bridge: GluedBridge, R: number, gap: number) {
  const dx = bridge.x2 - bridge.x1;
  const dy = bridge.y2 - bridge.y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const tx = -uy;
  const ty = ux;
  const mx = (bridge.x1 + bridge.x2) / 2;
  const my = (bridge.y1 + bridge.y2) / 2;
  const halfSpan = gap * 0.55 + Math.max(4.5, R * 0.08);
  const halfFace = R * 0.41;

  const p1x = mx - ux * halfSpan - tx * halfFace;
  const p1y = my - uy * halfSpan - ty * halfFace;
  const p2x = mx + ux * halfSpan - tx * halfFace;
  const p2y = my + uy * halfSpan - ty * halfFace;
  const p3x = mx + ux * halfSpan + tx * halfFace;
  const p3y = my + uy * halfSpan + ty * halfFace;
  const p4x = mx - ux * halfSpan + tx * halfFace;
  const p4y = my - uy * halfSpan + ty * halfFace;

  const poly = `M${p1x.toFixed(1)} ${p1y.toFixed(1)} L${p2x.toFixed(1)} ${p2y.toFixed(1)} L${p3x.toFixed(1)} ${p3y.toFixed(1)} L${p4x.toFixed(1)} ${p4y.toFixed(1)} Z`;
  const seamLine = `M${(mx - tx * halfFace * 0.92).toFixed(1)} ${(my - ty * halfFace * 0.92).toFixed(1)} L${(mx + tx * halfFace * 0.92).toFixed(1)} ${(my + ty * halfFace * 0.92).toFixed(1)}`;
  const tieA = `M${(mx - ux * halfSpan * 0.85 - tx * halfFace * 0.46).toFixed(1)} ${(my - uy * halfSpan * 0.85 - ty * halfFace * 0.46).toFixed(1)} L${(mx + ux * halfSpan * 0.85 - tx * halfFace * 0.46).toFixed(1)} ${(my + uy * halfSpan * 0.85 - ty * halfFace * 0.46).toFixed(1)}`;
  const tieB = `M${(mx - ux * halfSpan * 0.85 + tx * halfFace * 0.46).toFixed(1)} ${(my - uy * halfSpan * 0.85 + ty * halfFace * 0.46).toFixed(1)} L${(mx + ux * halfSpan * 0.85 + tx * halfFace * 0.46).toFixed(1)} ${(my + uy * halfSpan * 0.85 + ty * halfFace * 0.46).toFixed(1)}`;
  return { poly, seamLine, tieA, tieB };
}

function toneFillId(uid: string, tone: HiveCellTone, selected: boolean): string {
  if (selected) return `url(#${uid}-cell-sel)`;
  return `url(#${uid}-cell-${tone})`;
}

function toneProgressStroke(tone: HiveCellTone, full: boolean, _cellAccent?: string): string {
  if (tone === "bad") return "#F87171";
  if (full) return "#FDE047";
  return "#F59E0B";
}

function tonePillColors(tone: HiveCellTone, full: boolean): { bg: string; stroke: string; text: string } {
  if (tone === "bad") {
    return { bg: "rgba(127, 29, 29, 0.72)", stroke: "rgba(248, 113, 113, 0.55)", text: "#FECACA" };
  }
  if (full) {
    return { bg: "rgba(92, 48, 10, 0.78)", stroke: "rgba(251, 191, 36, 0.62)", text: "#FEF08A" };
  }
  if (tone === "busy") {
    return { bg: "rgba(120, 53, 15, 0.78)", stroke: "rgba(251, 191, 36, 0.65)", text: "#FEF08A" };
  }
  if (tone === "warn") {
    return { bg: "rgba(113, 63, 18, 0.74)", stroke: "rgba(245, 158, 11, 0.55)", text: "#FDE68A" };
  }
  return { bg: "rgba(28, 19, 8, 0.75)", stroke: "rgba(217, 119, 6, 0.35)", text: "#E7D5B4" };
}

let lastMeasuredHiveViewportWidth = 680;

export function HexHiveMap({
  data,
  selectedAgent,
  onSelectAgent,
  providersById,
  onOpenSubthread,
  sourceFilter = "all",
  onSourceFilterChange,
  showSourceFilter = false,
  showArchivedCells = false,
  archivedCount = 0,
  onToggleArchivedCells,
}: {
  data: SwarmBoardSnapshot;
  selectedAgent: string | null;
  onSelectAgent: (agent: string | null) => void;
  providersById?: ReadonlyMap<string, HarnessProviderMeta>;
  onOpenSubthread?: (bbThreadId: string) => void;
  sourceFilter?: "all" | "swarm" | "bb-thread";
  onSourceFilterChange?: (next: "all" | "swarm" | "bb-thread") => void;
  showSourceFilter?: boolean;
  showArchivedCells?: boolean;
  archivedCount?: number;
  onToggleArchivedCells?: () => void;
}) {
  const rawUid = useId();
  const svgUid = useMemo(() => `hv-${rawUid.replace(/[^a-zA-Z0-9_-]/g, "")}`, [rawUid]);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pendingFocusCellRef = useRef<string | null>(null);
  const panStateRef = useRef<{
    active: boolean;
    moved: boolean;
    x0: number;
    y0: number;
    sl: number;
    st: number;
  } | null>(null);

  const [containerWidth, setContainerWidth] = useState(() => lastMeasuredHiveViewportWidth);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [hoveredGroupId, setHoveredGroupId] = useState<string | null>(null);
  const [hoveredBeeName, setHoveredBeeName] = useState<string | null>(null);
  const [zoomScale, setZoomScale] = useState(1);
  const [calmMode, setCalmMode] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [visualSettings, setVisualSettings] = useState<HiveVisualSettings>(() =>
    loadHiveVisualSettings(),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);

  const handleVisualSettingsChange = (next: HiveVisualSettings) => {
    setVisualSettings(next);
    saveHiveVisualSettings(next);
  };

  const handleResetVisualSettings = () => {
    const reset: HiveVisualSettings = {
      ...DEFAULT_HIVE_VISUAL_SETTINGS,
      customSkins: visualSettings.customSkins,
    };
    setVisualSettings(reset);
    saveHiveVisualSettings(reset);
  };

  const effectiveSkin = useMemo(
    () => resolveEffectiveHiveSkin(visualSettings),
    [visualSettings],
  );
  const visualCssVars = useMemo(
    () => hiveVisualCssVars(visualSettings, effectiveSkin),
    [visualSettings, effectiveSkin],
  );
  const hasCustomAppearance =
    visualSettings.skinId !== DEFAULT_HIVE_VISUAL_SETTINGS.skinId ||
    visualSettings.backgroundHueShift !== 0 ||
    visualSettings.emptyCellTint !== null ||
    visualSettings.emptyCellBrightness !== 1 ||
    visualSettings.activeCellTint !== null ||
    visualSettings.activeCellBrightness !== 1 ||
    visualSettings.beeBrightness !== 1 ||
    visualSettings.beeSaturation !== 1 ||
    visualSettings.animationIntensity !== 1 ||
    visualSettings.particleIntensity !== 1;
  const animSettingOff = visualSettings.animationIntensity <= 0;
  const ambientPaused = calmMode || animSettingOff;
  const animSpeedFactor = Math.max(0.1, visualSettings.animationIntensity);
  const showParticles = visualSettings.particleIntensity > 0;
  const hasCustomBeeFilter =
    Math.abs(visualSettings.beeBrightness * effectiveSkin.bees.defaultBrightness - 1) > 0.01 ||
    Math.abs(visualSettings.beeSaturation * effectiveSkin.bees.defaultSaturation - 1) > 0.01 ||
    Math.abs(effectiveSkin.bees.defaultHueShift) > 0.5;
  const waxRimColor = mixSvgColor(effectiveSkin.activeCells.honeyMid, effectiveSkin.activeCells.centerGlow, 0.34);
  const activeBevelHighlight = mixSvgColor(effectiveSkin.activeCells.centerGlow, "#FFFBEB", 0.45);
  const activeTextureStroke = mixSvgColor(effectiveSkin.activeCells.honeyMid, effectiveSkin.activeCells.centerGlow, 0.25);

  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    let rafId: number | null = null;
    const applyWidth = () => {
      const w = Math.floor(el.clientWidth);
      if (w >= 120) {
        lastMeasuredHiveViewportWidth = w;
        setContainerWidth((prev) => (Math.abs(prev - w) >= 2 ? w : prev));
      }
    };
    applyWidth();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        applyWidth();
      });
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && selectedGroupId) {
        setSelectedGroupId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedGroupId]);

  const digests = useMemo(() => buildMemberDigests(data), [data]);
  const cells = useMemo(
    () => buildHiveCells(data, { hideArchivedUnplanned: !showArchivedCells }),
    [data, showArchivedCells],
  );
  const coordinator = useMemo(
    () =>
      data.members.find((m) => m.role === "coordinator") ??
      data.members.find((m) => m.name === "coordinator") ??
      null,
    [data.members],
  );
  const visibleMembers = useMemo(() => {
    const names = new Set<string>();
    if (coordinator) names.add(coordinator.name);
    for (const c of cells) {
      for (const b of c.bees) names.add(b.name);
    }
    return data.members.filter((m) => names.has(m.name));
  }, [cells, coordinator, data.members]);

  const layout = useMemo(
    () =>
      computeHiveLayout({
        cells,
        coordinator,
        containerWidth,
        zoomScale,
      }),
    [cells, coordinator, containerWidth, zoomScale],
  );

  const links = useMemo(
    () => computeHiveLinks(data, layout.bees),
    [data, layout.bees],
  );

  const stats = useMemo(() => {
    let working = 0;
    let thinking = 0;
    let waiting = 0;
    let done = 0;
    let errors = 0;
    for (const m of visibleMembers) {
      if (m.lastError && !m.killed) errors += 1;
      const st = resolveBeeState(m);
      if (st === "working") working += 1;
      else if (st === "thinking") thinking += 1;
      else if (st === "waiting") waiting += 1;
      else done += 1;
    }
    const totalTasks = cells.reduce((acc, c) => acc + c.total, 0);
    const doneTasks = cells.reduce((acc, c) => acc + c.done, 0);
    return { working, thinking, waiting, done, errors, totalTasks, doneTasks };
  }, [visibleMembers, cells]);

  const selectedGroupParts = useMemo(
    () => (selectedGroupId ? cells.filter((c) => c.groupId === selectedGroupId) : []),
    [cells, selectedGroupId],
  );
  const selectedGroupSummary = useMemo(() => {
    if (selectedGroupParts.length === 0) return null;
    const first = selectedGroupParts[0]!;
    const allBees = selectedGroupParts.flatMap((c) => c.bees);
    const total = selectedGroupParts.reduce((acc, c) => acc + c.total, 0);
    const done = selectedGroupParts.reduce((acc, c) => acc + c.done, 0);
    const avgRatio =
      selectedGroupParts.reduce((acc, c) => acc + c.honey.ratio, 0) / selectedGroupParts.length;
    const maxLevel = selectedGroupParts.reduce((acc, c) => Math.max(acc, c.honey.level), 0);
    const mergedHoney: HiveCellHoney = {
      ratio: Number(avgRatio.toFixed(3)),
      level: maxLevel as HiveCellHoney["level"],
      stageLabel: first.honey.stageLabel,
      sharePct: selectedGroupParts.reduce((acc, c) => acc + c.honey.sharePct, 0),
      workUnits: selectedGroupParts.reduce((acc, c) => acc + c.honey.workUnits, 0),
      toolCalls: selectedGroupParts.reduce((acc, c) => acc + c.honey.toolCalls, 0),
      steps: selectedGroupParts.reduce((acc, c) => acc + c.honey.steps, 0),
      tokens: selectedGroupParts.reduce((acc, c) => acc + c.honey.tokens, 0),
      posts: selectedGroupParts.reduce((acc, c) => acc + c.honey.posts, 0),
      peerRequests: selectedGroupParts.reduce((acc, c) => acc + c.honey.peerRequests, 0),
      doneTasks: selectedGroupParts.reduce((acc, c) => acc + c.honey.doneTasks, 0),
    };
    return {
      groupId: first.groupId,
      title: first.title,
      goal: first.goal,
      accent: first.cellAccent,
      partCount: selectedGroupParts.length,
      bees: allBees,
      total,
      done,
      honey: mergedHoney,
    };
  }, [selectedGroupParts]);
  const canPan = layout.stageW > containerWidth + 8;

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const focusId = pendingFocusCellRef.current;
    if (focusId) {
      pendingFocusCellRef.current = null;
      const target = layout.cells.find((c) => c.cell.id === focusId);
      if (target) {
        const left = Math.max(0, target.cx - el.clientWidth / 2);
        const top = Math.max(0, target.cy - el.clientHeight / 2);
        el.scrollTo({ left, top, behavior: "smooth" });
        return;
      }
    }
    // Keep the hive centered horizontally when resizing the panel or zooming
    const maxScrollX = el.scrollWidth - el.clientWidth;
    if (maxScrollX > 4) {
      el.scrollLeft = Math.round(maxScrollX / 2);
    } else if (el.scrollLeft !== 0) {
      el.scrollLeft = 0;
    }
  }, [layout.stageW, layout.R, containerWidth]);

  const handleWheel: React.WheelEventHandler<HTMLDivElement> = (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * 0.0025);
    setZoomScale((z) => Math.max(0.75, Math.min(layout.zmax, Number((z * factor).toFixed(2)))));
  };

  const handlePointerDown: React.PointerEventHandler<HTMLDivElement> = (e) => {
    if (e.button !== 0 || !canPan) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button")) return;
    const el = viewportRef.current;
    if (!el) return;
    panStateRef.current = {
      active: true,
      moved: false,
      x0: e.clientX,
      y0: e.clientY,
      sl: el.scrollLeft,
      st: el.scrollTop,
    };
  };

  const handlePointerMove: React.PointerEventHandler<HTMLDivElement> = (e) => {
    const pan = panStateRef.current;
    const el = viewportRef.current;
    if (!pan?.active || !el) return;
    const dx = e.clientX - pan.x0;
    const dy = e.clientY - pan.y0;
    if (!pan.moved && Math.hypot(dx, dy) < 5) return;
    pan.moved = true;
    setIsPanning(true);
    el.scrollLeft = pan.sl - dx;
    el.scrollTop = pan.st - dy;
  };

  const handlePointerUp = () => {
    if (panStateRef.current) {
      panStateRef.current.active = false;
    }
    if (isPanning) {
      window.setTimeout(() => setIsPanning(false), 30);
    }
  };

  const { R, stageW, stageH, ox, oy, mode } = layout;
  const coordProgress = stats.totalTasks > 0 ? Math.min(1, stats.doneTasks / stats.totalTasks) : 0;
  const coordState = coordinator ? resolveBeeState(coordinator) : "waiting";
  const hiveActive =
    stats.working > 0 ||
    stats.thinking > 0 ||
    coordState === "working" ||
    coordState === "thinking";
  const zoomPct = Math.round(zoomScale * 100);

  return (
    <section
      className={`swarm-hive-root min-w-0 w-full space-y-2 ${calmMode ? "swarm-hive-calm" : ""}`}
      style={visualCssVars as CSSProperties}
      data-hive-pattern={effectiveSkin.surfacePattern}
      data-particle-style={effectiveSkin.particles.style}
      data-anim-off={visualSettings.animationIntensity <= 0 ? "true" : undefined}
      data-particles-off={visualSettings.particleIntensity <= 0 ? "true" : undefined}
      data-custom-bee-filter={hasCustomBeeFilter ? "true" : undefined}
    >
      {/* Top Hive Control & Telemetry Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
            <span
              className={`relative h-2 w-2 rounded-full ${
                stats.errors > 0
                  ? "bg-red-500 hive-status-ping"
                  : hiveActive
                    ? "bg-emerald-400 hive-status-ping"
                    : "bg-amber-400"
              }`}
            />
            <span>
              {effectiveSkin.id === GOLDEN_HONEYCOMB_SKIN.id ? "Golden Hive" : effectiveSkin.name}
            </span>
          </span>
          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            {stats.working > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {stats.working} working
              </span>
            )}
            {stats.thinking > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/40 bg-emerald-500/10 px-2 py-0.5 text-amber-200">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-300 bg-gradient-to-tr from-emerald-400 to-amber-300" />
                {stats.thinking} thinking
              </span>
            )}
            {stats.waiting > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/12 px-2 py-0.5 text-amber-400">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                {stats.waiting} waiting
              </span>
            )}
            {stats.done > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/20 bg-card px-2 py-0.5 text-muted-foreground">
                {stats.done} done
              </span>
            )}
            {stats.errors > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/15 px-2 py-0.5 text-red-400">
                {stats.errors} error
              </span>
            )}
            {stats.totalTasks > 0 && (
              <span className="rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 font-medium text-amber-300">
                {stats.doneTasks}/{stats.totalTasks} tasks
              </span>
            )}
            {cells.length >= 6 && (
              <span className="rounded-full border border-amber-500/20 bg-card/80 px-2 py-0.5 text-muted-foreground">
                {cells.length} cells
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {showSourceFilter && onSourceFilterChange && (
            <div className="mr-1 inline-flex items-center rounded border border-border bg-card/80 p-0.5 text-[10px]">
              {(
                [
                  ["all", "All"],
                  ["swarm", "Swarm"],
                  ["bb-thread", "Threads"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSourceFilterChange(key)}
                  className={`rounded px-1.5 py-0.5 transition-colors ${
                    sourceFilter === key
                      ? "bg-amber-500/22 font-semibold text-amber-200"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {archivedCount > 0 && onToggleArchivedCells && (
            <button
              type="button"
              onClick={onToggleArchivedCells}
              className={`rounded border px-2 py-0.5 text-[10px] transition-colors ${
                showArchivedCells
                  ? "border-amber-500/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/22"
                  : "border-border bg-card text-muted-foreground hover:border-amber-500/35 hover:bg-accent hover:text-foreground"
              }`}
              title={
                showArchivedCells
                  ? "Hide finished worker cells from previous sprints"
                  : `Show ${archivedCount} finished worker(s) from earlier sprints`
              }
            >
              {showArchivedCells ? "Hide archive" : `Archive (+${archivedCount})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => setSettingsOpen((o) => !o)}
            aria-expanded={settingsOpen}
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] transition-colors ${
              settingsOpen
                ? "border-amber-400/75 bg-amber-500/22 text-amber-100"
                : hasCustomAppearance
                  ? "border-amber-500/45 bg-amber-500/14 text-amber-200 hover:bg-amber-500/22"
                  : "border-border bg-card text-muted-foreground hover:border-amber-500/35 hover:bg-accent hover:text-foreground"
            }`}
            title="Customize hive skin, colors, bees & animation"
          >
            <svg
              viewBox="0 0 16 16"
              width="11"
              height="11"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <line x1="2.5" y1="4.5" x2="13.5" y2="4.5" />
              <circle cx="5.5" cy="4.5" r="1.5" fill="currentColor" stroke="none" />
              <line x1="2.5" y1="8" x2="13.5" y2="8" />
              <circle cx="10.5" cy="8" r="1.5" fill="currentColor" stroke="none" />
              <line x1="2.5" y1="11.5" x2="13.5" y2="11.5" />
              <circle cx="7" cy="11.5" r="1.5" fill="currentColor" stroke="none" />
            </svg>
            <span>Style</span>
          </button>
          <button
            type="button"
            onClick={() => setCalmMode((c) => !c)}
            className={`rounded border px-2 py-0.5 text-[10px] transition-colors ${
              calmMode
                ? "border-border bg-card text-muted-foreground hover:bg-accent"
                : "border-amber-500/40 bg-amber-500/12 text-amber-300 hover:bg-amber-500/20"
            }`}
            title={
              calmMode
                ? "Resume hive animations"
                : "Pause ambient & bee animations (keep live task streams active)"
            }
          >
            {calmMode ? "Calm" : "Buzzing"}
          </button>
          <button
            type="button"
            onClick={() => setZoomScale((z) => Math.max(0.75, Number((z - 0.2).toFixed(2))))}
            className="rounded border border-border bg-card px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
            title="Zoom out"
          >
            −
          </button>
          <button
            type="button"
            onClick={() => setZoomScale(1)}
            className="rounded border border-border bg-card px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
            title="Fit hive to view"
          >
            {zoomScale === 1 ? "Fit" : `${zoomPct}%`}
          </button>
          <button
            type="button"
            onClick={() =>
              setZoomScale((z) => Math.min(layout.zmax, Number((z + 0.25).toFixed(2))))
            }
            disabled={zoomScale >= layout.zmax - 0.01}
            className="rounded border border-border bg-card px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-45"
            title="Zoom in"
          >
            +
          </button>
        </div>
      </div>

      {/* Collapsible Live Appearance & Skin Studio */}
      <HiveSettingsPanel
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        settings={visualSettings}
        onChange={handleVisualSettingsChange}
        onReset={handleResetVisualSettings}
      />

      {/* Golden Honeycomb Cavern Viewport */}
      <div
        ref={viewportRef}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        className={`hive-cavern w-full min-w-0 ${
          canPan
            ? `overflow-auto ${isPanning ? "cursor-grabbing select-none" : "cursor-grab"}`
            : "overflow-x-hidden overflow-y-auto"
        }`}
      >
        <div
          className="relative mx-auto overflow-hidden"
          style={{ width: `${stageW}px`, height: `${stageH}px` }}
        >
          {/* Subtle Top Rim Sheen */}
          <div
            className="pointer-events-none absolute inset-x-0 top-0 z-10 h-3"
            style={{
              background: `linear-gradient(180deg, color-mix(in srgb, ${effectiveSkin.activeCells.spillGlow} 9%, transparent) 0%, color-mix(in srgb, ${effectiveSkin.activeCells.honeyMid} 3%, transparent) 55%, transparent 100%)`,
            }}
            aria-hidden="true"
          />

          {/* Atmospheric Floating Particle Motes */}
          {showParticles && (
            <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden="true">
              {POLLEN_SPECS.map((p, i) => (
                <span
                  key={i}
                  className="hive-pollen"
                  style={{
                    left: p.left,
                    top: p.top,
                    ["--p-sz" as string]: `${p.size}px`,
                    ["--p-dur" as string]: p.dur,
                    ["--p-del" as string]: p.del,
                    ["--p-x1" as string]: p.x1,
                    ["--p-y1" as string]: p.y1,
                    ["--p-x2" as string]: p.x2,
                    ["--p-y2" as string]: p.y2,
                    ["--p-x3" as string]: p.x3,
                    ["--p-y3" as string]: p.y3,
                    ["--p-op" as string]: p.op,
                  }}
                />
              ))}
            </div>
          )}

          {/* Static Honeycomb SVG Layer (zero animations inside -> rasterized once per layout/data change) */}
          <svg
            viewBox={`0 0 ${stageW} ${stageH}`}
            className="relative z-0 h-full w-full overflow-visible"
            style={{ contain: "layout style paint" }}
            role="img"
            aria-label="Swarm golden honeycomb hive map"
          >
            <defs>
              {/* Active chamber fills wired to effectiveSkin.activeCells */}
              <radialGradient id={`${svgUid}-queen`} cx="50%" cy="50%" r="68%">
                <stop offset="0%" stopColor={effectiveSkin.activeCells.queen[0]} />
                <stop
                  offset="62%"
                  stopColor={mixSvgColor(
                    effectiveSkin.activeCells.queen[0],
                    effectiveSkin.activeCells.queen[1],
                    0.46,
                  )}
                />
                <stop offset="100%" stopColor={effectiveSkin.activeCells.queen[1]} />
              </radialGradient>

              <radialGradient id={`${svgUid}-cell-busy`} cx="50%" cy="50%" r="68%">
                <stop offset="0%" stopColor={effectiveSkin.activeCells.busy[0]} />
                <stop
                  offset="62%"
                  stopColor={mixSvgColor(
                    effectiveSkin.activeCells.busy[0],
                    effectiveSkin.activeCells.busy[1],
                    0.46,
                  )}
                />
                <stop offset="100%" stopColor={effectiveSkin.activeCells.busy[1]} />
              </radialGradient>

              <radialGradient id={`${svgUid}-cell-warn`} cx="50%" cy="50%" r="68%">
                <stop offset="0%" stopColor={effectiveSkin.activeCells.warn[0]} />
                <stop
                  offset="62%"
                  stopColor={mixSvgColor(
                    effectiveSkin.activeCells.warn[0],
                    effectiveSkin.activeCells.warn[1],
                    0.46,
                  )}
                />
                <stop offset="100%" stopColor={effectiveSkin.activeCells.warn[1]} />
              </radialGradient>

              <radialGradient id={`${svgUid}-cell-done`} cx="50%" cy="50%" r="68%">
                <stop offset="0%" stopColor={effectiveSkin.activeCells.done[0]} />
                <stop
                  offset="62%"
                  stopColor={mixSvgColor(
                    effectiveSkin.activeCells.done[0],
                    effectiveSkin.activeCells.done[1],
                    0.46,
                  )}
                />
                <stop offset="100%" stopColor={effectiveSkin.activeCells.done[1]} />
              </radialGradient>

              <radialGradient id={`${svgUid}-cell-bad`} cx="50%" cy="50%" r="68%">
                <stop offset="0%" stopColor={effectiveSkin.activeCells.bad[0]} />
                <stop
                  offset="62%"
                  stopColor={mixSvgColor(
                    effectiveSkin.activeCells.bad[0],
                    effectiveSkin.activeCells.bad[1],
                    0.46,
                  )}
                />
                <stop offset="100%" stopColor={effectiveSkin.activeCells.bad[1]} />
              </radialGradient>

              <radialGradient id={`${svgUid}-cell-idle`} cx="50%" cy="50%" r="68%">
                <stop offset="0%" stopColor={effectiveSkin.activeCells.idle[0]} />
                <stop
                  offset="64%"
                  stopColor={mixSvgColor(
                    effectiveSkin.activeCells.idle[0],
                    effectiveSkin.activeCells.idle[1],
                    0.46,
                  )}
                />
                <stop offset="100%" stopColor={effectiveSkin.activeCells.idle[1]} />
              </radialGradient>

              <radialGradient id={`${svgUid}-cell-sel`} cx="50%" cy="50%" r="68%">
                <stop offset="0%" stopColor={effectiveSkin.activeCells.sel[0]} />
                <stop
                  offset="62%"
                  stopColor={mixSvgColor(
                    effectiveSkin.activeCells.sel[0],
                    effectiveSkin.activeCells.sel[1],
                    0.46,
                  )}
                />
                <stop offset="100%" stopColor={effectiveSkin.activeCells.sel[1]} />
              </radialGradient>

              <radialGradient id={`${svgUid}-cell-center-glow`} cx="50%" cy="54%" r="54%">
                <stop offset="0%" stopColor={effectiveSkin.activeCells.centerGlow} stopOpacity="0.24" />
                <stop offset="52%" stopColor={effectiveSkin.activeCells.spillGlow} stopOpacity="0.11" />
                <stop offset="100%" stopColor={effectiveSkin.activeCells.spillGlow} stopOpacity="0" />
              </radialGradient>

              <radialGradient id={`${svgUid}-ambient-wax`} cx="50%" cy="50%" r="64%">
                <stop offset="0%" stopColor={effectiveSkin.emptyCells.fillInner} stopOpacity="0.62" />
                <stop
                  offset="60%"
                  stopColor={mixSvgColor(
                    effectiveSkin.emptyCells.fillInner,
                    effectiveSkin.emptyCells.fillOuter,
                    0.5,
                  )}
                  stopOpacity="0.52"
                />
                <stop offset="100%" stopColor={effectiveSkin.emptyCells.fillOuter} stopOpacity="0.42" />
              </radialGradient>

              <radialGradient id={`${svgUid}-ambient-lit`} cx="50%" cy="50%" r="66%">
                <stop
                  offset="0%"
                  stopColor={mixSvgColor(
                    effectiveSkin.emptyCells.fillOuter,
                    effectiveSkin.activeCells.spillGlow,
                    0.18,
                  )}
                  stopOpacity="0.10"
                />
                <stop
                  offset="52%"
                  stopColor={mixSvgColor(
                    effectiveSkin.emptyCells.fillOuter,
                    effectiveSkin.activeCells.spillGlow,
                    0.66,
                  )}
                  stopOpacity="0.24"
                />
                <stop
                  offset="86%"
                  stopColor={mixSvgColor(
                    effectiveSkin.emptyCells.fillOuter,
                    effectiveSkin.activeCells.spillGlow,
                    0.9,
                  )}
                  stopOpacity="0.36"
                />
                <stop offset="100%" stopColor={effectiveSkin.activeCells.spillGlow} stopOpacity="0.44" />
              </radialGradient>

              <radialGradient id={`${svgUid}-wax-depth`} cx="50%" cy="50%" r="58%">
                <stop offset="0%" stopColor="#090603" stopOpacity="0.16" />
                <stop offset="60%" stopColor="#0C0905" stopOpacity="0.06" />
                <stop offset="100%" stopColor="#0C0905" stopOpacity="0" />
              </radialGradient>

              {/* Concave honey pools: deepest & richest golden core at center, receding softly into shadowed walls */}
              <radialGradient id={`${svgUid}-honey-glaze`} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor={effectiveSkin.activeCells.honeyCore} stopOpacity="0.80" />
                <stop offset="60%" stopColor={effectiveSkin.activeCells.honeyMid} stopOpacity="0.58" />
                <stop offset="100%" stopColor={effectiveSkin.activeCells.honeyEdge} stopOpacity="0.34" />
              </radialGradient>

              <radialGradient id={`${svgUid}-honey-well`} cx="50%" cy="50%" r="58%">
                <stop offset="0%" stopColor={effectiveSkin.activeCells.honeyCore} stopOpacity="0.86" />
                <stop
                  offset="44%"
                  stopColor={mixSvgColor(
                    effectiveSkin.activeCells.honeyCore,
                    effectiveSkin.activeCells.honeyMid,
                    0.45,
                  )}
                  stopOpacity="0.78"
                />
                <stop offset="74%" stopColor={effectiveSkin.activeCells.honeyMid} stopOpacity="0.66" />
                <stop offset="100%" stopColor={effectiveSkin.activeCells.honeyEdge} stopOpacity="0.52" />
              </radialGradient>

              <radialGradient id={`${svgUid}-honey-well-full`} cx="50%" cy="50%" r="58%">
                <stop offset="0%" stopColor={effectiveSkin.activeCells.honeyFullCore} stopOpacity="0.90" />
                <stop
                  offset="42%"
                  stopColor={mixSvgColor(
                    effectiveSkin.activeCells.honeyFullCore,
                    effectiveSkin.activeCells.honeyFullMid,
                    0.45,
                  )}
                  stopOpacity="0.82"
                />
                <stop offset="72%" stopColor={effectiveSkin.activeCells.honeyFullMid} stopOpacity="0.72" />
                <stop offset="100%" stopColor={effectiveSkin.activeCells.honeyFullEdge} stopOpacity="0.58" />
              </radialGradient>

              <radialGradient id={`${svgUid}-honey-inset-shadow`} cx="50%" cy="50%" r="58%">
                <stop offset="0%" stopColor="#080401" stopOpacity="0" />
                <stop offset="52%" stopColor="#080401" stopOpacity="0" />
                <stop offset="82%" stopColor="#080401" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#060201" stopOpacity="0.46" />
              </radialGradient>

              <radialGradient id={`${svgUid}-spill-warm`} cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor={effectiveSkin.activeCells.spillGlow} stopOpacity="0.48" />
                <stop
                  offset="28%"
                  stopColor={mixSvgColor(
                    effectiveSkin.activeCells.spillGlow,
                    effectiveSkin.activeCells.honeyEdge,
                    0.4,
                  )}
                  stopOpacity="0.30"
                />
                <stop offset="56%" stopColor={effectiveSkin.activeCells.honeyMid} stopOpacity="0.14" />
                <stop offset="80%" stopColor={effectiveSkin.activeCells.honeyCore} stopOpacity="0.045" />
                <stop offset="100%" stopColor={effectiveSkin.activeCells.honeyCore} stopOpacity="0" />
              </radialGradient>

              <linearGradient id={`${svgUid}-title-scrim`} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#120E09" stopOpacity="0.20" />
                <stop offset="65%" stopColor="#120E09" stopOpacity="0.07" />
                <stop offset="100%" stopColor="#120E09" stopOpacity="0" />
              </linearGradient>

              <linearGradient id={`${svgUid}-queen-bottom-scrim`} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#120E09" stopOpacity="0" />
                <stop offset="45%" stopColor="#120E09" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#120E09" stopOpacity="0.32" />
              </linearGradient>

              <linearGradient id={`${svgUid}-drip-gold`} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor={effectiveSkin.activeCells.honeyDripStops[0]} stopOpacity="0.94" />
                <stop offset="45%" stopColor={effectiveSkin.activeCells.honeyDripStops[1]} stopOpacity="0.96" />
                <stop offset="100%" stopColor={effectiveSkin.activeCells.honeyDripStops[2]} stopOpacity="0.98" />
              </linearGradient>

              <clipPath id={`${svgUid}-queen-honey-clip`}>
                <path d={hexPath(ox, oy, Math.max(10, R - 2.6), 0)} />
              </clipPath>

              {layout.cells.map((pc, idx) => (
                <clipPath key={`h-${pc.cell.id}`} id={`${svgUid}-honey-clip-${idx}`}>
                  <path d={hexPath(pc.cx, pc.cy, Math.max(10, R - 2.6), 0)} />
                </clipPath>
              ))}

              {layout.cells.map((pc, idx) => (
                <clipPath key={pc.cell.id} id={`${svgUid}-clip-${idx}`}>
                  <path d={hexPath(pc.cx, pc.cy, Math.max(12, R - 6), 0)} />
                </clipPath>
              ))}
            </defs>

            {/* Empty Open 3D Recessed Concave Raw Wax Ambient Lattice (Zero Honey Fill)
                Adjacent dark cells softly catch warm spill light cast by neighboring active chambers */}
            <g aria-hidden="true">
              {layout.ambientHexes.map((ah) => {
                const ambOuter = hexVertices(ah.cx, ah.cy, Math.max(6, R - 0.8));
                const ambFloorR = R * 0.56;
                const ambFloor = hexVertices(ah.cx, ah.cy, ambFloorR);
                // True concave inner-wall shading: upper-left walls shaded, lower-right walls subtly lit
                const shadowWalls =
                  `M${ambOuter[3]![0].toFixed(1)} ${ambOuter[3]![1].toFixed(1)} ` +
                  `L${ambOuter[4]![0].toFixed(1)} ${ambOuter[4]![1].toFixed(1)} ` +
                  `L${ambOuter[5]![0].toFixed(1)} ${ambOuter[5]![1].toFixed(1)} ` +
                  `L${ambFloor[5]![0].toFixed(1)} ${ambFloor[5]![1].toFixed(1)} ` +
                  `L${ambFloor[4]![0].toFixed(1)} ${ambFloor[4]![1].toFixed(1)} ` +
                  `L${ambFloor[3]![0].toFixed(1)} ${ambFloor[3]![1].toFixed(1)} Z`;
                const litWalls =
                  `M${ambOuter[0]![0].toFixed(1)} ${ambOuter[0]![1].toFixed(1)} ` +
                  `L${ambOuter[1]![0].toFixed(1)} ${ambOuter[1]![1].toFixed(1)} ` +
                  `L${ambOuter[2]![0].toFixed(1)} ${ambOuter[2]![1].toFixed(1)} ` +
                  `L${ambFloor[2]![0].toFixed(1)} ${ambFloor[2]![1].toFixed(1)} ` +
                  `L${ambFloor[1]![0].toFixed(1)} ${ambFloor[1]![1].toFixed(1)} ` +
                  `L${ambFloor[0]![0].toFixed(1)} ${ambFloor[0]![1].toFixed(1)} Z`;
                const shadowRidges = [3, 4, 5]
                  .map(
                    (k) =>
                      `M${ambOuter[k]![0].toFixed(1)} ${ambOuter[k]![1].toFixed(1)} L${ambFloor[k]![0].toFixed(1)} ${ambFloor[k]![1].toFixed(1)}`,
                  )
                  .join(" ");
                const litRidges = [0, 1, 2]
                  .map(
                    (k) =>
                      `M${ambOuter[k]![0].toFixed(1)} ${ambOuter[k]![1].toFixed(1)} L${ambFloor[k]![0].toFixed(1)} ${ambFloor[k]![1].toFixed(1)}`,
                  )
                  .join(" ");
                const rimOpacity = Number(Math.min(0.76, (0.18 + ah.litGlow * 0.24) * 1.01).toFixed(2));
                const cellOp = Number(Math.min(0.95, ah.opacity * 1.01).toFixed(2));
                return (
                  <g key={ah.key} opacity={cellOp}>
                    <path
                      d={hexPath(ah.cx, ah.cy, R, 0)}
                      fill={`url(#${svgUid}-ambient-wax)`}
                      stroke={effectiveSkin.emptyCells.stroke}
                      strokeOpacity={rimOpacity}
                      strokeWidth={1.0}
                    />
                    {/* Smooth radial warm inner gradient wash inside empty cells neighboring active chambers */}
                    {ah.litGlow > 0.04 && (
                      <path
                        d={hexPath(ah.cx, ah.cy, Math.max(6, R - 1.0), 0)}
                        fill={`url(#${svgUid}-ambient-lit)`}
                        opacity={Number((ah.litGlow * 0.55).toFixed(3))}
                      />
                    )}
                    <path d={shadowWalls} fill="#050402" fillOpacity={0.21} />
                    <path
                      d={litWalls}
                      fill={effectiveSkin.emptyCells.stroke}
                      fillOpacity={Number((0.038 + ah.litGlow * 0.048).toFixed(3))}
                    />
                    <path
                      d={hexPath(ah.cx, ah.cy, ambFloorR, 0)}
                      fill="#090705"
                      fillOpacity={0.27}
                    />
                    <path d={shadowRidges} fill="none" stroke="rgba(0, 0, 0, 0.21)" strokeWidth={0.75} />
                    <path
                      d={litRidges}
                      fill="none"
                      stroke={effectiveSkin.emptyCells.bevelHighlight}
                      strokeOpacity={0.085}
                      strokeWidth={0.75}
                    />
                    {/* Thematic surface texture (lunar craters, circuit traces, crystal facets) inside empty hex */}
                    <HexSurfaceTexture
                      pattern={effectiveSkin.surfacePattern}
                      cx={ah.cx}
                      cy={ah.cy}
                      R={R}
                      seed={`amb:${ah.key}`}
                      strokeColor={effectiveSkin.emptyCells.stroke}
                      highlightColor={effectiveSkin.emptyCells.bevelHighlight}
                      mode="ambient"
                    />
                    {/* Smooth sunlit top-left bevel highlight scaling with neighbor warmth */}
                    <path
                      d={hexTopHighlightPath(ah.cx, ah.cy, R - 1.7)}
                      fill="none"
                      stroke={effectiveSkin.emptyCells.bevelHighlight}
                      strokeOpacity={Number((0.08 + ah.litGlow * 0.16).toFixed(3))}
                      strokeWidth={0.95}
                      strokeLinecap="round"
                    />
                    {/* Directional warm light spill on shared edges & opposite inner walls facing adjacent active chambers */}
                    {ah.litEdges.map((le) => {
                      const p0 = ambOuter[le.edge]!;
                      const p1 = ambOuter[(le.edge + 1) % 6]!;
                      const opp = (le.edge + 3) % 6;
                      const oppNext = (opp + 1) % 6;
                      const edgePath = `M${p0[0].toFixed(1)} ${p0[1].toFixed(1)} L${p1[0].toFixed(1)} ${p1[1].toFixed(1)}`;
                      const spillColor =
                        le.color === "#F87171" ? "#F87171" : effectiveSkin.activeCells.spillGlow;
                      return (
                        <g key={`spill-${le.edge}`}>
                          <path
                            d={quadPath(ambOuter[opp]!, ambOuter[oppNext]!, ambFloor[oppNext]!, ambFloor[opp]!)}
                            fill={spillColor}
                            fillOpacity={Number((0.068 * le.intensity).toFixed(3))}
                          />
                          <path
                            d={edgePath}
                            fill="none"
                            stroke={spillColor}
                            strokeOpacity={Number((0.12 + 0.24 * le.intensity).toFixed(2))}
                            strokeWidth={1.35}
                            strokeLinecap="round"
                          />
                        </g>
                      );
                    })}
                  </g>
                );
              })}

              {/* Soft atmospheric lantern spill halos cast by active chambers & Queen across neighboring dark honeycomb */}
              <circle
                cx={ox}
                cy={oy}
                r={R * (hiveActive ? 2.55 : 2.05)}
                fill={`url(#${svgUid}-spill-warm)`}
                opacity={hiveActive ? 0.68 : 0.36}
              />
              {layout.cells.map((pc) => {
                const isBusy = pc.cell.tone === "busy";
                const isWarn = pc.cell.tone === "warn";
                const isDone = pc.cell.tone === "done";
                if (!isBusy && !isWarn && !isDone) return null;
                const haloR = isBusy ? R * 2.35 : isWarn ? R * 1.9 : R * 1.65;
                const haloOp = isBusy ? 0.58 : isWarn ? 0.32 : 0.18;
                return (
                  <circle
                    key={`halo-${pc.cell.id}`}
                    cx={pc.cx}
                    cy={pc.cy}
                    r={haloR}
                    fill={`url(#${svgUid}-spill-warm)`}
                    opacity={haloOp}
                  />
                );
              })}
            </g>

            {/* Center Royal Queen / Coordinator Honeycomb Chamber */}
            <g>
              <path
                d={hexPath(ox, oy, R + 1.5, 0)}
                fill="none"
                stroke="rgba(12, 7, 2, 0.85)"
                strokeWidth={3.5}
              />
              <path
                d={hexPath(ox, oy, R, 0)}
                fill={`url(#${svgUid}-queen)`}
                stroke={selectedAgent === coordinator?.name ? "#FDE047" : "#F5B83D"}
                strokeWidth={selectedAgent === coordinator?.name ? 2.4 : 1.8}
              />
              <g clipPath={`url(#${svgUid}-queen-honey-clip)`}>
                <HexSurfaceTexture
                  pattern={effectiveSkin.surfacePattern}
                  cx={ox}
                  cy={oy}
                  R={R}
                  seed="queen-chamber"
                  strokeColor={activeTextureStroke}
                  highlightColor={activeBevelHighlight}
                  mode="chamber"
                />
                <HoneyChamberFill
                  svgUid={svgUid}
                  cx={ox}
                  cy={oy}
                  R={R}
                  honey={layout.queenHoney}
                  isQueen
                  activeCells={effectiveSkin.activeCells}
                />
                <path
                  d={hexPath(ox, oy, R * 0.82, 0)}
                  fill={`url(#${svgUid}-cell-center-glow)`}
                  opacity={0.82}
                />
              </g>
              <path
                d={hexTopHighlightPath(ox, oy, R - 2.2)}
                fill="none"
                stroke="#FEF3C7"
                strokeOpacity={0.45}
                strokeWidth={1.3}
                strokeLinecap="round"
              />
              <path
                d={hexPath(ox, oy, Math.max(10, R - 5.5), 0)}
                fill="none"
                stroke="rgba(253, 224, 71, 0.18)"
                strokeWidth={1}
              />
              {coordProgress > 0 && (
                <path
                  d={hexPath(ox, oy, R - 3, -120)}
                  fill="none"
                  stroke={coordProgress >= 1 ? "#FDE047" : "#F59E0B"}
                  strokeOpacity={coordProgress >= 1 ? 0.82 : 0.95}
                  strokeWidth={1.85}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pathLength={1}
                  strokeDasharray={`${coordProgress.toFixed(3)} 1`}
                />
              )}
              {mode !== "tiny" && (
                <>
                  <text
                    x={ox}
                    y={oy + (mode === "full" ? R * 0.53 : R * 0.52)}
                    textAnchor="middle"
                    fill="#FEF3C7"
                    fontSize={mode === "full" ? 11.5 : 9.5}
                    fontWeight={600}
                    style={{ textShadow: "0 1px 3px rgba(0,0,0,0.85)" }}
                  >
                    {coordinator
                      ? coordinator.kind === "bb-thread"
                        ? "Hub Thread"
                        : "Coordinator"
                      : "Swarm Hub"}
                  </text>
                  <text
                    x={ox}
                    y={oy + (mode === "full" ? R * 0.53 + 13.5 : R * 0.52 + 11)}
                    textAnchor="middle"
                    fill="#FCD34D"
                    fillOpacity={0.88}
                    fontSize={mode === "full" ? 9.5 : 8.5}
                  >
                    {stats.totalTasks > 0
                      ? `${stats.doneTasks}/${stats.totalTasks} done`
                      : coordinator
                        ? formatBeeStatusText(coordinator)
                        : `${data.members.length} bees`}
                  </text>
                </>
              )}
            </g>

            {/* Glued Group Molten Honey Bridges Connecting Adjacent Companion Cells */}
            {layout.groupBridges.length > 0 && (
              <g className="pointer-events-none" aria-hidden="true">
                {layout.groupBridges.map((bridge) => {
                  const isLit =
                    hoveredGroupId === bridge.groupId || selectedGroupId === bridge.groupId;
                  const g = gluedBridgeGeometry(bridge, R, layout.gap);
                  const bridgeColor = effectiveSkin.activeCells.spillGlow;
                  return (
                    <g key={bridge.id}>
                      <path
                        d={g.poly}
                        fill={bridgeColor}
                        fillOpacity={isLit ? 0.52 : 0.28}
                      />
                      <path
                        d={g.seamLine}
                        fill="none"
                        stroke={bridgeColor}
                        strokeOpacity={isLit ? 0.96 : 0.65}
                        strokeWidth={isLit ? 3 : 2}
                        strokeLinecap="round"
                      />
                      <path
                        d={g.tieA}
                        fill="none"
                        stroke="#FEF3C7"
                        strokeOpacity={isLit ? 0.85 : 0.45}
                        strokeWidth={1.6}
                        strokeLinecap="round"
                      />
                      <path
                        d={g.tieB}
                        fill="none"
                        stroke="#FEF3C7"
                        strokeOpacity={isLit ? 0.85 : 0.45}
                        strokeWidth={1.6}
                        strokeLinecap="round"
                      />
                    </g>
                  );
                })}
              </g>
            )}

            {/* Surrounding Workstream / Thread Honeycomb Chambers */}
            {layout.cells.map((pc, idx) => {
              const { cell, cx, cy, titleLines, titleFontSize, titleStartY, titleLineHeight, pillY } = pc;
              const progress = cell.total > 0 ? Math.min(1, cell.done / cell.total) : 0;
              const isFullDone = cell.total > 0 && cell.done >= cell.total && cell.tone !== "bad";
              const isSelected = cell.groupId === selectedGroupId;
              const isGroupHovered = hoveredGroupId === cell.groupId;
              const isGlued = cell.groupPartCount > 1;
              const isHubOrch = Boolean(cell.isHubOrchestrator);
              const isHubSelected = isHubOrch && cell.bees.some((b) => b.name === selectedAgent);
              const pillColors = tonePillColors(cell.tone, isFullDone);
              const pillText = cellStatusPillLabel(cell);
              const pillW = Math.max(32, pillText.length * 6.0 + 12);
              const pillH = mode === "full" ? 15 : 13;
              const rimStroke =
                cell.tone === "bad"
                  ? "#F87171"
                  : isHubOrch
                    ? isSelected || isGroupHovered || isHubSelected
                      ? "#FDE047"
                      : "#F5B83D"
                    : isSelected || isGroupHovered
                      ? effectiveSkin.activeCells.centerGlow
                      : cell.tone === "busy"
                        ? effectiveSkin.activeCells.spillGlow
                        : waxRimColor;
              const pillBorderStroke = pillColors.stroke;
              const honeyLine = formatHoneySummaryLine(cell.honey);
              const honeyPct = Math.round(cell.honey.ratio * 100);

              return (
                <g
                  key={cell.id}
                  onMouseEnter={() => setHoveredGroupId(cell.groupId)}
                  onMouseLeave={() =>
                    setHoveredGroupId((cur) => (cur === cell.groupId ? null : cur))
                  }
                  onClick={() => {
                    if (isPanning) return;
                    if (mode === "tiny" && layout.zmax > zoomScale + 0.05) {
                      const focusZoom = Math.min(
                        layout.zmax,
                        Math.max(zoomScale * 1.6, Number((108 / layout.Rfit).toFixed(2))),
                      );
                      pendingFocusCellRef.current = cell.id;
                      setZoomScale(focusZoom);
                      setSelectedGroupId(cell.groupId);
                      return;
                    }
                    setSelectedGroupId(isSelected ? null : cell.groupId);
                  }}
                  className={`hive-cell-group cursor-pointer ${
                    isGroupHovered || isSelected ? "hive-cell-group-lit" : ""
                  }`}
                >
                  <title>
                    {`${cell.title}${isGlued ? ` (${cell.groupPartIndex + 1}/${cell.groupPartCount})` : ""} · ${pillText} · Honey ${honeyPct}% (${cell.honey.stageLabel})${
                      honeyLine ? ` · ${honeyLine}` : ""
                    }${
                      cell.bees.length > 0 ? ` · ${cell.bees.map((b) => `@${b.name}`).join(", ")}` : ""
                    }`}
                  </title>
                  {/* Outer recessed seam */}
                  <path
                    d={hexPath(cx, cy, R + 1.4, 0)}
                    fill="none"
                    stroke="rgba(8, 7, 6, 0.85)"
                    strokeWidth={3.2}
                  />
                  {/* Main honeycomb chamber */}
                  <path
                    d={hexPath(cx, cy, R, 0)}
                    fill={toneFillId(svgUid, cell.tone, isSelected)}
                    stroke={rimStroke}
                    strokeWidth={
                      isSelected || isHubSelected
                        ? 2.2
                        : isGroupHovered
                          ? 1.9
                          : isHubOrch
                            ? 1.8
                            : cell.tone === "busy"
                              ? 1.7
                              : isGlued
                                ? 1.7
                                : 1.4
                    }
                  />
                  {/* Faint warm wax highlight lift only on hover/selection */}
                  {(isSelected || isGroupHovered) && (
                    <path
                      d={hexPath(cx, cy, Math.max(8, R - 1.4), 0)}
                      fill="#FDE68A"
                      fillOpacity={isSelected ? 0.08 : 0.05}
                    />
                  )}
                  {/* Top-Down 3D Depth-Well Cavity & 8-stage Concentric Liquid Honey Fill */}
                  <g clipPath={`url(#${svgUid}-honey-clip-${idx})`}>
                    <HexSurfaceTexture
                      pattern={effectiveSkin.surfacePattern}
                      cx={cx}
                      cy={cy}
                      R={R}
                      seed={`cell:${cell.id}`}
                      strokeColor={activeTextureStroke}
                      highlightColor={activeBevelHighlight}
                      mode="chamber"
                    />
                    <HoneyChamberFill
                      svgUid={svgUid}
                      cx={cx}
                      cy={cy}
                      R={R}
                      honey={cell.honey}
                      activeCells={effectiveSkin.activeCells}
                    />
                    <path
                      d={hexPath(cx, cy, R * 0.82, 0)}
                      fill={`url(#${svgUid}-cell-center-glow)`}
                      opacity={
                        cell.tone === "busy"
                          ? 0.78
                          : cell.tone === "warn"
                            ? 0.62
                            : cell.tone === "done"
                              ? 0.58
                              : 0.46
                      }
                    />
                  </g>
                  {/* Warm wax top-left bevel highlight */}
                  <path
                    d={hexTopHighlightPath(cx, cy, R - 2)}
                    fill="none"
                    stroke={activeBevelHighlight}
                    strokeOpacity={isSelected || isGroupHovered ? 0.56 : 0.34}
                    strokeWidth={1.15}
                    strokeLinecap="round"
                  />
                  {/* Subtle inner golden hairline matching center orchestrator framing */}
                  {isHubOrch && (
                    <path
                      d={hexPath(cx, cy, Math.max(10, R - 5.5), 0)}
                      fill="none"
                      stroke="rgba(253, 224, 71, 0.16)"
                      strokeWidth={1}
                    />
                  )}
                  {/* Subtle recessed progress track */}
                  {cell.total > 0 && (
                    <path
                      d={hexPath(cx, cy, R - 3.0, -120)}
                      fill="none"
                      stroke="rgba(253, 224, 71, 0.12)"
                      strokeWidth={1.3}
                      strokeLinejoin="round"
                    />
                  )}
                  {/* Crisp inner semantic progress/completion trim */}
                  {progress > 0 && (
                    <path
                      d={hexPath(cx, cy, R - 3.0, -120)}
                      fill="none"
                      stroke={toneProgressStroke(cell.tone, isFullDone)}
                      strokeOpacity={isFullDone ? 0.55 : 0.88}
                      strokeWidth={isFullDone ? 1.3 : 1.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      pathLength={1}
                      strokeDasharray={`${progress.toFixed(3)} 1`}
                    />
                  )}
                  {cell.tone === "bad" && progress === 0 && (
                    <path
                      d={hexPath(cx, cy, R - 3.0, -120)}
                      fill="none"
                      stroke="#F87171"
                      strokeOpacity={0.78}
                      strokeWidth={1.4}
                      strokeLinejoin="round"
                    />
                  )}
                  {cell.tone === "busy" && progress === 0 && (
                    <path
                      d={hexPath(cx, cy, R - 3.0, -120)}
                      fill="none"
                      stroke={effectiveSkin.activeCells.spillGlow}
                      strokeOpacity={0.62}
                      strokeWidth={1.35}
                      strokeLinejoin="round"
                    />
                  )}
                  {/* Clipped Title & Progress Pill (animated vortex lives in the lightweight overlay SVG) */}
                  <g clipPath={`url(#${svgUid}-clip-${idx})`} className="pointer-events-none">
                    {R < 34 ? (
                      <text
                        x={cx}
                        y={cy + 3.5}
                        textAnchor="middle"
                        fill={pillColors.text}
                        fontSize={9.5}
                        fontWeight={700}
                      >
                        {cell.bees.length > 0 ? cell.bees.length : pillText}
                      </text>
                    ) : (
                      <>
                        {titleLines.map((line, lIdx) => (
                          <text
                            key={lIdx}
                            x={cx}
                            y={titleStartY + lIdx * titleLineHeight}
                            textAnchor="middle"
                            fill="#FFFBEB"
                            fontSize={titleFontSize}
                            fontWeight={600}
                            style={{ textShadow: "0 1px 3px rgba(0,0,0,0.9)" }}
                          >
                            {line}
                          </text>
                        ))}
                        <g transform={`translate(${(cx - pillW / 2).toFixed(1)}, ${(pillY - pillH / 2).toFixed(1)})`}>
                          <rect
                            width={pillW}
                            height={pillH}
                            rx={pillH / 2}
                            fill={pillColors.bg}
                            stroke={pillBorderStroke}
                            strokeOpacity={cell.tone === "bad" || isFullDone ? 1 : 0.72}
                            strokeWidth={0.95}
                          />
                          <text
                            x={pillW / 2}
                            y={pillH / 2 + 3.1}
                            textAnchor="middle"
                            fill={pillColors.text}
                            fontSize={mode === "full" ? 9 : 8.2}
                            fontWeight={600}
                          >
                            {pillText}
                          </text>
                        </g>
                      </>
                    )}
                  </g>
                </g>
              );
            })}

            {/* Static Inter-Cell Honey Overflow Base (grooves, lip, seams — zero animations) */}
            {R >= 52 && (
              <g className="pointer-events-none" aria-hidden="true">
                {layout.queenHoney.level >= 7 && (
                  <HoneyOverflowDrips
                    svgUid={svgUid}
                    cx={ox}
                    cy={oy}
                    R={R}
                    gap={layout.gap}
                    seed="queen"
                    activeCells={effectiveSkin.activeCells}
                    layer="static"
                  />
                )}
                {layout.cells.map((pc) =>
                  pc.cell.honey.level >= 7 ? (
                    <HoneyOverflowDrips
                      key={`overflow-${pc.cell.id}`}
                      svgUid={svgUid}
                      cx={pc.cx}
                      cy={pc.cy}
                      R={R}
                      gap={layout.gap}
                      seed={pc.cell.id}
                      activeCells={effectiveSkin.activeCells}
                      layer="static"
                    />
                  ) : null,
                )}
              </g>
            )}
          </svg>

          {/* Lightweight Animated Overlay SVG (halos, busy rims, buzzing rings, drips & live beams; zero feGaussianBlur) */}
          <svg
            viewBox={`0 0 ${stageW} ${stageH}`}
            className="pointer-events-none absolute inset-0 z-[5] h-full w-full overflow-visible"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={`${svgUid}-anim-drip-gold`} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor={effectiveSkin.activeCells.honeyDripStops[0]} stopOpacity="0.94" />
                <stop offset="45%" stopColor={effectiveSkin.activeCells.honeyDripStops[1]} stopOpacity="0.96" />
                <stop offset="100%" stopColor={effectiveSkin.activeCells.honeyDripStops[2]} stopOpacity="0.98" />
              </linearGradient>
              {!animSettingOff &&
                R >= 46 &&
                layout.cells.map((pc, idx) =>
                  pc.cell.bees.length >= 2 ? (
                    <clipPath key={`anim-clip-${pc.cell.id}`} id={`${svgUid}-anim-clip-${idx}`}>
                      <path d={hexPath(pc.cx, pc.cy, Math.max(12, R - 6), 0)} />
                    </clipPath>
                  ) : null,
                )}
            </defs>

            {/* Active Queen Breathing Halo (layered translucent glow, zero Gaussian blur) */}
            {hiveActive && (
              <g className="hive-queen-halo">
                <path
                  d={hexPath(ox, oy, R + 9.5, 0)}
                  fill="none"
                  stroke={effectiveSkin.activeCells.spillGlow}
                  strokeOpacity={0.14}
                  strokeWidth={4.2}
                  strokeLinejoin="round"
                />
                <path
                  d={hexPath(ox, oy, R + 6.5, 0)}
                  fill={effectiveSkin.activeCells.spillGlow}
                  fillOpacity={0.12}
                  stroke={effectiveSkin.activeCells.spillGlow}
                  strokeOpacity={0.38}
                  strokeWidth={1.6}
                  strokeLinejoin="round"
                />
              </g>
            )}

            {/* Pulsing Busy Rims, Hover/Selection Rings & Multi-Bee Buzzing Vortices */}
            {layout.cells.map((pc, idx) => {
              const { cell, cx, cy } = pc;
              const isSelected = cell.groupId === selectedGroupId;
              const isGroupHovered = hoveredGroupId === cell.groupId;
              const isGlued = cell.groupPartCount > 1;
              const statusRingStroke =
                cell.tone === "bad" ? "#F87171" : effectiveSkin.activeCells.spillGlow;
              const activeBees =
                !animSettingOff && cell.bees.length >= 2 && R >= 46
                  ? cell.bees.filter((b) => {
                      const s = resolveBeeState(b);
                      return s === "working" || s === "thinking";
                    })
                  : [];
              const hasWorkingBee = activeBees.some((b) => resolveBeeState(b) === "working");
              const showVortex = activeBees.length > 0;

              if (cell.tone !== "busy" && !isSelected && !isGroupHovered && !showVortex) {
                return null;
              }

              const buzzY = cy + R * 0.22;
              const buzzRx = Math.min(R * 0.56, 58);
              const buzzRy = Math.min(R * 0.28, 28);
              const fig8 = showVortex ? cellBuzzPath(cx, buzzY, buzzRx, buzzRy) : "";
              const showMiniSwarm = hasWorkingBee && activeBees.length >= 2;
              const miniOrbs = showMiniSwarm
                ? [
                    { dur: 4.6, begin: 0, col: "#FDE047", sx: cx - buzzRx * 0.62, sy: buzzY - buzzRy * 0.42 },
                    { dur: 5.4, begin: -1.8, col: "#F59E0B", sx: cx + buzzRx * 0.66, sy: buzzY + buzzRy * 0.28 },
                    { dur: 6.1, begin: -3.5, col: "#FEF08A", sx: cx + buzzRx * 0.14, sy: buzzY - buzzRy * 0.72 },
                  ]
                : [];

              return (
                <g key={`anim-cell-${cell.id}`}>
                  {cell.tone === "busy" && (
                    <path
                      d={hexPath(cx, cy, R, 0)}
                      fill="none"
                      stroke={effectiveSkin.activeCells.spillGlow}
                      strokeWidth={1.9}
                      className="hive-cell-busy-rim"
                    />
                  )}
                  {(isSelected || isGroupHovered) && (
                    <>
                      <path
                        d={hexPath(cx, cy, R + 4.8, 0)}
                        fill="none"
                        stroke={statusRingStroke}
                        strokeOpacity={isSelected ? 0.26 : 0.16}
                        strokeWidth={4.2}
                        strokeLinejoin="round"
                      />
                      <path
                        d={hexPath(cx, cy, R + 3.4, 0)}
                        fill="none"
                        stroke={statusRingStroke}
                        strokeOpacity={isSelected ? 0.92 : isGlued ? 0.72 : 0.54}
                        strokeWidth={isSelected ? 2.1 : 1.6}
                        strokeLinejoin="round"
                      />
                    </>
                  )}
                  {showVortex && (
                    <g clipPath={`url(#${svgUid}-anim-clip-${idx})`} opacity={hasWorkingBee ? 0.85 : 0.48}>
                      <ellipse
                        cx={cx}
                        cy={buzzY}
                        rx={buzzRx * 0.85}
                        ry={buzzRy * 0.92}
                        fill="none"
                        stroke={statusRingStroke}
                        strokeOpacity={hasWorkingBee ? 0.34 : 0.2}
                        strokeWidth={1.1}
                        strokeDasharray="3 5"
                        className="hive-buzz-ring"
                      />
                      {miniOrbs.map((orb, oIdx) => (
                        <g
                          key={oIdx}
                          transform={
                            ambientPaused
                              ? `translate(${orb.sx.toFixed(1)}, ${orb.sy.toFixed(1)})`
                              : undefined
                          }
                        >
                          <ellipse cx="0" cy="0" rx="2.6" ry="1.6" fill={orb.col} />
                          <rect x="-0.5" y="-1.5" width="1.1" height="3" fill="#291706" />
                          <circle cx="0" cy="-2" r="1.1" fill="#FFFFFF" fillOpacity="0.82" />
                          {!ambientPaused && (
                            <animateMotion
                              dur={`${(orb.dur / animSpeedFactor).toFixed(2)}s`}
                              begin={`${(orb.begin / animSpeedFactor).toFixed(2)}s`}
                              repeatCount="indefinite"
                              rotate="auto"
                              path={fig8}
                            />
                          )}
                        </g>
                      ))}
                    </g>
                  )}
                </g>
              );
            })}

            {/* Animated Hanging Honey Teardrops (only brimming Lvl 7 cells) */}
            {R >= 52 && (
              <g>
                {layout.queenHoney.level >= 7 && (
                  <HoneyOverflowDrips
                    svgUid={`${svgUid}-anim`}
                    cx={ox}
                    cy={oy}
                    R={R}
                    gap={layout.gap}
                    seed="queen"
                    activeCells={effectiveSkin.activeCells}
                    layer="drops"
                  />
                )}
                {layout.cells.map((pc) =>
                  pc.cell.honey.level >= 7 ? (
                    <HoneyOverflowDrips
                      key={`overflow-drops-${pc.cell.id}`}
                      svgUid={`${svgUid}-anim`}
                      cx={pc.cx}
                      cy={pc.cy}
                      R={R}
                      gap={layout.gap}
                      seed={pc.cell.id}
                      activeCells={effectiveSkin.activeCells}
                      layer="drops"
                    />
                  ) : null,
                )}
              </g>
            )}

            {/* Strictly Live Communication Links (clean beams + packets, zero overlapping Task pills) */}
            <g>
              {links.map((lnk) => {
                const a = layout.bees.get(lnk.from);
                const b = layout.bees.get(lnk.to);
                if (!a || !b) return null;
                const geom = curvedLinkGeometry(a, b, lnk.kind);
                if (!geom) return null;

                const touchesFocus =
                  hoveredBeeName === lnk.from ||
                  hoveredBeeName === lnk.to ||
                  selectedAgent === lnk.from ||
                  selectedAgent === lnk.to ||
                  (hoveredGroupId !== null && (a.groupId === hoveredGroupId || b.groupId === hoveredGroupId)) ||
                  (selectedGroupId !== null && (a.groupId === selectedGroupId || b.groupId === selectedGroupId));

                const senderColor = lnk.fromColor || "#FCD34D";

                // Inactive / historical links: zero lines when idle; subtle static dashed trace ONLY on hover/select!
                if (!lnk.active) {
                  if (!touchesFocus) return null;
                  return (
                    <g key={lnk.id} opacity={0.4}>
                      <path
                        d={geom.path}
                        fill="none"
                        stroke={senderColor}
                        strokeWidth={1.25}
                        strokeDasharray="3 5"
                        strokeLinecap="round"
                      />
                      <path d={geom.arrowPath} fill={senderColor} opacity={0.6} />
                    </g>
                  );
                }

                const emphasized =
                  (!selectedAgent && !hoveredBeeName) || touchesFocus;
                const baseOpacity =
                  lnk.kind === "wait"
                    ? emphasized
                      ? 0.92
                      : 0.34
                    : Math.max(0.68, (emphasized ? 0.96 : 0.34) - lnk.recency * 0.05);

                if (lnk.kind === "wait") {
                  return (
                    <g key={lnk.id} opacity={baseOpacity}>
                      <path
                        d={geom.path}
                        fill="none"
                        stroke={senderColor}
                        strokeWidth={1.8}
                        strokeDasharray="4 4"
                        strokeLinecap="round"
                        className="hv-ln-wait"
                      />
                      <path d={geom.arrowPath} fill={senderColor} />
                    </g>
                  );
                }

                const isPrimary = lnk.recency === 0;
                const showPacket = !animSettingOff;
                const baseDurSec = lnk.intent === "handoff" ? 2.0 : isPrimary ? 2.2 : 2.8 + lnk.recency * 0.3;
                const durSec = baseDurSec / animSpeedFactor;

                return (
                  <g key={lnk.id} opacity={baseOpacity}>
                    <path
                      d={geom.path}
                      fill="none"
                      stroke={senderColor}
                      strokeWidth={isPrimary ? 2.3 : 1.85}
                      strokeDasharray={isPrimary ? "6 5" : "4 5"}
                      strokeLinecap="round"
                      className="hv-ln-beam"
                    />
                    <path d={geom.arrowPath} fill={senderColor} opacity={isPrimary ? 0.96 : 0.84} />

                    {/* Animated Task Parcel / Honey Drop / Diamond colored by sender chamber (layered SVG halo, zero blur) */}
                    {showPacket ? (
                      <>
                        {isPrimary && (
                          <circle
                            cx={geom.x2}
                            cy={geom.y2}
                            r="5"
                            fill="none"
                            stroke={senderColor}
                            strokeWidth="1.6"
                            className="hive-arrival-ripple"
                          />
                        )}
                        <circle r={2.1} fill={senderColor} opacity={0.68}>
                          <animateMotion
                            dur={`${durSec.toFixed(2)}s`}
                            begin={`-${(0.14 * durSec).toFixed(2)}s`}
                            repeatCount="indefinite"
                            path={geom.path}
                          />
                        </circle>
                        <g>
                          <circle cx="0" cy="0" r="8.2" fill={senderColor} fillOpacity="0.22" />
                          {lnk.intent === "dispatch" ? (
                            <>
                              <rect
                                x="-5.5"
                                y="-3.5"
                                width="11"
                                height="7"
                                rx="2"
                                fill={senderColor}
                                stroke="#FFFBEB"
                                strokeWidth="0.95"
                              />
                              <line x1="-2.8" y1="-1" x2="2.8" y2="-1" stroke="#1F1305" strokeWidth="1" />
                              <line x1="-2.8" y1="1.2" x2="1.5" y2="1.2" stroke="#1F1305" strokeWidth="1" />
                            </>
                          ) : lnk.intent === "done" ? (
                            <>
                              <path
                                d="M5.5 0 C2 -3.6, -3.5 -3.6, -5 0 C-3.5 3.6, 2 3.6, 5.5 0 Z"
                                fill={senderColor}
                                stroke="#FFFBEB"
                                strokeWidth="0.9"
                              />
                              <circle cx="0.8" cy="-0.8" r="1.15" fill="#FFFFFF" />
                            </>
                          ) : (
                            <>
                              <path
                                d="M5.5 0 L0 -3.8 L-5.5 0 L0 3.8 Z"
                                fill={senderColor}
                                stroke="#FFFBEB"
                                strokeWidth="0.9"
                              />
                              <circle cx="0" cy="0" r="1.2" fill="#FFFFFF" />
                            </>
                          )}
                          <animateMotion
                            dur={`${durSec.toFixed(2)}s`}
                            repeatCount="indefinite"
                            rotate="auto"
                            path={geom.path}
                          />
                        </g>
                      </>
                    ) : (
                      <circle cx={geom.x2} cy={geom.y2} r="2.4" fill={senderColor} />
                    )}
                  </g>
                );
              })}
            </g>
          </svg>

          {/* Animated Pixel Bees & Overflow Pills Overlay */}
          <div className="pointer-events-none absolute inset-0 z-20">
            {[...layout.bees.values()].map((bee) => {
              const { x, y, member, queen, size, showLabel, maxLabelWidth } = bee;
              const st = resolveBeeState(member);
              const hasErr = Boolean(member.lastError) && !member.killed;
              const selected = selectedAgent === member.name;
              const digest = digests.get(member.name);
              const { species, harnessProvider } = memberSpeciesAndProvider(member, providersById);
              const isSubthread = member.kind === "bb-thread" && Boolean(member.bbThreadId);

              return (
                <Tooltip key={member.name}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onMouseEnter={() => {
                        setHoveredBeeName(member.name);
                        if (bee.groupId) setHoveredGroupId(bee.groupId);
                      }}
                      onMouseLeave={() => {
                        setHoveredBeeName((cur) => (cur === member.name ? null : cur));
                        if (bee.groupId) {
                          setHoveredGroupId((cur) => (cur === bee.groupId ? null : cur));
                        }
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isPanning) return;
                        onSelectAgent(selected ? null : member.name);
                      }}
                      onDoubleClick={
                        isSubthread && onOpenSubthread
                          ? (e) => {
                              e.stopPropagation();
                              onOpenSubthread(member.bbThreadId!);
                            }
                          : undefined
                      }
                      style={{
                        ...beeGlowCssVars(member.name, queen, species),
                        left: `${x}px`,
                        top: `${y}px`,
                        transform: "translate(-50%, -50%)",
                      }}
                      data-selected={selected ? "true" : undefined}
                      aria-pressed={selected}
                      className={`hive-bee-btn pointer-events-auto absolute flex flex-col items-center px-0.5 py-0.5 outline-none focus:outline-none ${
                        selected ? "z-30" : ""
                      }`}
                    >
                      <span className="relative inline-flex items-center justify-center">
                        <PixelBee
                          name={member.name}
                          state={st}
                          size={size}
                          isCoordinator={queen}
                          species={species}
                          harnessProvider={harnessProvider}
                          hasError={hasErr}
                          showSleepZ
                          swarming={!queen && bee.groupSize >= 2}
                        />
                      </span>
                      {!queen && showLabel && (
                        <span
                          style={{ maxWidth: `${maxLabelWidth}px` }}
                          className={`mt-1 truncate rounded-full border px-1.5 py-[1px] text-[9.5px] font-medium leading-tight shadow-sm ${
                            selected
                              ? "border-amber-300/80 bg-[#241a0a]/95 text-amber-100"
                              : isSubthread
                                ? "border-amber-400/35 bg-[#19150d]/92 text-amber-100/95"
                                : "border-white/15 bg-[#12110e]/90 text-amber-50/95"
                          }`}
                        >
                          {member.name}
                          {isSubthread ? " ↗" : ""}
                        </span>
                      )}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs">
                    {beeTooltipText(member, digest?.summary)}
                    {isSubthread ? " · double-click to open" : ""}
                  </TooltipContent>
                </Tooltip>
              );
            })}

            {/* Clickable "+N more" Honey Pills for Crowded Cells */}
            {layout.cells.map((pc) => {
              const pill = pc.overflowPill;
              if (!pill) return null;
              return (
                <button
                  key={`more-${pill.cellId}`}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isPanning) return;
                    setSelectedGroupId(pc.cell.groupId);
                  }}
                  style={{
                    left: `${pill.x}px`,
                    top: `${pill.y}px`,
                    maxWidth: `${pill.maxWidth}px`,
                    transform: "translate(-50%, -50%)",
                  }}
                  className="pointer-events-auto absolute truncate rounded-full border border-amber-400/50 bg-[#2b1c06]/92 px-2 py-0.5 text-[9.5px] font-semibold text-amber-200 shadow-sm transition-colors hover:border-amber-300 hover:bg-amber-500/25"
                  title={`Show all ${pc.cell.bees.length} bees in ${pc.cell.title}`}
                >
                  +{pill.count} more
                </button>
              );
            })}
          </div>

          {/* Empty Workers Subtle Callout */}
          {cells.length === 0 && (
            <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center">
              <span className="rounded-full border border-amber-400/30 bg-[#1a1105]/85 px-3 py-1 text-[11px] text-amber-200/90">
                Hive warming up — waiting for worker bees to deploy
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Compact Legend Strip */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-0.5 text-[10px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            Working
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-300 bg-gradient-to-tr from-emerald-400 to-amber-300" />
            Thinking
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            Waiting
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-300/90 ring-1 ring-amber-200/70" />
            Done
          </span>
          {data.hasSubthreads && (
            <>
              <span className="text-border" aria-hidden="true">
                |
              </span>
              <span className="inline-flex items-center gap-1 text-amber-200/85">
                <span className="h-2 w-2 rounded-full bg-amber-400 ring-1 ring-amber-200/50" />
                Bumblebee = Subthread
              </span>
            </>
          )}
        </div>
        <span className="text-muted-foreground/80">
          Click cell or bee to inspect{canPan ? " · drag to pan" : ""}
        </span>
      </div>

      {/* Selected Honeycomb Chamber Inspector (merges glued companion cells into one view + Honey Fill telemetry) */}
      {selectedGroupSummary && (
        <Card className="rounded-xl border-amber-500/35 bg-card/95 p-3 text-xs shadow-none">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                {selectedGroupSummary.accent && (
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-background"
                    style={{ backgroundColor: "#F5B83D" }}
                  />
                )}
                <span className="font-semibold text-foreground">{selectedGroupSummary.title}</span>
                {selectedGroupSummary.partCount > 1 && (
                  <Badge
                    variant="outline"
                    className="border-amber-400/40 bg-amber-500/10 px-1.5 py-0 text-[10px] font-medium text-amber-200"
                  >
                    {selectedGroupSummary.partCount} glued cells · {selectedGroupSummary.bees.length} bees
                  </Badge>
                )}
                <Badge
                  variant="outline"
                  className="border-amber-500/35 bg-amber-500/12 px-1.5 py-0 text-[10px] font-medium text-amber-300"
                >
                  {selectedGroupSummary.total > 0
                    ? `${selectedGroupSummary.done}/${selectedGroupSummary.total} done`
                    : cellStatusPillLabel(selectedGroupParts[0]!)}
                </Badge>
                <Badge
                  variant="outline"
                  className="border-amber-400/40 bg-amber-500/15 px-1.5 py-0 text-[10px] font-medium text-amber-200"
                >
                  Honey {Math.round(selectedGroupSummary.honey.ratio * 100)}% (Lvl {selectedGroupSummary.honey.level}/7)
                </Badge>
              </div>
              {selectedGroupSummary.goal && (
                <p className="mt-0.5 text-[11px] text-muted-foreground">{selectedGroupSummary.goal}</p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <div className="h-1.5 w-36 overflow-hidden rounded-full bg-muted/60">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.round(selectedGroupSummary.honey.ratio * 100)}%`,
                      background: "linear-gradient(90deg, #b45309, #f59e0b, #fde047)",
                    }}
                  />
                </div>
                <span className="text-[10.5px] text-muted-foreground">
                  {selectedGroupSummary.honey.stageLabel}
                  {formatHoneySummaryLine(selectedGroupSummary.honey)
                    ? ` · ${formatHoneySummaryLine(selectedGroupSummary.honey)}`
                    : ""}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedGroupId(null)}
              className="rounded-md px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              Close
            </button>
          </div>

          {selectedGroupSummary.bees.length === 0 ? (
            <p className="mt-2 text-[11px] text-muted-foreground">No bees assigned to this chamber yet.</p>
          ) : (
            <div className="mt-2.5 grid gap-1.5" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}>
              {selectedGroupSummary.bees.map((b) => {
                const st = resolveBeeState(b);
                const hasErr = Boolean(b.lastError) && !b.killed;
                const digest = digests.get(b.name);
                const isBeeSel = selectedAgent === b.name;
                const { species, harnessProvider } = memberSpeciesAndProvider(b, providersById);
                return (
                  <button
                    key={b.name}
                    type="button"
                    onClick={() => onSelectAgent(isBeeSel ? null : b.name)}
                    className={`flex min-w-0 items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors ${
                      isBeeSel
                        ? "border-amber-400/70 bg-amber-500/12"
                        : "border-border/70 bg-background/60 hover:border-amber-500/40 hover:bg-accent/50"
                    }`}
                  >
                    <PixelBee
                      name={b.name}
                      state={st}
                      size="xs"
                      species={species}
                      harnessProvider={harnessProvider}
                      hasError={hasErr}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate font-medium text-foreground">
                          {species === "bumblebee" ? b.name : `@${b.name}`}
                        </span>
                        <Badge
                          variant="outline"
                          className={`shrink-0 px-1.5 py-0 text-[9.5px] font-medium ${statusBadgeClass(st, hasErr)}`}
                        >
                          {hasErr ? "error" : st === "stopped" ? "done" : st}
                        </Badge>
                      </div>
                      <p className="truncate text-[10.5px] text-muted-foreground">
                        {digest?.summary ?? formatBeeStatusText(b)}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </Card>
      )}
    </section>
  );
}
