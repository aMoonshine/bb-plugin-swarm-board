import {
  swarmMentionPattern,
  type SwarmBoardSnapshot,
  type SwarmMember,
  type SwarmMessage,
} from "./swarm-contract.ts";

export type BeeVisualState = "working" | "thinking" | "waiting" | "stopped" | "landed";
export type HiveCellCategory =
  | "queen"
  | "build"
  | "verify"
  | "research"
  | "design"
  | "watch"
  | "general";
export type HiveCellTone = "busy" | "warn" | "bad" | "done" | "idle";
export type HiveDisplayMode = "full" | "mid" | "tiny";
export type BeeSpriteSize = "xs" | "sm" | "md" | "lg" | "queen-xs" | "queen-sm" | "queen-md" | "queen";

const MAX_HIVE_CELLS = 400;
export const MAX_BEES_PER_CELL = 5;
const NUMBERED_GROUP_RE = /^([a-z0-9][a-z0-9_-]*)-(\d+)$/i;
const ROLE_OBSERVER_RE = /^(?:narrator|monitor)(?:-\d+)?$/i;

export const QUEEN_CELL_ACCENT = "#F5B83D";
export const QUEEN_LINK_COLOR = "#FCD34D";

const GENERAL_CELL_ACCENTS: readonly string[] = [
  "#FB7185",
  "#2DD4BF",
  "#818CF8",
  "#A3E635",
];

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function classifyCellRole(
  title: string,
  bees: readonly SwarmMember[],
  groupId?: string,
): { category: HiveCellCategory; accent: string } {
  if (
    bees.some((b) => b.role === "coordinator" || b.role === "hub" || b.name.toLowerCase() === "coordinator") ||
    (bees.length === 0 && /^(?:queen|coordinator)$/i.test(title.trim()))
  ) {
    return { category: "queen", accent: QUEEN_CELL_ACCENT };
  }

  const text = `${title} ${bees.map((b) => `${b.name} ${b.role}`).join(" ")}`.toLowerCase();

  if (/(?:verif|test|audit|review|valid|check|(?:^|[^a-z])qa(?:[^a-z]|$))/.test(text)) {
    return { category: "verify", accent: "#34D399" };
  }
  if (/(?:research|analys|radar|browser|doc|scout|hunt|invest|search|explore)/.test(text)) {
    return { category: "research", accent: "#38BDF8" };
  }
  if (
    /(?:(?:^|[^a-z])ui(?:$|[^a-z]|kit|ux)|design|visual|anim|artist|post|publish|(?:^|[^a-z])tg(?:[^a-z]|$)|telegram|content|copy|style|theme)/.test(
      text,
    )
  ) {
    return { category: "design", accent: "#C084FC" };
  }
  if (
    /(?:build|fix|code|dev|impl|(?:^|[^a-z])apis?(?:[^a-z]|$)|(?:^|[^a-z])eng|parser|rule|link|honey|backend|server|infra)/.test(
      text,
    )
  ) {
    return { category: "build", accent: "#FB923C" };
  }
  if (/(?:monitor|narrator|watch|observer)/.test(text)) {
    return { category: "watch", accent: "#94A3B8" };
  }

  const seed = groupId ?? title;
  const accent = GENERAL_CELL_ACCENTS[hashString(seed) % GENERAL_CELL_ACCENTS.length]!;
  return { category: "general", accent };
}

export function numberedGroupPrefix(name: string): string | null {
  if (ROLE_OBSERVER_RE.test(name)) return null;
  const match = NUMBERED_GROUP_RE.exec(name);
  return match?.[1] ? match[1].toLowerCase() : null;
}

function formatPoolTitle(prefix: string): string {
  return prefix
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export const HEX_K = Math.sqrt(3) / 2;

export function resolveBeeState(member: SwarmMember): BeeVisualState {
  const phase = member.phase.toLowerCase();
  if (member.killed || phase === "killed") return "stopped";
  if (member.turnEnded === false) {
    return member.activityKind === "thinking" ? "thinking" : "working";
  }
  if (phase === "running" && member.wakeMode === "working") {
    return member.activityKind === "thinking" ? "thinking" : "working";
  }
  if (member.turnEnded === true) return "waiting";
  if (phase === "waiting" || phase === "idle") return "waiting";
  if (phase === "running") return "waiting";
  return "waiting";
}

export function formatBeeStatusText(member: SwarmMember): string {
  if (member.lastError && !member.killed) return "error";
  const st = resolveBeeState(member);
  if (member.kind === "bb-thread") {
    if (st === "stopped") return "archived";
    if (st === "working") return "working";
    if (st === "thinking") return "thinking";
    if (member.wakeMode === "mentions") return "needs input";
    return "ready";
  }
  if (st === "stopped") return "done";
  if (st === "working") return "working";
  if (st === "thinking") return "thinking";
  if (member.wakeMode === "mentions") return "waiting (@mention)";
  if (member.wakeMode === "anything") return "waiting (any post)";
  return "waiting";
}

export function shortModelName(model: string | null | undefined): string | null {
  if (!model) return null;
  return model.replace(/-(?:dropdown|high|medium|low)$/i, "");
}

export function cleanBoardSnippet(raw: string, maxLen = 110): string {
  const cleaned = raw
    .replace(/^((?:@#?[A-Za-z0-9_-]+[\s,:–—-]*)+)/, "")
    .replace(/^(?:\*\*|\*|`|_)*\[(?:done|stall)\](?:\*\*|\*|`|_)*[\s:,–—-]*/i, "")
    .replace(/```[\s\S]*?```/g, " [code] ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/^#+\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1).trimEnd()}…` : cleaned;
}

export interface MemberDigest {
  postCount: number;
  lastPost: SwarmMessage | null;
  summary: string;
}

export function buildMemberDigests(data: SwarmBoardSnapshot): Map<string, MemberDigest> {
  const counts = new Map<string, number>();
  const lastByAgent = new Map<string, SwarmMessage>();
  for (const msg of data.messages) {
    counts.set(msg.agent, (counts.get(msg.agent) ?? 0) + 1);
    lastByAgent.set(msg.agent, msg);
  }
  const digests = new Map<string, MemberDigest>();
  for (const member of data.members) {
    const lastPost = lastByAgent.get(member.name) ?? null;
    const isCoord = member.role === "coordinator" || member.name === "coordinator";
    const planTask = data.plan?.tasks[member.name] ?? null;
    const postSnippet = lastPost ? cleanBoardSnippet(lastPost.text, 96) : "";
    const summary =
      member.activity ??
      planTask ??
      (isCoord ? data.headline ?? data.plan?.goalLine ?? data.plan?.goalTitle ?? null : null) ??
      (postSnippet || null) ??
      formatBeeStatusText(member);
    digests.set(member.name, {
      postCount: counts.get(member.name) ?? 0,
      lastPost,
      summary,
    });
  }
  return digests;
}

export interface HiveCellHoney {
  /** Normalized honey saturation in [0, 1], calibrated relative to the busiest cell in the hive. */
  ratio: number;
  /** Discrete 8-state honey fill level (0 = dry empty wax, 7 = brimming royal comb). */
  level: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
  /** Human-readable honey stage name. */
  stageLabel: string;
  /** Percentage of total worker-hive work performed in this cell (0..100). */
  sharePct: number;
  /** Combined raw work score feeding the honey fill. */
  workUnits: number;
  toolCalls: number;
  steps: number;
  tokens: number;
  posts: number;
  peerRequests: number;
  doneTasks: number;
}

const HONEY_STAGE_LABELS: readonly string[] = [
  "Empty wax",
  "First nectar",
  "Corner droplets",
  "Wall rim",
  "Half filled",
  "Deep honey",
  "Brimming comb",
  "Full golden comb",
];

const MENTION_COUNT_RE = /(?<![\p{L}\p{N}_@-])@[\p{L}\p{N}][\p{L}\p{N}_-]*/giu;

export function honeyLevelFromRatio(ratio: number): 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 {
  if (ratio < 0.04) return 0;
  if (ratio < 0.16) return 1;
  if (ratio < 0.3) return 2;
  if (ratio < 0.45) return 3;
  if (ratio < 0.6) return 4;
  if (ratio < 0.75) return 5;
  if (ratio < 0.9) return 6;
  return 7;
}

export function computeHoneyMetrics(
  bees: readonly SwarmMember[],
  messages: readonly SwarmMessage[],
  doneTasks: number,
): HiveCellHoney {
  const beeNames = new Set(bees.map((b) => b.name));
  let toolCalls = 0;
  let steps = 0;
  let inputTokens = 0;
  let outputTokens = 0;

  for (const b of bees) {
    const bSteps = typeof b.steps === "number" && b.steps > 0 ? b.steps : 0;
    steps += bSteps;
    if (typeof b.toolCalls === "number" && b.toolCalls >= 0) {
      toolCalls += b.toolCalls;
    } else if (bSteps > 0) {
      toolCalls += Math.round(bSteps * 0.55);
    }
    if (typeof b.inputTokens === "number" && b.inputTokens > 0) inputTokens += b.inputTokens;
    if (typeof b.outputTokens === "number" && b.outputTokens > 0) outputTokens += b.outputTokens;
  }

  let posts = 0;
  let peerRequests = 0;
  for (const msg of messages) {
    if (!beeNames.has(msg.agent)) continue;
    posts += 1;
    const mentions = msg.text.match(MENTION_COUNT_RE);
    if (mentions) peerRequests += Math.min(4, mentions.length);
  }

  const tokens = inputTokens + outputTokens;
  const workUnits = Math.round(
    toolCalls * 1.15 +
      outputTokens / 1600 +
      inputTokens / 32000 +
      posts * 6.5 +
      peerRequests * 4 +
      Math.max(0, doneTasks) * 16,
  );
  const scale = 72 * Math.pow(Math.max(1, bees.length), 0.65);
  const ratio =
    workUnits <= 0 ? 0 : Math.min(1, Number((1 - Math.exp(-workUnits / scale)).toFixed(3)));
  const level = honeyLevelFromRatio(ratio);

  return {
    ratio,
    level,
    stageLabel: HONEY_STAGE_LABELS[level] ?? "Empty wax",
    sharePct: 0,
    workUnits,
    toolCalls,
    steps,
    tokens,
    posts,
    peerRequests,
    doneTasks: Math.max(0, doneTasks),
  };
}

/**
 * Calibrate honey fill levels relatively across worker chambers in the hive:
 * - Busiest worker chambers accumulate rich brimming honey (gated by swarm maturity so a 1-step start stays light).
 * - Lighter chambers show proportionally less honey, making hive workload hotspots immediately visible.
 * - Any `isHubOrchestrator` chamber (`bb__hub`) mirrors `queenHoney` using its managed subthreads' collective work
 *   so it never distorts worker relative contrast or appears dry while subthreads work.
 */
export function calibrateRelativeHiveHoney(cells: HiveCell[]): HiveCell[] {
  if (cells.length === 0) return cells;
  const workerCells = cells.filter((c) => !c.isHubOrchestrator);
  let maxWork = 0;
  let totalWork = 0;
  for (const c of workerCells) {
    if (c.honey.workUnits > maxWork) maxWork = c.honey.workUnits;
    totalWork += c.honey.workUnits;
  }

  // Maturity rises smoothly from 0 -> 1 as the busiest worker cell builds real work (~70+ workUnits => high fill).
  const hiveMaturity = maxWork > 0 ? Math.min(1, 1 - Math.exp(-maxWork / 58)) : 0;

  return cells.map((cell) => {
    if (cell.isHubOrchestrator) {
      const subCells = workerCells.filter(
        (w) =>
          w.cellSource === "bb-thread" ||
          w.cellSource === "mixed" ||
          w.bees.some((b) => b.kind === "bb-thread"),
      );
      const subWork = subCells.reduce((acc, s) => acc + s.honey.workUnits, 0);
      const hubSelfBonus = Math.round(cell.honey.workUnits * 0.45);
      const hubWork = Math.round(subWork + hubSelfBonus);
      const hubScale = Math.max(120, 75 * Math.max(1, subCells.length));
      const ratio =
        hubWork <= 0 ? 0 : Math.min(1, Number((1 - Math.exp(-hubWork / hubScale)).toFixed(3)));
      const level = honeyLevelFromRatio(ratio);
      return {
        ...cell,
        honey: {
          ratio,
          level,
          stageLabel: HONEY_STAGE_LABELS[level] ?? "Empty wax",
          sharePct: subCells.length > 0 || hubWork > 0 ? 100 : 0,
          workUnits: hubWork,
          toolCalls: subCells.reduce((acc, s) => acc + s.honey.toolCalls, cell.honey.toolCalls),
          steps: subCells.reduce((acc, s) => acc + s.honey.steps, cell.honey.steps),
          tokens: subCells.reduce((acc, s) => acc + s.honey.tokens, cell.honey.tokens),
          posts: subCells.reduce((acc, s) => acc + s.honey.posts, cell.honey.posts),
          peerRequests: subCells.reduce((acc, s) => acc + s.honey.peerRequests, cell.honey.peerRequests),
          doneTasks: subCells.reduce((acc, s) => acc + s.honey.doneTasks, cell.honey.doneTasks),
        },
      };
    }

    if (maxWork <= 0 || totalWork <= 0) {
      return cell;
    }

    const wu = cell.honey.workUnits;
    const sharePct = Math.round((wu / totalWork) * 100);
    if (wu <= 0) {
      return {
        ...cell,
        honey: { ...cell.honey, ratio: 0, level: 0, stageLabel: HONEY_STAGE_LABELS[0]!, sharePct: 0 },
      };
    }
    const rel = wu / maxWork;
    // If there is only 1 worker cell, use absolute curve directly; with 2+ cells blend relative contrast + maturity.
    const ratio =
      workerCells.length === 1
        ? cell.honey.ratio
        : Math.min(1, Number((hiveMaturity * (0.14 + 0.86 * Math.pow(rel, 0.78))).toFixed(3)));
    const level = honeyLevelFromRatio(ratio);
    return {
      ...cell,
      honey: {
        ...cell.honey,
        ratio,
        level,
        stageLabel: HONEY_STAGE_LABELS[level] ?? "Empty wax",
        sharePct,
      },
    };
  });
}

export interface HiveCell {
  id: string;
  /** Logical group ID shared by all glued companion cells split from the same group. */
  groupId: string;
  groupPartIndex: number;
  groupPartCount: number;
  groupTotalBees: number;
  /** Semantic role category for chamber color-coding. */
  cellCategory: HiveCellCategory;
  /** Semantic hex accent color for this chamber. */
  cellAccent: string;
  /** Shared semantic accent color for multi-cell glued groups (null for solo cells). */
  groupAccent: string | null;
  /** True when all assigned members are passive observers (e.g. Monitor) excluded from task counts. */
  isObserverOnly?: boolean;
  /** True for a dedicated BB subthread hub orchestrator chamber in hybrid hives. */
  isHubOrchestrator?: boolean;
  /** Source runtime of members in this chamber. */
  cellSource?: "swarm" | "bb-thread" | "mixed";
  title: string;
  goal: string | null;
  bees: SwarmMember[];
  total: number;
  done: number;
  tone: HiveCellTone;
  honey: HiveCellHoney;
}

const FEW_SLOTS: Record<number, number[]> = {
  1: [1],
  2: [5, 1],
  3: [5, 1, 2],
  4: [5, 1, 4, 2],
  5: [5, 1, 4, 2, 0],
};

const RING_SIX: ReadonlyArray<[number, number]> = [
  [0, -1],
  [1, -1],
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
];

export const HEX_NEIGHBOR_DIRS: ReadonlyArray<[number, number]> = RING_SIX;

function coordJitter(q: number, r: number, seed: number): number {
  let h = (q * 374761393 + r * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >> 13)) * 1274126177) | 0;
  return (((h ^ (h >> 16)) >>> 0) % 1000) / 1000 - 0.5;
}

/**
 * Generates connected horizontal-rectangular axial hex coordinates around Queen (0,0),
 * squaring off corners with subtle deterministic organic variation instead of forming a sharp diamond.
 */
function buildHorizontalHexCandidates(minCount: number, seed = 13): Array<[number, number]> {
  const target = Math.max(minCount, 1);
  const occ = new Set<string>(["0,0"]);
  const out: Array<[number, number]> = [];
  // Gentle center offset prevents symmetrical pointy rhombus tips on 5..9 cells
  const cyBias = target <= 9 ? -0.42 : 0;
  const cxBias = target >= 5 && target <= 7 ? 0.45 : 0;

  for (let i = 0; i < target; i += 1) {
    const frontier = new Map<string, [number, number]>();
    for (const key of occ) {
      const sep = key.indexOf(",");
      const cq = Number(key.slice(0, sep));
      const cr = Number(key.slice(sep + 1));
      for (const [dq, dr] of RING_SIX) {
        const nq = cq + dq;
        const nr = cr + dr;
        const nk = `${nq},${nr}`;
        if (!occ.has(nk)) frontier.set(nk, [nq, nr]);
      }
    }

    let best: [number, number] | null = null;
    let bestScore = Infinity;
    for (const [, [q, r]] of frontier) {
      const x = 1.5 * q - cxBias;
      const y = 2 * HEX_K * (r + q / 2) - cyBias;
      let touch = 0;
      for (const [dq, dr] of RING_SIX) {
        if (occ.has(`${q + dq},${r + dr}`)) touch += 1;
      }
      // Rectangular horizontal box metric (1.58x wider than tall) + corner-fill reward + subtle organic jitter
      const box = Math.max(Math.abs(x) / 1.58, Math.abs(y) * 1.08);
      const jitter = coordJitter(q, r, seed) * 0.22;
      const score = box - touch * 0.28 + jitter;
      if (score < bestScore) {
        bestScore = score;
        best = [q, r];
      }
    }

    if (!best) break;
    occ.add(`${best[0]},${best[1]}`);
    out.push(best);
  }
  return out;
}

export function spiralSlots(count: number, seed = 13): Array<[number, number]> {
  if (count <= 0) return [];
  if (count <= 4) return (FEW_SLOTS[count] ?? [1]).map((k) => RING_SIX[k]!);
  return buildHorizontalHexCandidates(count, seed);
}

export function hexPath(x: number, y: number, radius: number, startAngleDeg = 0): string {
  let d = "";
  for (let k = 0; k < 6; k += 1) {
    const a = ((startAngleDeg + 60 * k) * Math.PI) / 180;
    d += `${k === 0 ? "M" : "L"}${(x + radius * Math.cos(a)).toFixed(1)} ${(y + radius * Math.sin(a)).toFixed(1)}`;
  }
  return `${d}Z`;
}

/** Flat-top hexagon horizontal inner width at vertical distance |dy| from center. */
export function hexChordWidth(radius: number, dy: number): number {
  const absDy = Math.abs(dy);
  const halfH = HEX_K * radius;
  if (absDy >= halfH) return 0;
  return 2 * radius - absDy / HEX_K;
}

export function beePriorityRank(member: SwarmMember): number {
  if (member.lastError && !member.killed) return 0;
  const st = resolveBeeState(member);
  if (st === "working") return 1;
  if (st === "thinking") return 2;
  if (st === "waiting") return 3;
  return 4;
}

export function sortBeesByPriority(bees: readonly SwarmMember[]): SwarmMember[] {
  return [...bees].sort((a, b) => beePriorityRank(a) - beePriorityRank(b) || a.name.localeCompare(b.name));
}

export type HiveCellSource = "swarm" | "bb-thread" | "mixed";

function deriveCellSource(bees: readonly SwarmMember[]): HiveCellSource {
  let hasSwarm = false;
  let hasThread = false;
  for (const b of bees) {
    if (b.kind === "bb-thread") hasThread = true;
    else hasSwarm = true;
  }
  if (hasSwarm && hasThread) return "mixed";
  return hasThread ? "bb-thread" : "swarm";
}

function cellTone(
  bees: readonly SwarmMember[],
  done: number,
  total: number,
  isObserverOnly = false,
  cellSource: HiveCellSource = "swarm",
  isHubOrchestrator = false,
): HiveCellTone {
  if (bees.some((b) => Boolean(b.lastError) && !b.killed)) return "bad";
  if (
    bees.some((b) => {
      const st = resolveBeeState(b);
      return st === "working" || st === "thinking";
    })
  ) {
    return "busy";
  }
  if (isHubOrchestrator) return "idle";
  if (bees.some((b) => resolveBeeState(b) === "waiting")) {
    if (cellSource === "bb-thread" && !isObserverOnly && bees.some((b) => (b.steps ?? 0) > 0)) {
      return "warn";
    }
    return "warn";
  }
  if (isObserverOnly) return "idle";
  if (total > 0 && done >= total) return "done";
  return "idle";
}

interface RawGroupCell {
  id: string;
  title: string;
  goal: string | null;
  bees: SwarmMember[];
  total: number;
  done: number;
  isObserverOnly?: boolean;
  isHubOrchestrator?: boolean;
  cellSource?: HiveCellSource;
}

function splitIntoBalancedGluedCells(
  groups: readonly RawGroupCell[],
  messages: readonly SwarmMessage[],
): HiveCell[] {
  const out: HiveCell[] = [];

  for (const grp of groups) {
    const sorted = sortBeesByPriority(grp.bees);
    const chunkCount = Math.max(1, Math.ceil(sorted.length / MAX_BEES_PER_CELL));
    const { category: cellCategory, accent: cellAccent } = classifyCellRole(grp.title, sorted, grp.id);
    const observerOnly = grp.isObserverOnly ?? (sorted.length > 0 && sorted.every(isObserverMember));
    const isHubOrchestrator = Boolean(grp.isHubOrchestrator);
    const cellSource = grp.cellSource ?? deriveCellSource(sorted);
    const suppressTaskCount = observerOnly || cellSource === "bb-thread" || isHubOrchestrator;

    if (chunkCount === 1) {
      const total = suppressTaskCount ? 0 : grp.total;
      const done = suppressTaskCount ? 0 : grp.done;
      const honey = computeHoneyMetrics(sorted, messages, done);
      out.push({
        id: grp.id,
        groupId: grp.id,
        groupPartIndex: 0,
        groupPartCount: 1,
        groupTotalBees: sorted.length,
        cellCategory,
        cellAccent,
        groupAccent: null,
        isObserverOnly: observerOnly,
        isHubOrchestrator,
        cellSource,
        title: grp.title,
        goal: grp.goal,
        bees: sorted,
        total,
        done,
        tone: cellTone(sorted, done, total, observerOnly, cellSource, isHubOrchestrator),
        honey,
      });
      continue;
    }

    const baseSize = Math.floor(sorted.length / chunkCount);
    const remainder = sorted.length % chunkCount;
    let offset = 0;

    for (let partIdx = 0; partIdx < chunkCount; partIdx += 1) {
      const size = baseSize + (partIdx < remainder ? 1 : 0);
      const partBees = sorted.slice(offset, offset + size);
      offset += size;
      const partDone = suppressTaskCount
        ? 0
        : partBees.filter((b) => resolveBeeState(b) === "stopped").length;
      const partTotal = suppressTaskCount ? 0 : partBees.length;
      const honey = computeHoneyMetrics(partBees, messages, partDone);
      out.push({
        id: partIdx === 0 ? grp.id : `${grp.id}__part${partIdx + 1}`,
        groupId: grp.id,
        groupPartIndex: partIdx,
        groupPartCount: chunkCount,
        groupTotalBees: sorted.length,
        cellCategory,
        cellAccent,
        groupAccent: cellAccent,
        isObserverOnly: observerOnly,
        isHubOrchestrator,
        cellSource,
        title: grp.title,
        goal: grp.goal,
        bees: partBees,
        total: partTotal,
        done: partDone,
        tone: cellTone(partBees, partDone, partTotal, observerOnly, cellSource, isHubOrchestrator),
        honey,
      });
    }
  }

  return calibrateRelativeHiveHoney(out.slice(0, MAX_HIVE_CELLS));
}

function domainPrefix(name: string): string | null {
  if (ROLE_OBSERVER_RE.test(name)) return null;
  const idx = name.indexOf("-");
  if (idx <= 1) return null;
  const head = name.slice(0, idx).toLowerCase();
  // Avoid generic non-domain prefixes
  if (head === "fix" || head === "add" || head === "run" || head === "check" || head === "test") {
    return null;
  }
  return head;
}

function groupLooseWorkers(
  workers: readonly SwarmMember[],
  fallbackTitle: string,
  planTasks?: Readonly<Record<string, string>>,
  idPrefix = "",
): RawGroupCell[] {
  const byNumbered = new Map<string, SwarmMember[]>();
  for (const worker of workers) {
    const prefix = numberedGroupPrefix(worker.name);
    if (!prefix) continue;
    const list = byNumbered.get(prefix) ?? [];
    list.push(worker);
    byNumbered.set(prefix, list);
  }

  const cells: RawGroupCell[] = [];
  const groupedNames = new Set<string>();

  // 1. Numbered worker pools (researcher-1..3) -> shared pool chamber
  for (const [prefix, group] of [...byNumbered.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (group.length < 2) continue;
    const sorted = sortBeesByPriority(group);
    for (const m of sorted) groupedNames.add(m.name);
    const done = sorted.filter((b) => resolveBeeState(b) === "stopped").length;
    cells.push({
      id: `${idPrefix}_pool_${prefix}`,
      title: `${formatPoolTitle(prefix)} pool`,
      goal: `${sorted.length} parallel ${prefix} workers`,
      bees: sorted,
      total: sorted.length,
      done,
    });
  }

  // 2. Shared domain-prefix squads (e.g. radar-builder + radar-hunter + radar-reviewer -> Radar)
  const ungroupedAfterNum = workers.filter((w) => !groupedNames.has(w.name));
  const byDomain = new Map<string, SwarmMember[]>();
  for (const worker of ungroupedAfterNum) {
    const dom = domainPrefix(worker.name);
    if (!dom) continue;
    const list = byDomain.get(dom) ?? [];
    list.push(worker);
    byDomain.set(dom, list);
  }
  for (const [dom, group] of [...byDomain.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (group.length < 2) continue;
    const sorted = sortBeesByPriority(group);
    for (const m of sorted) groupedNames.add(m.name);
    const done = sorted.filter((b) => resolveBeeState(b) === "stopped").length;
    cells.push({
      id: `${idPrefix}_domain_${dom}`,
      title: formatPoolTitle(dom),
      goal: `${sorted.length} ${dom} agents`,
      bees: sorted,
      total: sorted.length,
      done,
    });
  }

  // 3. Dedicated Watch / Observers cell for monitor / narrator if present alongside task workers.
  // Keep deterministic name order so solo specialist/subthread chambers never jump hex slots when bee states change.
  const remaining = workers
    .filter((w) => !groupedNames.has(w.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  const observers = remaining.filter((w) => ROLE_OBSERVER_RE.test(w.name) || w.role === "monitor" || w.role === "narrator");
  const specialists = remaining.filter((w) => !observers.includes(w));

  // 4. Grow the hive organically: give each distinct follow-up specialist its own honeycomb chamber
  // instead of piling unrelated workers into a single "Other workers" bucket.
  if (specialists.length > 0) {
    if (fallbackTitle === "__solo__" && specialists.length <= 2 && cells.length === 0) {
      // Very small planless swarm (1-2 loose agents): caller handles status/solo chambers cleanly
      const done = specialists.filter((b) => resolveBeeState(b) === "stopped").length;
      cells.push({
        id: "_other",
        title: fallbackTitle,
        goal: null,
        bees: specialists,
        total: specialists.length,
        done,
      });
    } else if (specialists.length <= 16) {
      for (const spec of specialists) {
        const done = resolveBeeState(spec) === "stopped" ? 1 : 0;
        const taskHint = planTasks?.[spec.name] ?? spec.displayTitle ?? null;
        cells.push({
          id: `${idPrefix}_role_${spec.name}`,
          title: formatPoolTitle(spec.name),
          goal: taskHint,
          bees: [spec],
          total: 1,
          done,
        });
      }
    } else {
      const done = specialists.filter((b) => resolveBeeState(b) === "stopped").length;
      cells.push({
        id: `${idPrefix}_other`,
        title: fallbackTitle === "__solo__" ? "Specialists" : fallbackTitle,
        goal: null,
        bees: specialists,
        total: specialists.length,
        done,
      });
    }
  }

  if (observers.length > 0) {
    cells.push({
      id: `${idPrefix}_observers`,
      title: observers.length === 1 ? formatPoolTitle(observers[0]!.name) : "Hive Watch",
      goal: "Swarm health & board observer",
      bees: observers,
      total: 0,
      done: 0,
      isObserverOnly: true,
    });
  }

  return cells;
}

function collectPlannedWorkerKeys(data: SwarmBoardSnapshot): Set<string> {
  const keys = new Set<string>();
  if (!data.plan || data.plan.threads.length === 0) return keys;
  const wsById = new Map((data.workstreams ?? []).map((w) => [w.id, w]));
  for (const group of data.plan.threads.slice(0, MAX_HIVE_CELLS)) {
    for (const taskKey of group.tasks) {
      keys.add(taskKey.toLowerCase());
      const ws = wsById.get(taskKey);
      if (ws) {
        for (const owner of ws.owners) keys.add(owner.toLowerCase());
      }
    }
  }
  for (const taskAgent of Object.keys(data.plan.tasks)) {
    keys.add(taskAgent.toLowerCase());
  }
  return keys;
}

export function isHubMember(m: SwarmMember): boolean {
  return m.role === "hub";
}

function isObserverMember(member: SwarmMember): boolean {
  return (
    ROLE_OBSERVER_RE.test(member.name) ||
    member.role === "monitor" ||
    member.role === "narrator"
  );
}

/**
 * Identifies finished ("killed") workers from earlier sprints that are no longer referenced
 * by the active `plan.json`. Returns empty when there is no active multi-sprint split so
 * single-sprint completed swarms keep showing all their bees.
 */
export function getArchivedUnplannedWorkerNames(data: SwarmBoardSnapshot): Set<string> {
  const archivedSubthreads = data.members
    .filter(
      (m) =>
        m.kind === "bb-thread" &&
        m.role !== "coordinator" &&
        m.name !== "coordinator" &&
        !isHubMember(m) &&
        resolveBeeState(m) === "stopped",
    )
    .map((m) => m.name);
  const hasLiveSubthreads = data.members.some(
    (m) =>
      m.kind === "bb-thread" &&
      m.role !== "coordinator" &&
      m.name !== "coordinator" &&
      !isHubMember(m) &&
      resolveBeeState(m) !== "stopped",
  );

  const swarmWorkers = data.members.filter(
    (m) =>
      m.kind !== "bb-thread" &&
      m.role !== "coordinator" &&
      m.name !== "coordinator" &&
      !isHubMember(m) &&
      !isObserverMember(m),
  );

  const addArchivedSubthreads = (set: Set<string>): Set<string> => {
    if (hasLiveSubthreads) {
      for (const n of archivedSubthreads) set.add(n);
    }
    return set;
  };

  if (swarmWorkers.length === 0) return addArchivedSubthreads(new Set());

  const allKilledSwarmNames = () =>
    swarmWorkers.filter((w) => resolveBeeState(w) === "stopped").map((w) => w.name);

  if (!data.plan || data.plan.threads.length === 0) {
    const hasLiveSwarmWorker = swarmWorkers.some((w) => resolveBeeState(w) !== "stopped");
    return addArchivedSubthreads(hasLiveSwarmWorker ? new Set(allKilledSwarmNames()) : new Set());
  }

  const plannedKeys = collectPlannedWorkerKeys(data);
  if (plannedKeys.size === 0) {
    const hasLiveSwarmWorker = swarmWorkers.some((w) => resolveBeeState(w) !== "stopped");
    return addArchivedSubthreads(hasLiveSwarmWorker ? new Set(allKilledSwarmNames()) : new Set());
  }

  let hasMatchedPlanned = false;
  let hasLivePlanned = false;
  let hasLiveUnplanned = false;
  const unplannedKilled: string[] = [];

  for (const member of swarmWorkers) {
    const lowerName = member.name.toLowerCase();
    const prefix = numberedGroupPrefix(member.name);
    const inPlan = plannedKeys.has(lowerName) || (prefix !== null && plannedKeys.has(prefix));
    const stopped = resolveBeeState(member) === "stopped";
    if (inPlan) {
      hasMatchedPlanned = true;
      if (!stopped) hasLivePlanned = true;
      continue;
    }
    if (stopped) {
      unplannedKilled.push(member.name);
    } else {
      hasLiveUnplanned = true;
    }
  }

  // If every worker in plan.json is already stopped/killed while newer unplanned workers are live,
  // treat all killed task workers (including stale-plan ones) as archived from an earlier sprint.
  if (hasMatchedPlanned && !hasLivePlanned && hasLiveUnplanned) {
    return addArchivedSubthreads(new Set(allKilledSwarmNames()));
  }

  if (!hasMatchedPlanned || unplannedKilled.length === 0) {
    return addArchivedSubthreads(new Set());
  }
  if (!hasLivePlanned && unplannedKilled.length < 3) {
    return addArchivedSubthreads(new Set());
  }
  return addArchivedSubthreads(new Set(unplannedKilled));
}

export function countArchivedUnplannedWorkers(data: SwarmBoardSnapshot): number {
  return getArchivedUnplannedWorkerNames(data).size;
}

export function buildHiveCells(
  data: SwarmBoardSnapshot,
  options?: { hideArchivedUnplanned?: boolean },
): HiveCell[] {
  const archivedNames = options?.hideArchivedUnplanned
    ? getArchivedUnplannedWorkerNames(data)
    : new Set<string>();
  const hubMembers = data.members.filter(isHubMember);
  const hubGroups: RawGroupCell[] = hubMembers.map((hub) => ({
    id: hubMembers.length === 1 ? "bb__hub" : `bb__hub_${hub.name}`,
    title: hub.displayTitle ?? "Main Thread",
    goal: "BB Subthreads Orchestrator",
    bees: [hub],
    total: 0,
    done: 0,
    isHubOrchestrator: true,
  }));
  const workers = data.members.filter(
    (m) => m.role !== "coordinator" && m.name !== "coordinator" && !isHubMember(m),
  );
  const wsById = new Map((data.workstreams ?? []).map((w) => [w.id, w]));

  if (data.plan && data.plan.threads.length > 0) {
    const threadDefs = data.plan.threads.slice(0, MAX_HIVE_CELLS).map((group) => {
      const wsList = group.tasks
        .map((id) => wsById.get(id))
        .filter((w): w is NonNullable<typeof w> => Boolean(w));
      const ownerSet = new Set<string>(group.tasks.map((t) => t.toLowerCase()));
      for (const ws of wsList) {
        for (const owner of ws.owners) ownerSet.add(owner.toLowerCase());
      }
      return { group, wsList, ownerSet, bees: [] as SwarmMember[], archivedMatched: 0 };
    });

    const assigned = new Set<string>();
    for (const worker of workers) {
      const lowerName = worker.name.toLowerCase();
      const prefix = numberedGroupPrefix(worker.name);
      const matching = threadDefs.filter(
        (td) => td.ownerSet.has(lowerName) || (prefix !== null && td.ownerSet.has(prefix)),
      );
      if (matching.length === 0) continue;
      const openMatch = matching.find((td) =>
        td.wsList.some(
          (w) =>
            w.owners.some((o) => o.toLowerCase() === lowerName || (prefix !== null && o.toLowerCase() === prefix)) &&
            w.state !== "done",
        ),
      );
      const home = openMatch ?? matching[0]!;
      assigned.add(worker.name);
      if (archivedNames.has(worker.name)) {
        home.archivedMatched += 1;
        continue;
      }
      home.bees.push(worker);
    }

    const rawGroups: RawGroupCell[] = [
      ...hubGroups,
      ...threadDefs
        .filter((td) => !(archivedNames.size > 0 && td.archivedMatched > 0 && td.bees.length === 0))
        .map(({ group, wsList, bees }) => {
          const sortedBees = sortBeesByPriority(bees);
          const allObservers = sortedBees.length > 0 && sortedBees.every(isObserverMember);
          const total = allObservers
            ? 0
            : wsList.length > 0
              ? wsList.length
              : Math.max(sortedBees.length, group.tasks.length);
          const done = allObservers
            ? 0
            : wsList.length > 0
              ? wsList.filter((w) => w.state === "done").length
              : sortedBees.filter((b) => resolveBeeState(b) === "stopped").length;
          return {
            id: group.id,
            title: group.title,
            goal: group.goal,
            bees: sortedBees,
            total,
            done,
            isObserverOnly: allObservers,
          };
        }),
    ];

    const unassigned = workers.filter((w) => !assigned.has(w.name) && !archivedNames.has(w.name));
    const unassignedSwarm = unassigned.filter((w) => w.kind !== "bb-thread");
    const unassignedThreads = unassigned.filter((w) => w.kind === "bb-thread");
    if (unassignedSwarm.length > 0) {
      rawGroups.push(...groupLooseWorkers(unassignedSwarm, "Other workers", data.plan.tasks));
    }
    if (unassignedThreads.length > 0) {
      rawGroups.push(...groupLooseWorkers(unassignedThreads, "Subthreads", undefined, "bb_"));
    }
    return splitIntoBalancedGluedCells(rawGroups, data.messages);
  }

  // Without plan.json: grow chambers separately for swarm pools/specialists and BB subthreads.
  const visibleWorkers = archivedNames.size > 0 ? workers.filter((w) => !archivedNames.has(w.name)) : workers;
  const visibleSwarm = visibleWorkers.filter((w) => w.kind !== "bb-thread");
  const visibleThreads = visibleWorkers.filter((w) => w.kind === "bb-thread");

  const threadCells =
    visibleThreads.length > 0 ? groupLooseWorkers(visibleThreads, "Subthreads", undefined, "bb_") : [];

  const pooledCells =
    visibleSwarm.length > 0 ? groupLooseWorkers(visibleSwarm, "__solo__", undefined) : [];
  const dedicatedCells = pooledCells.filter((c) => c.id !== "_other");
  const soloWorkers = pooledCells.find((c) => c.id === "_other")?.bees ?? [];

  const buckets: Array<{ id: string; title: string; bees: SwarmMember[]; done?: boolean }> = [
    {
      id: "_working",
      title: "Working",
      bees: soloWorkers.filter((w) => {
        const st = resolveBeeState(w);
        return st === "working" || st === "thinking";
      }),
    },
    { id: "_waiting", title: "Waiting", bees: soloWorkers.filter((w) => resolveBeeState(w) === "waiting") },
    { id: "_stopped", title: "Completed", bees: soloWorkers.filter((w) => resolveBeeState(w) === "stopped"), done: true },
  ];
  const statusGroups: RawGroupCell[] = buckets
    .filter((b) => b.bees.length > 0)
    .map((b) => {
      const sorted = sortBeesByPriority(b.bees);
      const doneCount = b.done ? sorted.length : 0;
      return {
        id: b.id,
        title: b.title,
        goal: null,
        bees: sorted,
        total: sorted.length,
        done: doneCount,
      };
    });

  return splitIntoBalancedGluedCells(
    [...hubGroups, ...dedicatedCells, ...statusGroups, ...threadCells],
    data.messages,
  );
}

function estimateCharWidthPx(ch: string, fontSizePx: number): number {
  if (ch === " ") return fontSizePx * 0.32;
  if ("ilItfjr1.,:;|!'()[]".includes(ch)) return fontSizePx * 0.38;
  if ("WMmw@#%&ШЩЖЮФЫД".includes(ch)) return fontSizePx * 0.86;
  if ((ch >= "A" && ch <= "Z") || (ch >= "А" && ch <= "Я") || ch === "Ё") {
    return fontSizePx * 0.72;
  }
  return fontSizePx * 0.6;
}

export function estimateTextWidthPx(text: string, fontSizePx: number): number {
  let w = 0;
  for (const ch of text) w += estimateCharWidthPx(ch, fontSizePx);
  return w;
}

function clipTextToPx(text: string, maxPx: number, fontSizePx: number): string {
  if (maxPx <= fontSizePx) return "…";
  if (estimateTextWidthPx(text, fontSizePx) <= maxPx) return text;
  const ellipsisW = estimateCharWidthPx("…", fontSizePx);
  const budget = Math.max(0, maxPx - ellipsisW);
  let acc = "";
  let w = 0;
  for (const ch of text) {
    const cw = estimateCharWidthPx(ch, fontSizePx);
    if (w + cw > budget) break;
    acc += ch;
    w += cw;
  }
  return `${acc.trimEnd()}…`;
}

export function wrapHexTitle(
  title: string,
  line1MaxPx: number,
  line2MaxPx: number,
  fontSizePx: number,
  maxLines = 2,
): string[] {
  const clean = title.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  if (maxLines <= 1 || line2MaxPx <= 0) {
    return [clipTextToPx(clean, line1MaxPx, fontSizePx)];
  }
  if (estimateTextWidthPx(clean, fontSizePx) <= line1MaxPx) {
    return [clean];
  }

  const words = clean.split(" ");
  let line1 = "";
  let idx = 0;
  while (idx < words.length) {
    const candidate = line1 ? `${line1} ${words[idx]}` : words[idx]!;
    if (estimateTextWidthPx(candidate, fontSizePx) <= line1MaxPx) {
      line1 = candidate;
      idx += 1;
    } else {
      break;
    }
  }

  if (!line1) {
    let splitAt = 0;
    let w = 0;
    const first = words[0]!;
    for (let i = 0; i < first.length; i += 1) {
      const cw = estimateCharWidthPx(first[i]!, fontSizePx);
      if (w + cw > line1MaxPx && splitAt > 0) break;
      w += cw;
      splitAt = i + 1;
    }
    line1 = first.slice(0, Math.max(1, splitAt));
    const rest = [first.slice(Math.max(1, splitAt)), ...words.slice(1)].filter(Boolean).join(" ");
    return rest ? [line1, clipTextToPx(rest, line2MaxPx, fontSizePx)] : [line1];
  }

  const remaining = words.slice(idx).join(" ");
  if (!remaining) return [line1];
  return [line1, clipTextToPx(remaining, line2MaxPx, fontSizePx)];
}

export interface PositionedBee {
  x: number;
  y: number;
  member: SwarmMember;
  queen: boolean;
  size: BeeSpriteSize;
  showLabel: boolean;
  maxLabelWidth: number;
  cellId: string | null;
  cellAccent: string | null;
  groupId: string | null;
  groupSize: number;
}

export interface OverflowPill {
  cellId: string;
  x: number;
  y: number;
  count: number;
  maxWidth: number;
}

export interface PositionedCell {
  cell: HiveCell;
  q: number;
  r: number;
  cx: number;
  cy: number;
  titleLines: string[];
  titleFontSize: number;
  titleStartY: number;
  titleLineHeight: number;
  pillY: number;
  overflowPill: OverflowPill | null;
}

export interface GluedBridge {
  id: string;
  groupId: string;
  accent: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  partA: string;
  partB: string;
}

export interface AmbientLitEdge {
  /** Flat-top hex edge index 0..5 facing an adjacent occupied/active cell. */
  edge: number;
  color: string;
  intensity: number;
}

export interface AmbientHex {
  key: string;
  cx: number;
  cy: number;
  opacity: number;
  honeyFill: number;
  /** 0..1 warm light spill cast from nearby active/occupied chambers. */
  litGlow: number;
  /** Dominant accent color illuminating this empty neighbor cell. */
  litColor: string;
  /** Specific outer edges (0..5) directly adjacent to occupied/active chambers. */
  litEdges: AmbientLitEdge[];
}

export interface HiveLayoutResult {
  R: number;
  Rfit: number;
  zmax: number;
  gap: number;
  G: number;
  mode: HiveDisplayMode;
  stageW: number;
  stageH: number;
  ox: number;
  oy: number;
  cells: PositionedCell[];
  groupBridges: GluedBridge[];
  queenHoney: HiveCellHoney;
  bees: Map<string, PositionedBee>;
  ambientHexes: AmbientHex[];
}

export function axialDistance(q1: number, r1: number, q2: number, r2: number): number {
  const dq = q1 - q2;
  const dr = r1 - r2;
  return (Math.abs(dq) + Math.abs(dq + dr) + Math.abs(dr)) / 2;
}

function buildSpiralCandidates(minCount: number, seed = 13): Array<[number, number]> {
  return buildHorizontalHexCandidates(minCount, seed);
}

function tryGrowAdjacentCluster(
  start: [number, number],
  size: number,
  occupied: ReadonlySet<string>,
  spiralRank: ReadonlyMap<string, number>,
): Array<[number, number]> | null {
  const cluster: Array<[number, number]> = [start];
  const local = new Set<string>([`${start[0]},${start[1]}`]);

  while (cluster.length < size) {
    let best: [number, number] | null = null;
    let bestTouch = -1;
    let bestDist = Infinity;
    let bestRank = Infinity;

    for (const [cq, cr] of cluster) {
      for (const [dq, dr] of HEX_NEIGHBOR_DIRS) {
        const nq = cq + dq;
        const nr = cr + dr;
        const key = `${nq},${nr}`;
        if (occupied.has(key) || local.has(key)) continue;

        let touch = 0;
        for (const [oq, or] of cluster) {
          if (axialDistance(nq, nr, oq, or) === 1) touch += 1;
        }
        const dist = axialDistance(nq, nr, 0, 0);
        const rank = spiralRank.get(key) ?? 1_000_000;
        if (
          touch > bestTouch ||
          (touch === bestTouch && dist < bestDist) ||
          (touch === bestTouch && dist === bestDist && rank < bestRank)
        ) {
          best = [nq, nr];
          bestTouch = touch;
          bestDist = dist;
          bestRank = rank;
        }
      }
    }

    if (!best) return null;
    cluster.push(best);
    local.add(`${best[0]},${best[1]}`);
  }

  return cluster;
}

/**
 * Assign axial hex coordinates around Queen (0,0) while guaranteeing that every multi-cell
 * glued group occupies a connected set of directly adjacent honeycomb cells.
 */
export function assignClusterSlots(cells: readonly HiveCell[]): Array<[number, number]> {
  if (cells.length === 0) return [];
  const seed = hashString([...cells.map((c) => c.id)].sort().join("|")) % 997;
  const hasAnyGluedGroup = cells.some((c) => c.groupPartCount > 1);
  if (!hasAnyGluedGroup) {
    return spiralSlots(cells.length, seed);
  }

  const candidates = buildSpiralCandidates(Math.max(cells.length * 4 + 36, 90), seed);
  const spiralRank = new Map<string, number>();
  candidates.forEach(([q, r], idx) => spiralRank.set(`${q},${r}`, idx));

  const occupied = new Set<string>(["0,0"]);
  const result = new Array<[number, number]>(cells.length);

  // Preserve group order while placing all parts of each group consecutively as an adjacent cluster.
  const groupIndices = new Map<string, number[]>();
  const groupOrder: string[] = [];
  cells.forEach((cell, idx) => {
    let list = groupIndices.get(cell.groupId);
    if (!list) {
      list = [];
      groupIndices.set(cell.groupId, list);
      groupOrder.push(cell.groupId);
    }
    list.push(idx);
  });

  for (const gid of groupOrder) {
    const indices = groupIndices.get(gid)!;
    const size = indices.length;

    let assigned: Array<[number, number]> | null = null;
    for (const cand of candidates) {
      const key = `${cand[0]},${cand[1]}`;
      if (occupied.has(key)) continue;
      if (size === 1) {
        assigned = [cand];
        break;
      }
      const grown = tryGrowAdjacentCluster(cand, size, occupied, spiralRank);
      if (grown) {
        assigned = grown;
        break;
      }
    }

    if (!assigned) {
      assigned = [];
      for (const cand of candidates) {
        const key = `${cand[0]},${cand[1]}`;
        if (occupied.has(key)) continue;
        assigned.push(cand);
        if (assigned.length >= size) break;
      }
    }

    indices.forEach((cellIdx, pIdx) => {
      const coord = assigned![pIdx]!;
      occupied.add(`${coord[0]},${coord[1]}`);
      result[cellIdx] = coord;
    });
  }

  return result;
}

function partitionCellBeesIntoRows(
  bees: readonly SwarmMember[],
  _mode: HiveDisplayMode,
  _R: number,
): SwarmMember[][] {
  const n = bees.length;
  if (n <= 2) return [bees.slice()];
  if (n === 3) {
    // Staggered 2 + 1 triangle uses the full lower hexagon cavity and keeps bees large
    return [bees.slice(0, 2), bees.slice(2)];
  }
  if (n === 4) {
    return [bees.slice(0, 2), bees.slice(2)];
  }
  if (n === 5) {
    // 3 across the wide middle belt + 2 below matching the hex taper
    return [bees.slice(0, 3), bees.slice(3)];
  }
  const perRow = Math.ceil(n / 2);
  return [bees.slice(0, perRow), bees.slice(perRow)];
}

export function computeHiveLayout({
  cells,
  coordinator,
  containerWidth,
  zoomScale,
}: {
  cells: readonly HiveCell[];
  coordinator: SwarmMember | null;
  containerWidth: number;
  zoomScale: number;
}): HiveLayoutResult {
  const slots = assignClusterSlots(cells);
  const ux = (q: number) => 1.5 * q;
  const uy = (q: number, r: number) => 2 * HEX_K * (r + q / 2);

  const xs = [0, ...slots.map(([q]) => ux(q))];
  const ys = [0, ...slots.map(([q, r]) => uy(q, r))];
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  const safeWidth = Math.max(220, Math.floor(containerWidth || 680));
  const spanX = maxX - minX + 2.35;
  const spanY = maxY - minY + 2.35 * HEX_K;

  const maxFitR = safeWidth >= 820 ? 128 : safeWidth >= 600 ? 114 : safeWidth >= 420 ? 96 : 80;
  const sidePad = safeWidth < 360 ? 20 : 32;
  const gapForRadius = (radius: number) => (radius < 34 ? 3 : radius < 54 ? 4 : radius < 86 ? 6 : 8);
  const rawG = Math.max(12, (safeWidth - sidePad) / spanX);
  const estGap = gapForRadius(rawG);
  const rawFit = Math.floor((rawG - estGap / 2) * 10) / 10;
  const minFitR = zoomScale <= 1.001 ? 12 : 20;
  const Rfit = Math.max(minFitR, Math.min(maxFitR, rawFit));
  const zmax = Math.max(1.85, Number((122 / Math.max(20, Rfit)).toFixed(2)));
  const clampedZoom = Math.max(0.7, Math.min(zmax, zoomScale));
  let R = Math.min(148, Rfit * clampedZoom);
  let gap = gapForRadius(R);
  let G = R + gap / 2;
  if (clampedZoom <= 1.001 && Math.ceil(spanX * G + sidePad) > safeWidth) {
    const maxAllowedG = Math.max(12, (safeWidth - sidePad) / spanX);
    R = Math.max(10, Math.floor((maxAllowedG - gap / 2) * 10) / 10);
    gap = gapForRadius(R);
    G = R + gap / 2;
  }
  const mode: HiveDisplayMode = R >= 92 ? "full" : R >= 58 ? "mid" : "tiny";

  const padTop = safeWidth < 360 ? 26 : 38;
  const padBottom = safeWidth < 360 ? 20 : 26;
  const clusterW = Math.ceil(spanX * G + sidePad);
  const clusterH = Math.ceil(spanY * G + padTop + padBottom);
  const stageW = clampedZoom <= 1.001 ? safeWidth : Math.max(safeWidth, clusterW);
  const minH = safeWidth >= 720 ? 340 : 244;
  const stageH = Math.max(minH, clusterH);

  const ox = stageW / 2 - ((maxX + minX) / 2) * G;
  const oy = stageH / 2 - ((maxY + minY) / 2) * G + 6;

  // Royal honey in the Queen's central chamber reflects collective hive productivity (exclude hub to avoid double-counting subthreads).
  const workerCellsForQueen = cells.filter((c) => !c.isHubOrchestrator);
  const totalHiveWork = workerCellsForQueen.reduce((acc, c) => acc + c.honey.workUnits, 0);
  const totalToolCalls = workerCellsForQueen.reduce((acc, c) => acc + c.honey.toolCalls, 0);
  const totalSteps = workerCellsForQueen.reduce((acc, c) => acc + c.honey.steps, 0);
  const totalTokens = workerCellsForQueen.reduce((acc, c) => acc + c.honey.tokens, 0);
  const totalPosts = workerCellsForQueen.reduce((acc, c) => acc + c.honey.posts, 0);
  const totalPeerReq = workerCellsForQueen.reduce((acc, c) => acc + c.honey.peerRequests, 0);
  const totalDone = workerCellsForQueen.reduce((acc, c) => acc + c.honey.doneTasks, 0);
  const coordBonus = coordinator
    ? (coordinator.toolCalls ?? Math.round((coordinator.steps ?? 0) * 0.4)) * 0.45
    : 0;
  const queenWork = Math.round(totalHiveWork + coordBonus);
  const queenScale = Math.max(180, 90 * Math.max(1, workerCellsForQueen.length));
  const queenRatio =
    queenWork <= 0 ? 0 : Math.min(1, Number((1 - Math.exp(-queenWork / queenScale)).toFixed(3)));
  const queenLevel = honeyLevelFromRatio(queenRatio);
  const queenHoney: HiveCellHoney = {
    ratio: queenRatio,
    level: queenLevel,
    stageLabel: HONEY_STAGE_LABELS[queenLevel] ?? "Empty wax",
    sharePct: 100,
    workUnits: queenWork,
    toolCalls: totalToolCalls,
    steps: totalSteps,
    tokens: totalTokens,
    posts: totalPosts,
    peerRequests: totalPeerReq,
    doneTasks: totalDone,
  };

  const qSize: BeeSpriteSize =
    R >= 96 ? "queen" : R >= 68 ? "queen-md" : R >= 42 ? "queen-sm" : "queen-xs";
  const bees = new Map<string, PositionedBee>();
  if (coordinator) {
    bees.set(coordinator.name, {
      x: ox,
      y: oy - (R >= 96 ? R * 0.14 : R >= 68 ? R * 0.12 : R >= 42 ? R * 0.04 : 0),
      member: coordinator,
      queen: true,
      size: qSize,
      showLabel: false,
      maxLabelWidth: Math.floor(R * 1.1),
      cellId: null,
      cellAccent: QUEEN_CELL_ACCENT,
      groupId: null,
      groupSize: 1,
    });
  }

  const positionedCells: PositionedCell[] = [];
  cells.forEach((cell, idx) => {
    const slot = slots[idx];
    if (!slot) return;
    const [q, r] = slot;
    const cx = ox + ux(q) * G;
    const cy = oy + uy(q, r) * G;

    const titleFontSize = mode === "full" ? (R >= 110 ? 11.5 : 10.5) : mode === "mid" ? 9.5 : 8.5;
    const titleLineHeight = titleFontSize + 2.5;
    const topOffset = mode === "full" ? 20 : mode === "mid" ? 15 : 14;
    const titleStartY = cy - HEX_K * R + topOffset;

    const dy1 = titleStartY - cy;
    const dy2 = titleStartY + titleLineHeight - cy;
    const marginX = mode === "full" ? 22 : 16;
    const chord1 = Math.max(24, hexChordWidth(R, dy1) - marginX);
    const chord2 = Math.max(24, hexChordWidth(R, dy2) - marginX);

    const titleLines =
      mode === "tiny" && R < 44
        ? []
        : wrapHexTitle(cell.title, chord1, chord2, titleFontSize, mode === "tiny" ? 1 : 2);

    const lastLineY = titleStartY + Math.max(0, titleLines.length - 1) * titleLineHeight;
    const pillY =
      titleLines.length > 0
        ? lastLineY + (mode === "full" ? 13 : mode === "mid" ? 10 : 10)
        : cy - R * 0.32;

    let overflowPill: OverflowPill | null = null;
    const beeTop = pillY + (mode === "full" ? 11 : mode === "mid" ? 8 : 8);
    const beeBot = cy + HEX_K * R - (mode === "full" ? 11 : 8);
    const beeZoneH = Math.max(20, beeBot - beeTop);
    const beeMidY = (beeTop + beeBot) / 2;

    if (cell.isHubOrchestrator && cell.bees.length > 0) {
      const hub = cell.bees[0]!;
      bees.set(hub.name, {
        x: cx,
        y: mode === "tiny" ? cy + R * 0.1 : beeTop + beeZoneH * 0.52,
        member: hub,
        queen: true,
        size: qSize,
        showLabel: false,
        maxLabelWidth: Math.floor(R * 1.1),
        cellId: cell.id,
        cellAccent: QUEEN_CELL_ACCENT,
        groupId: cell.groupId,
        groupSize: 1,
      });
    } else if (cell.bees.length > 0) {
      if (mode === "tiny") {
        if (R >= 28) {
          const first = cell.bees[0]!;
          bees.set(first.name, {
            x: cx,
            y:
              R < 40
                ? cy + R * 0.1
                : Math.min(beeBot - 8, Math.max(beeTop + 8, cy + R * 0.14)),
            member: first,
            queen: false,
            size: "xs",
            showLabel: false,
            maxLabelWidth: 0,
            cellId: cell.id,
            cellAccent: cell.cellAccent,
            groupId: cell.groupId,
            groupSize: cell.bees.length,
          });
          if (cell.bees.length > 1 && R >= 42) {
            overflowPill = {
              cellId: cell.id,
              x: cx,
              y: cy + HEX_K * R - 11,
              count: cell.bees.length - 1,
              maxWidth: 36,
            };
          }
        }
      } else {
        // Render EVERY bee in the chamber (groups > 5 already split into glued adjacent cells).
        // Spread bees generously across the full chamber height and keep sprites large & legible.
        const rows = partitionCellBeesIntoRows(cell.bees, mode, R);
        const spriteSize: BeeSpriteSize =
          mode === "full"
            ? cell.bees.length <= 2
              ? "md"
              : cell.bees.length <= 4 && R >= 104
                ? "md"
                : "sm"
            : cell.bees.length <= 2 && R >= 78
              ? "md"
              : cell.bees.length <= 2 && R >= 66
                ? "sm"
                : R >= 84
                  ? "sm"
                  : "xs";

        const spriteHalfH = spriteSize === "md" ? 18 : spriteSize === "sm" ? 13.5 : 9;
        const labelPadBottom = spriteSize === "md" ? 26 : spriteSize === "sm" ? 21 : 16;
        const topClamp = beeTop + spriteHalfH * 0.72;
        const botClamp = beeBot - Math.max(9, labelPadBottom * 0.56);
        const usableH = Math.max(24, botClamp - topClamp);

        const rowYs =
          rows.length === 1
            ? [beeTop + beeZoneH * 0.46]
            : [topClamp + usableH * 0.12, topClamp + usableH * 0.88];

        rows.forEach((row, rIdx) => {
          const rowY = rowYs[rIdx] ?? beeMidY;
          const tightChord = Math.min(
            hexChordWidth(R, rowY - cy),
            hexChordWidth(R, rowY + labelPadBottom - cy),
          );
          const rowChord = Math.max(46, tightChord - (mode === "full" ? 12 : 8));
          const maxSpacing =
            mode === "full"
              ? spriteSize === "md"
                ? 112
                : 92
              : spriteSize === "sm"
                ? 76
                : 66;
          const spacingX = row.length === 1 ? 0 : Math.min(rowChord / row.length, maxSpacing);
          const slotMaxW =
            row.length === 1
              ? Math.floor(Math.min(rowChord - 6, mode === "full" ? 160 : 110))
              : Math.floor(Math.max(0, spacingX - 6));

          row.forEach((member, cIdx) => {
            const ix = cx + (cIdx - (row.length - 1) / 2) * spacingX;
            bees.set(member.name, {
              x: ix,
              y: rowY,
              member,
              queen: false,
              size: spriteSize,
              showLabel: slotMaxW >= 32,
              maxLabelWidth: slotMaxW,
              cellId: cell.id,
              cellAccent: cell.cellAccent,
              groupId: cell.groupId,
              groupSize: cell.bees.length,
            });
          });
        });
      }
    }

    positionedCells.push({
      cell,
      q,
      r,
      cx,
      cy,
      titleLines,
      titleFontSize,
      titleStartY,
      titleLineHeight,
      pillY,
      overflowPill,
    });
  });

  // Compute molten honey bridges connecting adjacent parts of the same glued logical group.
  const groupBridges: GluedBridge[] = [];
  for (let i = 0; i < positionedCells.length; i += 1) {
    const a = positionedCells[i]!;
    if (a.cell.groupPartCount <= 1) continue;
    for (let j = i + 1; j < positionedCells.length; j += 1) {
      const b = positionedCells[j]!;
      if (a.cell.groupId !== b.cell.groupId) continue;
      if (axialDistance(a.q, a.r, b.q, b.r) !== 1) continue;
      groupBridges.push({
        id: `${a.cell.id}--${b.cell.id}`,
        groupId: a.cell.groupId,
        accent: a.cell.cellAccent,
        x1: a.cx,
        y1: a.cy,
        x2: b.cx,
        y2: b.cy,
        partA: a.cell.id,
        partB: b.cell.id,
      });
    }
  }

  // Ambient decorative honeycomb cells extending the exact axial hex lattice across the stage.
  // Also compute light spill cast by active/occupied chambers onto immediately neighboring dark empty cells.
  const occupied = new Set<string>(["0,0"]);
  const activeCoords: Array<[number, number]> = [[0, 0]];
  const hasBusyCell = positionedCells.some((pc) => pc.cell.tone === "busy");
  const coordSt = coordinator ? resolveBeeState(coordinator) : "waiting";
  const queenStrength =
    coordSt === "working" || coordSt === "thinking"
      ? 1.0
      : hasBusyCell
        ? 0.78
        : coordSt === "waiting"
          ? 0.45
          : 0.28;

  const emitters: Array<{ q: number; r: number; strength: number; color: string }> = [
    { q: 0, r: 0, strength: queenStrength, color: QUEEN_CELL_ACCENT },
  ];
  for (const pc of positionedCells) {
    occupied.add(`${pc.q},${pc.r}`);
    activeCoords.push([pc.q, pc.r]);
    const strength =
      pc.cell.tone === "busy"
        ? 1.0
        : pc.cell.tone === "bad"
          ? 0.72
          : pc.cell.tone === "warn"
            ? 0.52
            : pc.cell.tone === "done"
              ? 0.34
              : 0.24;
    const color = pc.cell.tone === "bad" ? "#F87171" : pc.cell.cellAccent;
    emitters.push({ q: pc.q, r: pc.r, strength, color });
  }

  // Exact mapping from neighbor axial delta (emitter - ambient) to flat-top hex edge index 0..5.
  const neighborEdgeIndex = (dq: number, dr: number): number => {
    if (dq === 1 && dr === 0) return 0; // 0° -> 60° (lower-right)
    if (dq === 0 && dr === 1) return 1; // 60° -> 120° (bottom)
    if (dq === -1 && dr === 1) return 2; // 120° -> 180° (lower-left)
    if (dq === -1 && dr === 0) return 3; // 180° -> 240° (upper-left)
    if (dq === 0 && dr === -1) return 4; // 240° -> 300° (top)
    if (dq === 1 && dr === -1) return 5; // 300° -> 0° (upper-right)
    return -1;
  };

  const ambientHexes: AmbientHex[] = [];
  const qMin = Math.max(-9, Math.floor((-R - ox) / (1.5 * G)) - 1);
  const qMax = Math.min(9, Math.ceil((stageW + R - ox) / (1.5 * G)) + 1);
  const halfStageX = stageW / 2;
  const halfStageY = stageH / 2;
  const maxRad = Math.hypot(halfStageX, halfStageY) || 1;

  const maxAmbientDist = 5;
  for (let q = qMin; q <= qMax; q += 1) {
    const rMin = Math.max(-9, Math.floor((-HEX_K * R - oy) / (2 * HEX_K * G) - q / 2) - 1);
    const rMax = Math.min(9, Math.ceil((stageH + HEX_K * R - oy) / (2 * HEX_K * G) - q / 2) + 1);
    for (let r = rMin; r <= rMax; r += 1) {
      const key = `${q},${r}`;
      if (occupied.has(key)) continue;
      let minDist = Infinity;
      let rawGlow = 0;
      let bestContrib = 0;
      let litColor = QUEEN_CELL_ACCENT;
      const litEdges: AmbientLitEdge[] = [];

      for (const em of emitters) {
        const d = axialDistance(q, r, em.q, em.r);
        if (d < minDist) minDist = d;
        if (d === 1) {
          const contrib = em.strength;
          rawGlow += contrib;
          if (contrib > bestContrib) {
            bestContrib = contrib;
            litColor = em.color;
          }
          const edge = neighborEdgeIndex(em.q - q, em.r - r);
          if (edge >= 0 && contrib >= 0.22) {
            litEdges.push({
              edge,
              color: em.color,
              intensity: Number(Math.min(1, contrib).toFixed(2)),
            });
          }
        } else if (d === 2) {
          const contrib = em.strength * 0.34;
          rawGlow += contrib;
          if (contrib > bestContrib) {
            bestContrib = contrib;
            litColor = em.color;
          }
        } else if (d === 3) {
          rawGlow += em.strength * 0.09;
        }
      }
      if (minDist > maxAmbientDist) continue;
      const cx = ox + ux(q) * G;
      const cy = oy + uy(q, r) * G;
      if (cx < -R * 1.1 || cx > stageW + R * 1.1 || cy < -R * 1.1 || cy > stageH + R * 1.1) continue;
      const radialNorm = Math.hypot(cx - halfStageX, cy - halfStageY) / maxRad;
      const distFade = Math.max(0.16, 1 - (minDist - 1) * 0.2);
      const edgeFade = Math.max(0.16, 1 - radialNorm * 0.56);
      const litGlow = Number(Math.min(1, 1 - Math.exp(-rawGlow * 0.85)).toFixed(2));
      const opacity = Number(Math.min(0.92, Math.max(distFade * edgeFade, litGlow * 0.82)).toFixed(2));
      ambientHexes.push({ key, cx, cy, opacity, honeyFill: 0, litGlow, litColor, litEdges });
    }
  }

  return {
    R,
    Rfit,
    zmax,
    gap,
    G,
    mode,
    stageW,
    stageH,
    ox,
    oy,
    cells: positionedCells,
    groupBridges,
    queenHoney,
    bees,
    ambientHexes,
  };
}

export type HiveLinkIntent = "dispatch" | "done" | "handoff" | "wait";

export interface HiveLink {
  id: string;
  from: string;
  to: string;
  /** Hex accent color of the sender's chamber ("#FCD34D" for coordinator). */
  fromColor: string;
  kind: "beam" | "wait";
  intent: HiveLinkIntent;
  label: string;
  /** True ONLY when live communication is happening right now between these specific agents. */
  active: boolean;
  recency: number;
  seq: number;
}

const WAIT_ASK_RE = /\?|could you|can you|please|ping me|waiting on|подтверди|проверь|глянь/i;
const LEADING_STATUS_DONE_RE = /^(?:(?:@[a-z0-9][a-z0-9_-]*[\s,:–—-]*)*)(?:\*\*|\*|_)*\[done\]/i;
const LEADING_STATUS_STALL_RE = /^(?:(?:@[a-z0-9][a-z0-9_-]*[\s,:–—-]*)*)(?:\*\*|\*|_)*\[stall\]/i;
const MAX_BEAM_LINKS = 16;
const LIVE_EXCHANGE_WINDOW_MS = 90_000;

/**
 * Matches genuine `[done]` status reports while ignoring task briefs and instructional quotes
 * such as "Post `@coordinator [done]` when finished".
 */
export function isDoneStatusMessage(msg: Pick<SwarmMessage, "text" | "kind">): boolean {
  if (msg.kind === "brief") return false;
  return LEADING_STATUS_DONE_RE.test(msg.text.trim());
}

/**
 * Matches genuine `[stall]` alerts while ignoring task briefs and instructional quotes.
 */
export function isStallStatusMessage(msg: Pick<SwarmMessage, "text" | "kind">): boolean {
  if (msg.kind === "brief") return false;
  return LEADING_STATUS_STALL_RE.test(msg.text.trim());
}
const LIVE_DONE_COORD_WINDOW_MS = 180_000;
const LIVE_DISPATCH_WINDOW_MS = 5 * 60_000;
const FALLBACK_LOCAL_TS_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/;

function undirectedPairKey(a: string, b: string): string {
  return a < b ? `${a}<->${b}` : `${b}<->${a}`;
}

function isActiveBeeState(state: BeeVisualState): boolean {
  return state === "working" || state === "thinking";
}

function resolveMessageTimeMs(msg: SwarmMessage): number | null {
  if (typeof msg.timeMs === "number" && Number.isFinite(msg.timeMs)) return msg.timeMs;
  if (!msg.time) return null;
  const trimmed = msg.time.trim();
  const local = FALLBACK_LOCAL_TS_RE.exec(trimmed);
  if (local) {
    const ms = new Date(
      Number(local[1]),
      Number(local[2]) - 1,
      Number(local[3]),
      Number(local[4]),
      Number(local[5]),
      Number(local[6]),
    ).getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function extractLeadingTokens(text: string): string[] {
  const tokens: string[] = [];
  let rest = text.trimStart();
  while (rest.startsWith("@")) {
    const m = LEADING_MENTION_STEP_RE.exec(rest);
    if (!m?.[1]) break;
    tokens.push(m[1]);
    rest = rest.slice(m[0].length);
    const sep = /^[\s,]+/.exec(rest);
    if (!sep) break;
    rest = rest.slice(sep[0].length);
  }
  return tokens;
}

function mentionsMemberOrGroup(text: string, memberName: string): boolean {
  if (swarmMentionPattern(memberName).test(text)) return true;
  const prefix = numberedGroupPrefix(memberName);
  return prefix !== null && swarmMentionPattern(prefix).test(text);
}

function mentionsSubthreadRecipient(text: string, memberName: string): boolean {
  const leading = extractLeadingTokens(text);
  if (leading.length === 0) return false;
  const targetLower = memberName.toLowerCase();
  const prefixLower = numberedGroupPrefix(memberName)?.toLowerCase() ?? null;
  return leading.some((tok) => {
    const lower = tok.toLowerCase();
    return lower === targetLower || (prefixLower !== null && lower === prefixLower);
  });
}

function classifyBeamIntent(
  msg: SwarmMessage,
  fromIsCoord: boolean,
  toIsCoord: boolean,
): { intent: Exclude<HiveLinkIntent, "wait">; label: string } {
  if (msg.kind === "brief") {
    return { intent: "dispatch", label: "brief" };
  }
  if (isDoneStatusMessage(msg)) {
    return { intent: "done", label: "done ✓" };
  }
  if (fromIsCoord) {
    return { intent: "dispatch", label: "task" };
  }
  if (toIsCoord) {
    return { intent: "done", label: "report" };
  }
  return { intent: "handoff", label: "handoff" };
}

export function computeHiveLinks(
  data: SwarmBoardSnapshot,
  beePositions: ReadonlyMap<string, PositionedBee>,
  nowMsOverride?: number,
): HiveLink[] {
  const nowMs = nowMsOverride ?? data.generatedAtMs ?? Date.now();
  const links: HiveLink[] = [];
  const seenUndirectedPairs = new Set<string>();
  const memberByName = new Map(data.members.map((m) => [m.name, m]));
  const coordNames = new Set(
    data.members
      .filter((m) => m.role === "coordinator" || m.name === "coordinator" || m.role === "hub")
      .map((m) => m.name),
  );
  const resolveFromColor = (fromName: string): string => {
    if (coordNames.has(fromName)) return QUEEN_LINK_COLOR;
    return beePositions.get(fromName)?.cellAccent ?? "#F59E0B";
  };

  // Track latest [done] message seq per agent so completed dispatches stop showing as active.
  const latestDoneSeqByAgent = new Map<string, number>();
  const lastPostByAgent = new Map<string, SwarmMessage>();
  const maxSeqByAgent = new Map<string, number>();
  for (const msg of data.messages) {
    lastPostByAgent.set(msg.agent, msg);
    maxSeqByAgent.set(msg.agent, Math.max(maxSeqByAgent.get(msg.agent) ?? -1, msg.seq));
    if (isDoneStatusMessage(msg)) {
      latestDoneSeqByAgent.set(msg.agent, Math.max(latestDoneSeqByAgent.get(msg.agent) ?? -1, msg.seq));
    }
  }

  const RECENT_HISTORY_WINDOW = 16;
  const ACTIVE_LOOKBACK_WINDOW = 48;
  const subthreadMsgs = data.messages.filter((m) => m.channel === "subthread");
  const nativeMsgs = data.messages.filter((m) => m.channel !== "subthread");
  const recentHistorySeqs = new Set<number>();
  let recentMsgs: SwarmMessage[];
  if (subthreadMsgs.length > 0 && nativeMsgs.length > 0) {
    for (const msg of [...nativeMsgs.slice(-RECENT_HISTORY_WINDOW), ...subthreadMsgs.slice(-RECENT_HISTORY_WINDOW)]) {
      recentHistorySeqs.add(msg.seq);
    }
    const seenSeq = new Set<number>();
    const combined: SwarmMessage[] = [];
    for (const msg of [...nativeMsgs.slice(-ACTIVE_LOOKBACK_WINDOW), ...subthreadMsgs.slice(-ACTIVE_LOOKBACK_WINDOW)]) {
      if (seenSeq.has(msg.seq)) continue;
      seenSeq.add(msg.seq);
      combined.push(msg);
    }
    combined.sort((a, b) => b.seq - a.seq);
    recentMsgs = combined;
  } else {
    for (const msg of data.messages.slice(-RECENT_HISTORY_WINDOW)) {
      recentHistorySeqs.add(msg.seq);
    }
    recentMsgs = data.messages.slice(-ACTIVE_LOOKBACK_WINDOW).reverse();
  }
  const MAX_HISTORICAL_LINKS = 24;
  const latestTargetedSeq = new Map<string, number>();
  let activeBeamCount = 0;
  let historicalBeamCount = 0;

  for (
    let recencyIdx = 0;
    recencyIdx < recentMsgs.length &&
    (activeBeamCount < MAX_BEAM_LINKS || historicalBeamCount < MAX_HISTORICAL_LINKS);
    recencyIdx += 1
  ) {
    const msg = recentMsgs[recencyIdx]!;
    const inRecentHistory = recentHistorySeqs.has(msg.seq);
    const fromMember = memberByName.get(msg.agent);
    if (!fromMember || !beePositions.has(msg.agent)) continue;
    const fromIsCoord = coordNames.has(msg.agent);
    const fromState = resolveBeeState(fromMember);
    const msgMs = resolveMessageTimeMs(msg);
    const ageMs = msgMs !== null ? Math.max(0, nowMs - msgMs) : null;

    for (const target of data.members) {
      if (activeBeamCount >= MAX_BEAM_LINKS && historicalBeamCount >= MAX_HISTORICAL_LINKS) break;
      if (target.name === msg.agent || !beePositions.has(target.name)) continue;
      // BB subthread prose/reports never initiate arbitrary peer @mentions via body text; match leading addressees only.
      const mentioned =
        msg.channel === "subthread"
          ? mentionsSubthreadRecipient(msg.text, target.name)
          : mentionsMemberOrGroup(msg.text, target.name);
      if (!mentioned) continue;

      const pairKey = undirectedPairKey(msg.agent, target.name);
      if (seenUndirectedPairs.has(pairKey)) continue;

      const toIsCoord = coordNames.has(target.name);
      const toState = resolveBeeState(target);
      const { intent, label } = classifyBeamIntent(msg, fromIsCoord, toIsCoord);
      const isLatestToTarget = !latestTargetedSeq.has(target.name);

      const targetDoneAfter = (latestDoneSeqByAgent.get(target.name) ?? -1) > msg.seq;
      const anyLive = fromState !== "stopped" || toState !== "stopped";
      const recentLiveExchange = anyLive && ageMs !== null && ageMs <= LIVE_EXCHANGE_WINDOW_MS;
      const activeTaskInFlight =
        (intent === "dispatch" || intent === "handoff") &&
        isActiveBeeState(toState) &&
        isLatestToTarget &&
        !targetDoneAfter;
      const coordWorkingOnDone =
        intent === "done" &&
        toIsCoord &&
        isActiveBeeState(toState) &&
        ageMs !== null &&
        ageMs <= LIVE_DONE_COORD_WINDOW_MS;
      const livePostingNow =
        isActiveBeeState(fromState) &&
        toState !== "stopped" &&
        activeBeamCount === 0 &&
        Boolean(fromMember.activity && /post|board|swarm/i.test(fromMember.activity)) &&
        (ageMs === null || ageMs <= LIVE_DISPATCH_WINDOW_MS);

      const active =
        anyLive && (recentLiveExchange || activeTaskInFlight || coordWorkingOnDone || livePostingNow);

      if (!active && !inRecentHistory) continue;

      seenUndirectedPairs.add(pairKey);
      if (isLatestToTarget) latestTargetedSeq.set(target.name, msg.seq);

      if (active) {
        if (activeBeamCount >= MAX_BEAM_LINKS) continue;
        links.push({
          id: `beam-${msg.seq}-${msg.agent}-${target.name}`,
          from: msg.agent,
          to: target.name,
          fromColor: resolveFromColor(msg.agent),
          kind: "beam",
          intent,
          label,
          active: true,
          recency: activeBeamCount,
          seq: msg.seq,
        });
        activeBeamCount += 1;
      } else {
        if (historicalBeamCount >= MAX_HISTORICAL_LINKS) continue;
        links.push({
          id: `beam-${msg.seq}-${msg.agent}-${target.name}`,
          from: msg.agent,
          to: target.name,
          fromColor: resolveFromColor(msg.agent),
          kind: "beam",
          intent,
          label,
          active: false,
          recency: historicalBeamCount,
          seq: msg.seq,
        });
        historicalBeamCount += 1;
      }
    }
  }

  // Waiting-on arcs: ONLY when pair not already linked, asker is waiting, and target is alive and hasn't replied yet.
  for (const member of data.members) {
    if (resolveBeeState(member) !== "waiting" || !beePositions.has(member.name)) continue;
    const lp = lastPostByAgent.get(member.name);
    if (!lp || !WAIT_ASK_RE.test(lp.text)) continue;
    for (const target of data.members) {
      if (target.name === member.name || !beePositions.has(target.name)) continue;
      const targetState = resolveBeeState(target);
      if (targetState !== "working" && targetState !== "thinking" && targetState !== "waiting") continue;
      if (!swarmMentionPattern(target.name).test(lp.text)) continue;
      const targetMaxSeq = maxSeqByAgent.get(target.name) ?? -1;
      if (targetMaxSeq > lp.seq) continue;
      const pairKey = undirectedPairKey(member.name, target.name);
      if (seenUndirectedPairs.has(pairKey)) continue;
      seenUndirectedPairs.add(pairKey);
      links.push({
        id: `wait-${lp.seq}-${member.name}-${target.name}`,
        from: member.name,
        to: target.name,
        fromColor: resolveFromColor(member.name),
        kind: "wait",
        intent: "wait",
        label: "waiting",
        active: isActiveBeeState(targetState),
        recency: 0,
        seq: lp.seq,
      });
      break;
    }
  }

  return links;
}

export interface BoardTicket {
  id: string;
  /** Originating task/brief message paired with replies, or null for standalone posts. */
  task: SwarmMessage | null;
  /** Target agent who received `task` (e.g. "rate-fixer"), or null for standalone posts. */
  targetAgent: string | null;
  /** Replies attached to `task` (or `[standaloneMessage]` when `task === null`). */
  replies: SwarmMessage[];
  /** Highest seq in this ticket (used for chronological / newest-first ordering). */
  latestSeq: number;
  /** Lowest seq in this ticket. */
  firstSeq: number;
  /** True when a newer ticket was subsequently opened for the same targetAgent. */
  superseded?: boolean;
}

const BROADCAST_MENTION_RE = /(?<![\p{L}\p{N}_@-])@(?:all|everyone|here)\b/iu;
const BROADCAST_TOKEN_RE = /^(?:all|everyone|here)$/i;
const LEADING_MENTION_STEP_RE = /^@([\p{L}\p{N}][\p{L}\p{N}_-]*)(?![\p{L}\p{N}_-])/u;
const CODE_SPAN_OR_FENCE_RE = /```[\s\S]*?```|`[^`\n]+`/g;

/**
 * Groups linear board messages into ticket cards where each single-target task/brief
 * sits as a collapsible header inside the same card as the target agent's reply(s).
 * Multi-target broadcasts, coordinator summaries, and self-notes stay standalone cards.
 */
export function buildBoardTickets(
  messages: readonly SwarmMessage[],
  members: readonly SwarmMember[],
): BoardTicket[] {
  if (messages.length === 0) return [];

  // Build known agent lookup from roster + message authors
  const knownByLower = new Map<string, string>();
  for (const m of members) knownByLower.set(m.name.toLowerCase(), m.name);
  for (const msg of messages) {
    if (!knownByLower.has(msg.agent.toLowerCase())) {
      knownByLower.set(msg.agent.toLowerCase(), msg.agent);
    }
  }
  const allNames = [...knownByLower.values()];
  const coordNames = new Set<string>(["coordinator"]);
  for (const m of members) {
    if (m.role === "coordinator" || m.name.toLowerCase() === "coordinator" || m.role === "hub") {
      coordNames.add(m.name.toLowerCase());
    }
  }
  const coordNameList = [...coordNames].map((lower) => knownByLower.get(lower) ?? lower);

  // Parse leading @mentions at the very start of the message (e.g. "@board-auditor ..." or "@a, @b ...").
  // Leading mentions identify the intended addressee(s) unambiguously even when a brief's body
  // references peer handoff agents or quotes `@all` inside instructions.
  const resolveSingleWorkerTarget = (text: string, author: string): string | null => {
    const authorLower = author.toLowerCase();
    const leading = extractLeadingTokens(text);
    if (leading.length > 0) {
      if (leading.some((tok) => BROADCAST_TOKEN_RE.test(tok))) return null;
      const leadingWorkers: string[] = [];
      const seenLeading = new Set<string>();
      for (const tok of leading) {
        const lower = tok.toLowerCase();
        if (lower === authorLower || coordNames.has(lower)) continue;
        const canonical = knownByLower.get(lower);
        if (canonical && !seenLeading.has(lower)) {
          seenLeading.add(lower);
          leadingWorkers.push(canonical);
        }
      }
      // Multiple leading mentions (e.g. "@a @b ..." or "@a, @coord ...") is multi-addressed, not a 1:1 ticket.
      if (leading.length > 1) return null;
      return leadingWorkers.length === 1 ? leadingWorkers[0]! : null;
    }

    // No leading mention: fall back to scanning non-code body text for a single unambiguous worker target.
    const unquoted = text.replace(CODE_SPAN_OR_FENCE_RE, " ");
    if (BROADCAST_MENTION_RE.test(unquoted)) return null;
    const found: string[] = [];
    const seen = new Set<string>();
    for (const name of allNames) {
      const lower = name.toLowerCase();
      if (lower === authorLower || coordNames.has(lower) || seen.has(lower)) continue;
      if (swarmMentionPattern(name).test(unquoted)) {
        seen.add(lower);
        found.push(name);
      }
    }
    return found.length === 1 ? found[0]! : null;
  };

  const sorted = [...messages].sort((a, b) => a.seq - b.seq);
  const tickets: BoardTicket[] = [];
  const openByTarget = new Map<string, BoardTicket>();

  const openTicket = (msg: SwarmMessage, target: string) => {
    const key = target.toLowerCase();
    const prev = openByTarget.get(key);
    if (prev) prev.superseded = true;
    const ticket: BoardTicket = {
      id: `ticket-${msg.seq}-${target}`,
      task: msg,
      targetAgent: target,
      replies: [],
      firstSeq: msg.seq,
      latestSeq: msg.seq,
    };
    tickets.push(ticket);
    openByTarget.set(key, ticket);
  };

  for (const msg of sorted) {
    const isCoord = coordNames.has(msg.agent.toLowerCase());
    const isDoneOrStall = isDoneStatusMessage(msg) || isStallStatusMessage(msg);
    const singleTarget = resolveSingleWorkerTarget(msg.text, msg.agent);
    const mentionsCoord =
      !isCoord && coordNameList.some((cName) => swarmMentionPattern(cName).test(msg.text));
    const isBrief = msg.kind === "brief";

    // 1. Explicit brief or single-target task assignment
    if (isBrief && singleTarget !== null) {
      openTicket(msg, singleTarget);
      continue;
    }

    if (isCoord && !isDoneOrStall && singleTarget !== null) {
      const existing = openByTarget.get(singleTarget.toLowerCase());
      // Open a new task ticket when target has no pending brief or already replied to the previous one
      if (!existing || existing.replies.length > 0) {
        openTicket(msg, singleTarget);
        continue;
      }
    }

    // 2. Peer-to-peer single-target request (worker A asks worker B, not a [done] report back to coordinator)
    if (!isCoord && !isDoneOrStall && !mentionsCoord && singleTarget !== null) {
      const existingTarget = openByTarget.get(singleTarget.toLowerCase());
      if (!existingTarget || existingTarget.replies.length > 0) {
        openTicket(msg, singleTarget);
        continue;
      }
    }

    // 3. Reply from a worker who has an open assigned task/brief ticket
    const openForAuthor = !isCoord ? openByTarget.get(msg.agent.toLowerCase()) : undefined;
    if (openForAuthor) {
      openForAuthor.replies.push(msg);
      openForAuthor.latestSeq = Math.max(openForAuthor.latestSeq, msg.seq);
      continue;
    }

    // 4. Standalone message (coordinator broadcasts, summaries, self-notes, unmatched posts)
    tickets.push({
      id: `post-${msg.seq}-${msg.agent}`,
      task: null,
      targetAgent: null,
      replies: [msg],
      firstSeq: msg.seq,
      latestSeq: msg.seq,
    });
  }

  // Keep strict chronological order by task issuance (firstSeq), so #1, #2, #3 never jump around
  tickets.sort((a, b) => a.firstSeq - b.firstSeq || a.latestSeq - b.latestSeq);
  return tickets;
}

export type BoardTicketStatus = "active" | "done" | "note";

/** Classifies a board ticket's live status for real-time Board filtering and badges. */
export function classifyBoardTicketStatus(
  ticket: BoardTicket,
  membersByName: ReadonlyMap<string, SwarmMember>,
): BoardTicketStatus {
  if (!ticket.task) {
    const solo = ticket.replies[0];
    if (solo && (isDoneStatusMessage(solo) || isStallStatusMessage(solo))) return "done";
    return "note";
  }
  const hasDoneReply = ticket.replies.some((r) => isDoneStatusMessage(r));
  if (hasDoneReply) return "done";
  const target = ticket.targetAgent ? membersByName.get(ticket.targetAgent) : undefined;
  const isTargetObserver =
    (ticket.targetAgent !== null && ROLE_OBSERVER_RE.test(ticket.targetAgent)) ||
    target?.role === "monitor" ||
    target?.role === "narrator";
  if (ticket.superseded) {
    return isTargetObserver && ticket.replies.length === 0 ? "note" : "done";
  }
  if (target) {
    const st = resolveBeeState(target);
    if (st === "stopped") return "done";
    if (isTargetObserver && st === "waiting") return "note";
    if (target.kind === "bb-thread" && st === "waiting" && ticket.replies.length > 0) return "done";
    if (st === "working" || st === "thinking" || st === "waiting") return "active";
  } else if (isTargetObserver) {
    return "note";
  }
  return ticket.replies.length > 0 ? "done" : "active";
}
