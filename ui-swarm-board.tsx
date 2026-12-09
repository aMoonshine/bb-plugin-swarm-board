import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  Markdown,
  experimental_ProviderIcon,
  experimental_useProviders,
  experimental_useTabVisible,
  useBbNavigate,
  useRpc,
  type ExperimentalThreadTabProps,
} from "@get-bb/plugin-sdk/app";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, EmptyStatePanel } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  swarmMentionPattern,
  swarmRpcContract,
  type SwarmBoardSnapshot,
  type SwarmMember,
  type SwarmMessage,
  type SwarmScreenshot,
  type SwarmThreadSummary,
} from "./swarm-contract.js";
import {
  getAllKnownSwarms,
  getCachedSwarmSnapshot,
  getThreadDisplayTitle,
  isSwarmDisabled,
  notifyHostThreadChanged,
  recordSwarmSnapshot,
  resolveDisplayedSwarmThreadId,
  resolveOwnThreadSwarmId,
  selectSwarmInPanel,
  useSwarmStoreTick,
} from "./swarm-store.js";
import {
  beeDataUrl,
  beeTileStyle,
  PixelBee,
  type HarnessProviderMeta,
} from "./bee-sprites.js";
import {
  buildBoardTickets,
  buildHiveCells,
  buildMemberDigests,
  classifyBoardTicketStatus,
  countArchivedUnplannedWorkers,
  isDoneStatusMessage,
  isStallStatusMessage,
  shortModelName,
  type BoardTicket,
  type BoardTicketStatus,
} from "./hive-layout.js";
import {
  formatBeeStatusText,
  HexHiveMap,
  HiveTeamSection,
  memberSpeciesAndProvider,
  resolveBeeState,
  useHiveRootVisualProps,
} from "./hive-map.js";

const LIVE_POLL_MS = 1200;
const IDLE_POLL_MS = 3200;
const BRIEF_COLLAPSED_MAX_PX = 116; // ~5 readable lines at 11.5px text

function snapshotSignature(snap: SwarmBoardSnapshot | null): string {
  if (!snap) return "null";
  const mSig = snap.members
    .map(
      (m) =>
        `${m.name}:${m.kind ?? ""}:${m.providerId ?? ""}:${m.model ?? ""}:${m.displayTitle ?? ""}:${m.phase}:${m.wakeMode ?? ""}:${m.killed ? 1 : 0}:${m.turnEnded === false ? "W" : m.turnEnded === true ? "T" : "?"}:${m.activityKind ?? ""}:${m.activity ?? ""}:${m.steps ?? 0}:${m.toolCalls ?? 0}:${m.inputTokens ?? 0}:${m.outputTokens ?? 0}:${m.lastActiveAtMs ?? 0}:${m.lastError ?? ""}`,
    )
    .join("|");
  const lastMsg = snap.messages[snap.messages.length - 1];
  const wsSig = (snap.workstreams ?? []).map((w) => `${w.id}:${w.state}`).join(",");
  const planSig = (snap.plan?.threads ?? []).map((t) => `${t.id}:${t.title}:${t.tasks.join(",")}`).join(";");
  return `${snap.exists ? 1 : 0}|${snap.rootThreadId ?? ""}|${snap.hasNativeSwarm ? 1 : 0}|${snap.hasSubthreads ? 1 : 0}|${snap.title ?? ""}|${snap.headline ?? ""}|${snap.totalMessages}|${lastMsg?.seq ?? 0}:${lastMsg?.agent ?? ""}:${lastMsg?.text.length ?? 0}|${snap.screenshots.length}|${snap.plan?.goalTitle ?? ""}|${snap.plan?.goalLine ?? ""}|${planSig}|${wsSig}|${mSig}`;
}

export function SwarmGlyph({
  className,
  activeCore = false,
}: {
  className?: string;
  activeCore?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M21.8 12 16.9 20.5H7.1L2.2 12 7.1 3.5h9.8L21.8 12Z" />
      <path
        d="M16.5 12 14.25 15.9H9.75L7.5 12 9.75 8.1h4.5L16.5 12Z"
        strokeWidth={activeCore ? "1.1" : "1.4"}
        fill={activeCore ? "#fbbf24" : "none"}
        stroke={activeCore ? "#fef08a" : "currentColor"}
        opacity={activeCore ? 1 : 0.65}
      />
    </svg>
  );
}

function SwarmSwitcherBar({
  swarms,
  selectedThreadId,
  hostThreadId,
  onSelect,
}: {
  swarms: readonly SwarmThreadSummary[];
  selectedThreadId: string;
  hostThreadId: string | null;
  onSelect: (threadId: string) => void;
}) {
  if (swarms.length === 0) return null;
  const hostSwarmId = hostThreadId ? resolveOwnThreadSwarmId(hostThreadId) ?? hostThreadId : null;
  return (
    <div
      className="flex items-center gap-1.5 overflow-x-auto border-b border-border bg-card/40 px-3 py-1.5"
      role="tablist"
      aria-label="Swarm sessions"
    >
      {swarms.map((item) => {
        const isSelected = item.threadId === selectedThreadId;
        const isCurrentThread = hostSwarmId !== null && item.threadId === hostSwarmId;
        const shortTitle = getThreadDisplayTitle(item.threadId, item.title);
        const swarmSubtitle =
          item.title?.trim() && item.title.trim() !== shortTitle ? ` (${item.title.trim()})` : "";
        const idleLabel = item.hasSubthreads && item.waitingCount > 0 ? "ready" : "done";
        return (
          <button
            key={item.threadId}
            type="button"
            role="tab"
            aria-selected={isSelected}
            onClick={() => onSelect(item.threadId)}
            title={`${shortTitle}${swarmSubtitle} · ${item.active ? `${item.workingCount} working, ${item.waitingCount} waiting` : idleLabel === "ready" ? "ready" : "finished"} (${item.totalMembers} ${item.hasSubthreads ? "agents" : "bees"})`}
            className={`group inline-flex max-w-[190px] shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-all ${
              isSelected
                ? item.active
                  ? "border-amber-400/70 bg-amber-500/18 font-semibold text-foreground shadow-[0_0_10px_rgba(251,191,36,0.2)]"
                  : "border-foreground/35 bg-accent font-semibold text-foreground"
                : item.active
                  ? "border-amber-500/30 bg-amber-500/6 text-foreground/90 hover:border-amber-400/55 hover:bg-amber-500/12"
                  : "border-border/80 bg-card/60 text-muted-foreground hover:border-border hover:bg-accent/50 hover:text-foreground"
            }`}
          >
            <SwarmGlyph
              activeCore={item.active}
              className={`h-3.5 w-3.5 shrink-0 ${
                item.active ? "text-amber-300/75 drop-shadow-[0_0_4px_rgba(251,191,36,0.55)]" : "text-muted-foreground/70"
              }`}
            />
            <span className="truncate">{shortTitle}</span>
            {item.active ? (
              <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-amber-300">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    item.workingCount > 0 ? "bg-emerald-400" : "bg-amber-400"
                  }`}
                />
                {item.workingCount > 0 ? item.workingCount : item.waitingCount}
              </span>
            ) : (
              <span className="shrink-0 text-[9.5px] text-muted-foreground/75">{idleLabel}</span>
            )}
            {isCurrentThread && (
              <span
                className="h-1 w-1 shrink-0 rounded-full bg-foreground/50"
                title="Current thread"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

function memberStatusLabel(member: SwarmMember): string {
  if (member.killed || member.phase.toLowerCase() === "killed") return "stopped";
  const phase = member.phase.toLowerCase();
  if (phase === "waiting" || phase === "idle") return "waiting";
  if (phase === "running") {
    return member.wakeMode === "working" ? "running" : "active";
  }
  return phase || "active";
}

function memberStatusTone(member: SwarmMember): string {
  if (member.killed || member.phase.toLowerCase() === "killed") return "bg-muted-foreground/40";
  const phase = member.phase.toLowerCase();
  if (phase === "waiting" || phase === "idle") return "bg-amber-500";
  if (phase === "running") return "bg-emerald-500";
  return "bg-muted-foreground/60";
}

function classifyMessageTag(message: SwarmMessage): { label: string; tone: string } | null {
  if (message.kind === "brief") {
    return { label: "brief", tone: "bg-accent text-accent-foreground border-border" };
  }
  if (isDoneStatusMessage(message)) {
    return {
      label: "done",
      tone: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30",
    };
  }
  if (isStallStatusMessage(message)) {
    return {
      label: "stall",
      tone: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30",
    };
  }
  if (/\bblocked\b/i.test(message.text)) {
    return {
      label: "blocked",
      tone: "bg-destructive/15 text-destructive border-destructive/30",
    };
  }
  return null;
}

function localDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function extractMessageDateKey(time: string | null): string | null {
  if (!time) return null;
  const match = time.trim().match(/^(\d{4}-\d{2}-\d{2})(?:[ T]|$)/);
  return match?.[1] ?? null;
}

function formatDateDividerLabel(dateKey: string): string {
  const now = new Date();
  const today = localDateKey(now);
  const [, m = "", d = "", y = ""] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey)
    ? [dateKey, dateKey.slice(5, 7), dateKey.slice(8, 10), dateKey.slice(0, 4)]
    : [];
  if (dateKey === today && d && m) return `Today · ${d}.${m}`;
  const yest = new Date(now.getTime() - 86_400_000);
  if (dateKey === localDateKey(yest) && d && m) return `Yesterday · ${d}.${m}`;
  return y && m && d ? `${d}.${m}.${y}` : dateKey;
}

function formatShortTime(time: string | null): string | null {
  if (!time) return null;
  const fullMatch = time.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  if (fullMatch) {
    const msgDate = `${fullMatch[1]}-${fullMatch[2]}-${fullMatch[3]}`;
    if (msgDate === localDateKey(new Date())) return fullMatch[4]!;
    return `${fullMatch[3]}.${fullMatch[2]} ${fullMatch[4]}`;
  }
  const match = time.match(/(\d{2}:\d{2}:\d{2})/);
  return match ? match[1] : time;
}

function ScreenshotItem({ threadId, shot }: { threadId: string; shot: SwarmScreenshot }) {
  const rpc = useRpc<typeof swarmRpcContract>();
  const [state, setState] = useState<{ dataUrl: string | null; error: string | null; loading: boolean }>({
    dataUrl: null,
    error: null,
    loading: true,
  });

  useEffect(() => {
    let active = true;
    setState({ dataUrl: null, error: null, loading: true });
    rpc
      .call("getSwarmScreenshot", { threadId, filePath: shot.path })
      .then((res) => {
        if (!active) return;
        setState({
          dataUrl: res.found ? res.dataUrl : null,
          error: res.found ? null : res.error ?? "Not found",
          loading: false,
        });
      })
      .catch((err) => {
        if (!active) return;
        setState({
          dataUrl: null,
          error: err instanceof Error ? err.message : String(err),
          loading: false,
        });
      });
    return () => {
      active = false;
    };
  }, [rpc, shot.path, threadId]);

  const shortTime = formatShortTime(shot.time);

  return (
    <Card className="overflow-hidden rounded-md p-2.5 shadow-none">
      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="font-mono text-[10px] text-muted-foreground">#{shot.seq}</span>
          <span className="font-medium text-foreground">@{shot.agent}</span>
          {shot.caption && <span className="truncate text-muted-foreground">· {shot.caption}</span>}
        </div>
        {shortTime && <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{shortTime}</span>}
      </div>
      {state.loading ? (
        <div className="flex h-28 items-center justify-center rounded border border-border bg-muted/30 text-[11px] text-muted-foreground">
          Loading image...
        </div>
      ) : state.dataUrl ? (
        <img
          src={state.dataUrl}
          alt={shot.caption ?? `Screenshot by ${shot.agent}`}
          className="max-h-72 w-full rounded border border-border object-contain bg-muted/20"
        />
      ) : (
        <div className="rounded border border-dashed border-border p-2 text-[11px] text-muted-foreground">
          {state.error ?? "Screenshot unavailable"}
        </div>
      )}
    </Card>
  );
}

function BoardMessageHeader({
  msg,
  selectedAgent,
  onSelectAgent,
  membersByName,
  compact = false,
  targetAgent = null,
  rightExtra = null,
}: {
  msg: SwarmMessage;
  selectedAgent: string | null;
  onSelectAgent: (agent: string | null) => void;
  membersByName?: ReadonlyMap<string, SwarmMember>;
  compact?: boolean;
  targetAgent?: string | null;
  rightExtra?: React.ReactNode;
}) {
  const tag = classifyMessageTag(msg);
  const shortTime = formatShortTime(msg.time);
  const authorMember = membersByName?.get(msg.agent);
  const isCoord = msg.agent === "coordinator" || authorMember?.role === "coordinator";
  const isBig = isCoord || authorMember?.role === "hub";
  const species = authorMember?.kind === "bb-thread" ? "bumblebee" : "bee";
  const avatarSrc = beeDataUrl(msg.agent, "landed", 0, isBig, species);

  return (
    <div className={`flex flex-wrap items-center justify-between gap-1.5 ${compact ? "mb-1" : "mb-1.5"}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={`inline-flex shrink-0 items-center justify-center rounded border border-border/60 ${
            compact
              ? isBig
                ? "h-5 w-6"
                : "h-4 w-5"
              : isBig
                ? "h-6 w-8"
                : "h-5 w-6"
          }`}
          style={beeTileStyle(msg.agent, isBig, species)}
        >
          <img
            src={avatarSrc}
            alt=""
            width={compact ? (isBig ? 22 : 17) : isBig ? 30 : 22}
            height={compact ? (isBig ? 16 : 14) : isBig ? 22 : 18}
            style={{ imageRendering: "pixelated" }}
          />
        </span>
        <span className="font-mono text-[10px] text-muted-foreground">#{msg.seq}</span>
        <Button
          type="button"
          variant="link"
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            onSelectAgent(selectedAgent === msg.agent ? null : msg.agent);
          }}
          className={`h-auto p-0 font-medium text-foreground ${compact ? "text-[11px]" : "text-xs"}`}
        >
          @{msg.agent}
        </Button>
        {targetAgent && (
          <span className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground">
            <span aria-hidden="true">→</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectAgent(selectedAgent === targetAgent ? null : targetAgent);
              }}
              className="font-medium text-amber-300/90 hover:underline"
            >
              @{targetAgent}
            </button>
          </span>
        )}
        {tag && (
          <Badge
            variant="outline"
            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${tag.tone}`}
          >
            {tag.label}
          </Badge>
        )}
        {msg.channel && (
          <Badge
            variant="secondary"
            className="px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground"
          >
            #{msg.channel}
          </Badge>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {shortTime && <span className="font-mono text-[10px] text-muted-foreground">{shortTime}</span>}
        {rightExtra}
      </div>
    </div>
  );
}

function BoardTicketCard({
  ticket,
  status,
  membersByName,
  selectedAgent,
  onSelectAgent,
}: {
  ticket: BoardTicket;
  status: BoardTicketStatus;
  membersByName: ReadonlyMap<string, SwarmMember>;
  selectedAgent: string | null;
  onSelectAgent: (agent: string | null) => void;
}) {
  const [taskExpanded, setTaskExpanded] = useState(false);
  const [briefOverflows, setBriefOverflows] = useState(false);
  const briefContentRef = useRef<HTMLDivElement | null>(null);

  const taskText = ticket.task?.text ?? "";
  useLayoutEffect(() => {
    const el = briefContentRef.current;
    if (!el || !ticket.task) return;
    const measure = () => {
      // Measure real natural height; only enable collapse when brief genuinely exceeds ~5 lines
      const overflows = el.scrollHeight > BRIEF_COLLAPSED_MAX_PX + 8;
      setBriefOverflows(overflows);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [taskText, ticket.task]);

  // Standalone message (coordinator broadcast, summary, self-note)
  if (!ticket.task) {
    const msg = ticket.replies[0];
    if (!msg) return null;
    return (
      <Card className="rounded-md p-2.5 text-xs shadow-none">
        <BoardMessageHeader
          msg={msg}
          selectedAgent={selectedAgent}
          onSelectAgent={onSelectAgent}
          membersByName={membersByName}
        />
        <div className="prose-sm max-w-none break-words text-xs leading-relaxed text-foreground">
          <Markdown content={msg.text} />
        </div>
      </Card>
    );
  }

  const task = ticket.task;
  const targetMember = ticket.targetAgent ? membersByName.get(ticket.targetAgent) : undefined;
  const targetState = targetMember ? resolveBeeState(targetMember) : null;
  const targetHasErr = Boolean(targetMember?.lastError) && !targetMember?.killed;
  const targetSpecies = targetMember?.kind === "bb-thread" ? "bumblebee" : "bee";
  const targetAvatar = ticket.targetAgent
    ? beeDataUrl(ticket.targetAgent, "landed", 0, false, targetSpecies)
    : null;
  const isLiveRunning = status === "active" && (targetState === "working" || targetState === "thinking");
  const canToggle = briefOverflows;
  const isClamped = canToggle && !taskExpanded;

  return (
    <Card
      className={`rounded-lg p-2.5 text-xs shadow-none transition-colors ${
        targetHasErr
          ? "border-red-500/45 bg-red-500/[0.03]"
          : isLiveRunning
            ? "border-amber-400/45 bg-amber-500/[0.03]"
            : status === "done"
              ? "border-border/80"
              : "border-border/85"
      }`}
    >
      {/* Task / Brief Sub-Box: renders completely when <= 5 lines; clamps to 5 lines + click to expand when longer */}
      <div
        role={canToggle ? "button" : undefined}
        tabIndex={canToggle ? 0 : undefined}
        aria-expanded={canToggle ? taskExpanded : undefined}
        onClick={
          canToggle
            ? (e) => {
                if ((e.target as HTMLElement | null)?.closest("a")) return;
                if (typeof window !== "undefined" && (window.getSelection()?.toString().length ?? 0) > 0) {
                  return;
                }
                setTaskExpanded((prev) => !prev);
              }
            : undefined
        }
        onKeyDown={
          canToggle
            ? (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setTaskExpanded((prev) => !prev);
                }
              }
            : undefined
        }
        className={`group w-full rounded-md border px-2.5 py-2 text-left transition-colors ${
          canToggle ? "cursor-pointer" : ""
        } ${
          taskExpanded && canToggle
            ? "border-amber-500/35 bg-amber-500/[0.06]"
            : canToggle
              ? "border-border/75 bg-muted/35 hover:border-amber-500/35 hover:bg-muted/50"
              : "border-border/65 bg-muted/30"
        }`}
        title={canToggle ? (taskExpanded ? "Click to collapse brief" : "Click to expand full brief") : undefined}
      >
        <BoardMessageHeader
          msg={task}
          selectedAgent={selectedAgent}
          onSelectAgent={onSelectAgent}
          membersByName={membersByName}
          compact
          targetAgent={ticket.targetAgent}
          rightExtra={
            canToggle ? (
              <span className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium text-amber-300/85 group-hover:text-amber-200">
                <span>{taskExpanded ? "Свернуть" : "Развернуть"}</span>
                <span aria-hidden="true">{taskExpanded ? "▴" : "▾"}</span>
              </span>
            ) : null
          }
        />
        <div
          ref={briefContentRef}
          style={isClamped ? { maxHeight: `${BRIEF_COLLAPSED_MAX_PX}px` } : undefined}
          className={
            isClamped
              ? "relative overflow-hidden prose-sm max-w-none break-words text-[11.5px] leading-relaxed text-foreground/85"
              : "prose-sm max-w-none break-words text-[11.5px] leading-relaxed text-foreground/90"
          }
        >
          <Markdown content={task.text} />
          {isClamped && (
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-card/95 via-card/65 to-transparent"
              aria-hidden="true"
            />
          )}
        </div>
      </div>

      {/* Attached Worker Reply(s) inside the exact same ticket card */}
      {ticket.replies.length > 0 ? (
        <div className="mt-2.5 space-y-2.5">
          {ticket.replies.map((reply, rIdx) => (
            <div
              key={`${reply.seq}-${reply.agent}-${rIdx}`}
              className={rIdx > 0 ? "border-t border-border/50 pt-2.5" : undefined}
            >
              <BoardMessageHeader
                msg={reply}
                selectedAgent={selectedAgent}
                onSelectAgent={onSelectAgent}
                membersByName={membersByName}
              />
              <div className="prose-sm max-w-none break-words text-xs leading-relaxed text-foreground">
                <Markdown content={reply.text} />
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {/* Real-time live worker activity footer while ticket is still in progress */}
      {status === "active" && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border/40 pt-2 px-0.5 text-[11px]">
          <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
            {targetAvatar && (
              <img
                src={targetAvatar}
                alt=""
                width={18}
                height={15}
                className="shrink-0"
                style={{ imageRendering: "pixelated" }}
              />
            )}
            <span
              className={`relative h-1.5 w-1.5 shrink-0 rounded-full ${
                targetHasErr
                  ? "bg-red-500"
                  : targetState === "working"
                    ? "bg-emerald-400 hive-status-ping"
                    : targetState === "thinking"
                      ? "bg-amber-300 hive-status-ping"
                      : "bg-amber-400"
              }`}
            />
            <span className="truncate">
              {targetHasErr
                ? `@${ticket.targetAgent}: ошибка — ${targetMember?.lastError}`
                : targetState === "working" || targetState === "thinking"
                  ? targetMember?.activity
                    ? `@${ticket.targetAgent} · ${targetMember.activity}`
                    : `@${ticket.targetAgent} выполняет задачу…`
                  : `Ожидается ответ от @${ticket.targetAgent ?? "agent"}…`}
            </span>
          </div>
          {typeof targetMember?.steps === "number" && targetMember.steps > 0 && (
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground/80">
              {targetMember.steps} steps
            </span>
          )}
        </div>
      )}
    </Card>
  );
}

function SwarmBoardView({
  targetThreadId,
  hostThreadId,
  isVisible,
  onSelectSwarm,
  knownSwarms,
}: {
  targetThreadId: string;
  hostThreadId: string | null;
  isVisible: boolean;
  onSelectSwarm: (threadId: string) => void;
  knownSwarms: readonly SwarmThreadSummary[];
}) {
  const navigate = useBbNavigate();
  const rpc = useRpc<typeof swarmRpcContract>();
  const providersState = experimental_useProviders();
  const [selectedAgent, setSelectedAgent] = useState<string | null>(null);
  const [ticketFilter, setTicketFilter] = useState<"all" | "active" | "done">("all");
  const [sourceFilter, setSourceFilter] = useState<"all" | "swarm" | "bb-thread">("all");
  const [newestFirst, setNewestFirst] = useState(true);
  const [showArchivedCells, setShowArchivedCells] = useState(false);
  const [activeTab, setActiveTab] = useState("hive");
  const { calmMode, visualCssVars, rootDataAttrs } = useHiveRootVisualProps();

  const providersById = useMemo(() => {
    const map = new Map<string, HarnessProviderMeta>();
    for (const p of providersState?.providers ?? []) {
      map.set(p.id, {
        id: p.id,
        displayName: p.displayName,
        logoUrl: p.logoUrl ?? null,
        icon: p.icon ?? null,
        strings: p.strings ?? null,
      });
    }
    return map;
  }, [providersState?.providers]);

  const [data, setData] = useState<SwarmBoardSnapshot | null>(
    () => getCachedSwarmSnapshot(targetThreadId) ?? null,
  );
  const [isLoading, setIsLoading] = useState(() => !getCachedSwarmSnapshot(targetThreadId));
  const [isFetching, setIsFetching] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const sigRef = useRef<string>("null");
  const inFlightTidRef = useRef<string | null>(null);
  const reqSeqRef = useRef(0);
  const isLiveRef = useRef(true);
  const mountedRef = useRef(true);
  const targetRef = useRef(targetThreadId);
  targetRef.current = targetThreadId;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchBoard = useCallback(
    async (opts?: { manual?: boolean }) => {
      const tid = targetRef.current;
      if (!tid || isSwarmDisabled() || inFlightTidRef.current === tid) return;
      inFlightTidRef.current = tid;
      const seq = ++reqSeqRef.current;
      if (opts?.manual) setIsFetching(true);
      try {
        const snap = await rpc.call("getSwarmBoard", { threadId: tid });
        if (!mountedRef.current || isSwarmDisabled() || targetRef.current !== tid || reqSeqRef.current !== seq) {
          return;
        }
        recordSwarmSnapshot(tid, snap);
        const isObserver = (m: SwarmMember) =>
          m.role === "coordinator" ||
          m.name === "coordinator" ||
          m.role === "hub" ||
          m.role === "monitor" ||
          m.role === "narrator" ||
          /^(?:narrator|monitor)(?:-\d+)?$/i.test(m.name);
        const hasLiveMember = snap.members.some((m) => !m.killed);
        const timeBucket = hasLiveMember ? Math.floor((snap.generatedAtMs ?? Date.now()) / 15_000) : 0;
        const nextSig = `${snapshotSignature(snap)}|t:${timeBucket}`;
        isLiveRef.current =
          hasLiveMember &&
          (snap.members.some((m) => !m.killed && m.kind !== "bb-thread" && !isObserver(m)) ||
            snap.members.some((m) => {
              if (m.killed) return false;
              const st = resolveBeeState(m);
              return st === "working" || st === "thinking";
            }));
        if (nextSig !== sigRef.current || opts?.manual) {
          sigRef.current = nextSig;
          setData(snap);
        }
        setError(null);
      } catch (err) {
        if (!mountedRef.current || isSwarmDisabled() || targetRef.current !== tid || reqSeqRef.current !== seq) {
          return;
        }
        setError(err instanceof Error ? err : new Error(String(err)));
      } finally {
        if (inFlightTidRef.current === tid && reqSeqRef.current === seq) {
          inFlightTidRef.current = null;
        }
        if (mountedRef.current && targetRef.current === tid && reqSeqRef.current === seq) {
          setIsLoading(false);
          if (opts?.manual) setIsFetching(false);
        }
      }
    },
    [rpc],
  );

  useEffect(() => {
    setSelectedAgent(null);
    setTicketFilter("all");
    setSourceFilter("all");
    setShowArchivedCells(false);
    inFlightTidRef.current = null;
    sigRef.current = "null";
    const cached = getCachedSwarmSnapshot(targetThreadId) ?? null;
    setData(cached);
    setIsLoading(!cached);
    setError(null);
  }, [targetThreadId]);

  // Real-time non-overlapping live poll loop (1.2s active / 3.2s idle).
  // Strictly stops whenever the panel is hidden or Swarm Hive is turned off.
  useEffect(() => {
    if (!isVisible || isSwarmDisabled()) return;
    let disposed = false;
    let timerId: number | null = null;

    const scheduleNext = () => {
      if (disposed) return;
      const delay = isLiveRef.current ? LIVE_POLL_MS : IDLE_POLL_MS;
      timerId = window.setTimeout(async () => {
        if (disposed || isSwarmDisabled()) return;
        if (typeof document === "undefined" || !document.hidden) {
          await fetchBoard();
        }
        scheduleNext();
      }, delay);
    };

    void fetchBoard().then(() => scheduleNext());

    const onResume = () => {
      if (disposed || isSwarmDisabled()) return;
      if (typeof document === "undefined" || !document.hidden) {
        void fetchBoard();
      }
    };
    window.addEventListener("focus", onResume);
    document.addEventListener("visibilitychange", onResume);

    return () => {
      disposed = true;
      if (timerId !== null) window.clearTimeout(timerId);
      window.removeEventListener("focus", onResume);
      document.removeEventListener("visibilitychange", onResume);
    };
  }, [fetchBoard, targetThreadId, isVisible]);

  const activeMembers = useMemo(
    () => (data?.members ?? []).filter((member) => !member.killed),
    [data?.members],
  );

  const membersByName = useMemo(
    () => new Map((data?.members ?? []).map((m) => [m.name, m])),
    [data?.members],
  );

  const agentFilteredTickets = useMemo(() => {
    const raw = data?.messages ?? [];
    const tickets = buildBoardTickets(raw, data?.members ?? []);
    const mention = selectedAgent ? swarmMentionPattern(selectedAgent) : null;
    const filtered = selectedAgent
      ? tickets.filter((ticket) => {
          if (ticket.targetAgent === selectedAgent) return true;
          if (
            ticket.task &&
            (ticket.task.agent === selectedAgent || (mention !== null && mention.test(ticket.task.text)))
          ) {
            return true;
          }
          return ticket.replies.some(
            (r) => r.agent === selectedAgent || (mention !== null && mention.test(r.text)),
          );
        })
      : tickets;
    return filtered.map((ticket) => ({
      ticket,
      status: classifyBoardTicketStatus(ticket, membersByName),
    }));
  }, [data?.messages, data?.members, membersByName, selectedAgent]);

  const ticketCounts = useMemo(() => {
    let active = 0;
    let done = 0;
    for (const item of agentFilteredTickets) {
      if (item.status === "active") active += 1;
      else if (item.status === "done") done += 1;
    }
    return { all: agentFilteredTickets.length, active, done };
  }, [agentFilteredTickets]);

  const visibleTickets = useMemo(() => {
    const byStatus =
      ticketFilter === "all"
        ? agentFilteredTickets
        : agentFilteredTickets.filter((item) => item.status === ticketFilter);
    return newestFirst ? [...byStatus].reverse() : byStatus;
  }, [agentFilteredTickets, ticketFilter, newestFirst]);

  const hasBothSources = Boolean(data?.hasNativeSwarm && data?.hasSubthreads);
  const filteredHiveData = useMemo(() => {
    if (!data?.exists || !hasBothSources || sourceFilter === "all") return data;
    if (sourceFilter === "swarm") {
      return {
        ...data,
        members: data.members.filter((m) => m.kind !== "bb-thread"),
      };
    }
    return {
      ...data,
      plan: null,
      members: data.members
        .filter((m) => m.kind === "bb-thread")
        .map((m): SwarmMember => (m.role === "hub" ? { ...m, role: "coordinator" } : m)),
    };
  }, [data, hasBothSources, sourceFilter]);

  const archivedCount = useMemo(
    () => (filteredHiveData?.exists ? countArchivedUnplannedWorkers(filteredHiveData) : 0),
    [filteredHiveData],
  );
  const hiveCells = useMemo(
    () =>
      filteredHiveData?.exists
        ? buildHiveCells(filteredHiveData, { hideArchivedUnplanned: !showArchivedCells })
        : [],
    [filteredHiveData, showArchivedCells],
  );
  const memberDigests = useMemo(
    () => (data?.exists ? buildMemberDigests(data) : new Map()),
    [data],
  );

  const jumpThreadId = data?.rootThreadId ?? targetThreadId;
  const showOpenThread = hostThreadId === null || jumpThreadId !== hostThreadId;

  if (isLoading && !data) {
    return (
      <div
        data-bb-plugin="swarm-board"
        className="flex h-full w-full min-w-0 flex-col overflow-hidden bg-background text-foreground"
      >
        <SwarmSwitcherBar
          swarms={knownSwarms}
          selectedThreadId={targetThreadId}
          hostThreadId={hostThreadId}
          onSelect={onSelectSwarm}
        />
        <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
          Loading swarm board...
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div
        data-bb-plugin="swarm-board"
        className="flex h-full w-full min-w-0 flex-col overflow-hidden bg-background text-foreground"
      >
        <SwarmSwitcherBar
          swarms={knownSwarms}
          selectedThreadId={targetThreadId}
          hostThreadId={hostThreadId}
          onSelect={onSelectSwarm}
        />
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
          <SwarmGlyph className="h-5 w-5 opacity-60" />
          <EmptyState message="Failed to load swarm board" className="justify-center" />
          <p className="max-w-xs text-destructive">
            {error.message}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => void fetchBoard({ manual: true })}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  if (!data || !data.exists) {
    return (
      <div
        data-bb-plugin="swarm-board"
        className="flex h-full w-full min-w-0 flex-col overflow-hidden bg-background text-foreground"
      >
        <SwarmSwitcherBar
          swarms={knownSwarms}
          selectedThreadId={targetThreadId}
          hostThreadId={hostThreadId}
          onSelect={onSelectSwarm}
        />
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
          <SwarmGlyph className="h-5 w-5 opacity-60" />
          <EmptyState message="No active swarm on this thread" className="justify-center" />
          <p className="max-w-xs">
            Start a swarm with <code className="rounded bg-muted px-1 py-0.5 text-[11px]">/swarm</code> in
            Antigravity or spawn BB subthreads to inspect the golden hive, bumblebees, and live message board here.
          </p>
        </div>
      </div>
    );
  }

  const screenshots = data.screenshots ?? [];
  const effectiveTab = activeTab === "shots" && screenshots.length === 0 ? "hive" : activeTab;
  const totalTasks = hiveCells.reduce((acc, c) => acc + c.total, 0);
  const doneTasks = hiveCells.reduce((acc, c) => acc + c.done, 0);
  const progressPct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;
  const activeSummary = knownSwarms.find((s) => s.threadId === targetThreadId);
  const isLiveSwarm = activeSummary ? activeSummary.active : activeMembers.length > 0;

  return (
    <TooltipProvider delayDuration={350}>
      <div data-bb-plugin="swarm-board" className="flex h-full w-full min-w-0 flex-col overflow-hidden bg-background text-foreground">
        <SwarmSwitcherBar
          swarms={knownSwarms}
          selectedThreadId={targetThreadId}
          hostThreadId={hostThreadId}
          onSelect={onSelectSwarm}
        />

        <Tabs value={effectiveTab} onValueChange={setActiveTab} className="flex min-h-0 min-w-0 w-full flex-1 flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
            <div className="min-w-0 flex-1 basis-[160px]">
              <div className="flex items-center gap-1.5">
                <SwarmGlyph
                  activeCore={isLiveSwarm}
                  className={`h-4 w-4 shrink-0 ${
                    isLiveSwarm
                      ? "text-amber-300/80 drop-shadow-[0_0_5px_rgba(251,191,36,0.5)]"
                      : "text-muted-foreground"
                  }`}
                />
                <h2
                  className="truncate text-xs font-semibold text-foreground"
                  title={
                    data.title && data.title !== getThreadDisplayTitle(targetThreadId, data.title)
                      ? `${getThreadDisplayTitle(targetThreadId, data.title)} · Swarm: ${data.title}`
                      : getThreadDisplayTitle(targetThreadId, data.title)
                  }
                >
                  {getThreadDisplayTitle(targetThreadId, data.title)}
                </h2>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground">
                <span>
                  {activeMembers.length} active
                  {data.members.length > activeMembers.length ? ` / ${data.members.length} total` : ""}
                </span>
                <span>·</span>
                <span>
                  {data.totalMessages} {data.totalMessages === 1 ? "post" : "posts"}
                </span>
                {screenshots.length > 0 && (
                  <>
                    <span>·</span>
                    <span>{screenshots.length} shots</span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <TabsList className="h-7 shrink-0 p-0.5">
                <TabsTrigger value="hive" className="h-6 px-2 py-0 text-[11px]">
                  Hive ({data.members.length})
                </TabsTrigger>
                <TabsTrigger value="board" className="h-6 px-2 py-0 text-[11px]">
                  Board ({data.totalMessages})
                </TabsTrigger>
                {screenshots.length > 0 && (
                  <TabsTrigger value="shots" className="h-6 px-2 py-0 text-[11px]">
                    Timeline ({screenshots.length})
                  </TabsTrigger>
                )}
              </TabsList>

              <div className="flex shrink-0 items-center gap-1">
                {showOpenThread && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={(e) =>
                          navigate.toThread(jumpThreadId, { split: !e.ctrlKey && !e.metaKey })
                        }
                        className="h-7 gap-1 border-amber-500/35 bg-amber-500/10 px-2 py-0 text-[11px] font-medium text-amber-300 shadow-none hover:bg-amber-500/20 hover:text-amber-200"
                      >
                        <Icon name="ArrowUpRight" className="h-3 w-3" />
                        <span>Thread</span>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Jump to this swarm's thread</TooltipContent>
                  </Tooltip>
                )}
                {effectiveTab === "board" && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setNewestFirst((prev) => !prev)}
                        className="h-7 bg-card px-2 py-0 text-[11px] font-normal text-muted-foreground shadow-none hover:bg-accent hover:text-foreground"
                      >
                        {newestFirst ? "Newest" : "Oldest"}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      {newestFirst ? "Show oldest posts first" : "Show newest posts first"}
                    </TooltipContent>
                  </Tooltip>
                )}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void fetchBoard({ manual: true })}
                      disabled={isFetching}
                      className="h-7 gap-1.5 bg-card px-2 py-0 text-[11px] font-normal text-muted-foreground shadow-none hover:bg-accent hover:text-foreground"
                    >
                      {isLiveSwarm && (
                        <span
                          className="relative h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400 hive-status-ping"
                          aria-hidden="true"
                        />
                      )}
                      <Icon
                        name="RotateCcw"
                        className={`h-3 w-3 ${isFetching ? "animate-spin" : ""}`}
                      />
                      <span>{isLiveSwarm ? "Live" : "Refresh"}</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {isLiveSwarm
                      ? "Auto-updating every 1.2s (click to refresh now)"
                      : "Refresh swarm board"}
                  </TooltipContent>
                </Tooltip>
              </div>
            </div>
          </div>

          <TabsContent value="hive" className="mt-0 min-h-0 min-w-0 flex-1 overflow-hidden">
            <ScrollArea className="h-full w-full [&_[data-radix-scroll-area-viewport]>div]:!block [&_[data-radix-scroll-area-viewport]>div]:!min-w-0">
              <div className="min-w-0 w-full space-y-3 p-3">
                {(data.plan?.goalTitle || data.headline) && (
                  <Card className="rounded-xl border-amber-500/25 bg-card/90 p-3 shadow-none">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-amber-400/35 bg-amber-500/15 text-amber-300">
                            <SwarmGlyph className="h-3.5 w-3.5" />
                          </span>
                          <span className="text-xs font-semibold text-foreground">
                            {data.plan?.goalTitle ?? data.headline}
                          </span>
                        </div>
                        {data.plan?.goalLine && (
                          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                            {data.plan.goalLine}
                          </p>
                        )}
                      </div>
                      {totalTasks > 0 && (
                        <div className="shrink-0 text-right">
                          <span className="inline-flex items-center rounded-full border border-amber-500/35 bg-amber-500/12 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                            {doneTasks === totalTasks
                              ? `${doneTasks}/${totalTasks} done ✓`
                              : `${doneTasks}/${totalTasks} · ${progressPct}%`}
                          </span>
                        </div>
                      )}
                    </div>
                    {totalTasks > 0 && (
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted/70">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${progressPct}%`,
                            background:
                              doneTasks >= totalTasks
                                ? "linear-gradient(90deg, #10b981, #34d399)"
                                : "linear-gradient(90deg, #d97706, #fbbf24, #fde047)",
                          }}
                        />
                      </div>
                    )}
                  </Card>
                )}

                <HexHiveMap
                  data={filteredHiveData ?? data}
                  selectedAgent={selectedAgent}
                  onSelectAgent={setSelectedAgent}
                  providersById={providersById}
                  onOpenSubthread={(id) => navigate.toThread(id, { split: true })}
                  sourceFilter={sourceFilter}
                  onSourceFilterChange={setSourceFilter}
                  showSourceFilter={hasBothSources}
                  showArchivedCells={showArchivedCells}
                  archivedCount={archivedCount}
                  onToggleArchivedCells={() => setShowArchivedCells((v) => !v)}
                />

                {selectedAgent && (() => {
                  const chosen = data.members.find((m) => m.name === selectedAgent);
                  if (!chosen) return null;
                  const isCoord = chosen.role === "coordinator" || chosen.name === "coordinator";
                  const isBig = isCoord || chosen.role === "hub";
                  const beeState = resolveBeeState(chosen);
                  const isBusyBee =
                    beeState !== "waiting" && beeState !== "stopped" && beeState !== "landed";
                  const hasErr = Boolean(chosen.lastError) && !chosen.killed;
                  const digest = memberDigests.get(chosen.name);
                  const model = shortModelName(chosen.model);
                  const { species, harnessProvider } = memberSpeciesAndProvider(chosen, providersById);
                  const ProviderIcon = experimental_ProviderIcon;
                  return (
                    <Card
                      className={`swarm-hive-root rounded-xl border-amber-400/50 bg-card/95 p-3 text-xs shadow-none ${
                        calmMode ? "swarm-hive-calm" : ""
                      }`}
                      style={visualCssVars as CSSProperties}
                      {...rootDataAttrs}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2.5">
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <span
                            className={`flex shrink-0 items-center justify-center rounded-lg border border-amber-400/35 ${
                              isBig ? "h-14 w-[74px]" : "h-12 w-14"
                            }`}
                            style={beeTileStyle(chosen.name, isBig, species)}
                          >
                            <PixelBee
                              name={chosen.name}
                              state={beeState}
                              size={isBig ? "queen-sm" : "md"}
                              isCoordinator={isBig}
                              species={species}
                              harnessProvider={harnessProvider}
                              hasError={hasErr}
                              showSleepZ
                            />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-foreground">
                                {species === "bumblebee" ? chosen.name : `@${chosen.name}`}
                              </span>
                              <Badge
                                variant="outline"
                                className="border-amber-500/35 bg-amber-500/12 px-1.5 py-0 text-[10px] font-medium text-amber-300"
                              >
                                {formatBeeStatusText(chosen)}
                              </Badge>
                              {harnessProvider && (
                                <span className="inline-flex items-center gap-1 rounded border border-border/70 bg-background/60 px-1.5 py-0 text-[10px] text-foreground/90">
                                  <ProviderIcon
                                    providerKind="agent"
                                    provider={harnessProvider}
                                    className="h-3 w-3 shrink-0"
                                    aria-hidden={true}
                                  />
                                  <span>{harnessProvider.displayName}</span>
                                </span>
                              )}
                              {model && (
                                <span className="text-[10px] text-muted-foreground">{model}</span>
                              )}
                              {typeof chosen.steps === "number" && (
                                <span className="text-[10px] text-muted-foreground">
                                  · {chosen.steps} steps
                                </span>
                              )}
                              {digest && digest.postCount > 0 && (
                                <span className="text-[10px] text-muted-foreground">
                                  · {digest.postCount} {digest.postCount === 1 ? "post" : "posts"}
                                </span>
                              )}
                            </div>
                            <p
                              className={`mt-1 text-[11px] leading-snug ${
                                isBusyBee && chosen.activity
                                  ? "swarm-shimmer-text font-medium"
                                  : "text-muted-foreground"
                              }`}
                            >
                              {digest?.summary ?? chosen.role}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {chosen.bbThreadId && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={(e) =>
                                navigate.toThread(chosen.bbThreadId!, {
                                  split: !e.ctrlKey && !e.metaKey,
                                })
                              }
                              className="h-auto gap-1 border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-200 hover:bg-amber-500/20"
                            >
                              <span>Open thread</span>
                              <span aria-hidden="true">↗</span>
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setActiveTab("board")}
                            className="h-auto border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] text-foreground hover:bg-amber-500/20"
                          >
                            Posts →
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setSelectedAgent(null)}
                            className="h-auto px-1.5 py-1 text-[11px] text-muted-foreground"
                          >
                            ✕
                          </Button>
                        </div>
                      </div>
                      {chosen.lastError && (
                        <p className="mt-2 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
                          {chosen.lastError}
                        </p>
                      )}
                    </Card>
                  );
                })()}

                <div style={{ contentVisibility: "auto", containIntrinsicSize: "auto 280px" }}>
                  <HiveTeamSection
                    data={filteredHiveData ?? data}
                    selectedAgent={selectedAgent}
                    onSelectAgent={setSelectedAgent}
                    providersById={providersById}
                    onOpenSubthread={(id) => navigate.toThread(id, { split: true })}
                  />
                </div>
              </div>
            </ScrollArea>
          </TabsContent>

          <TabsContent value="board" className="mt-0 min-h-0 min-w-0 flex-1 overflow-hidden">
            <ScrollArea className="h-full w-full [&_[data-radix-scroll-area-viewport]>div]:!block [&_[data-radix-scroll-area-viewport]>div]:!min-w-0">
              <div className="min-w-0 w-full space-y-3 p-3">
                {data.plan && (
                  <Card className="rounded-md p-2.5 shadow-none">
                    {data.plan.goalTitle && (
                      <div className="text-xs font-semibold text-foreground">{data.plan.goalTitle}</div>
                    )}
                    {data.plan.goalLine && (
                      <p className="mt-0.5 text-[11px] text-muted-foreground">{data.plan.goalLine}</p>
                    )}
                    {data.plan.threads.length > 0 && (
                      <div className="mt-2 space-y-1.5">
                        {data.plan.threads.map((group) => (
                          <div
                            key={group.id}
                            className="rounded border border-border/70 bg-background/60 px-2 py-1.5"
                          >
                            <div className="text-[11px] font-medium text-foreground">{group.title}</div>
                            {group.goal && (
                              <div className="text-[11px] text-muted-foreground">{group.goal}</div>
                            )}
                            {group.tasks.length > 0 && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {group.tasks.map((taskAgent) => (
                                  <Badge
                                    key={taskAgent}
                                    variant="secondary"
                                    className="px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground"
                                    title={data.plan?.tasks[taskAgent]}
                                  >
                                    @{taskAgent}
                                    {data.plan?.tasks[taskAgent] ? ` · ${data.plan.tasks[taskAgent]}` : ""}
                                  </Badge>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                )}

                {data.members.length > 0 && (
                  <section className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                      <span>Roster</span>
                      {selectedAgent && (
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          onClick={() => setSelectedAgent(null)}
                          className="h-auto p-0 text-[11px] text-foreground underline underline-offset-2"
                        >
                          Clear filter (@{selectedAgent})
                        </Button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {data.members.map((member) => {
                        const isSelected = selectedAgent === member.name;
                        const tooltipLines = [
                          `${member.name} (${member.role})`,
                          `status: ${memberStatusLabel(member)}`,
                          member.model ? `model: ${member.model}` : null,
                          member.workspaceMode && member.workspaceMode !== "inherit"
                            ? `workspace: ${member.workspaceMode}`
                            : null,
                        ].filter(Boolean);
                        return (
                          <Tooltip key={member.name}>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setSelectedAgent(isSelected ? null : member.name)}
                                className={`h-auto gap-1.5 rounded-md px-2 py-1 text-left text-[11px] font-normal shadow-none ${
                                  isSelected
                                    ? "border-foreground/40 bg-accent text-foreground hover:bg-accent"
                                    : "border-border bg-card text-foreground hover:bg-accent/60"
                                } ${member.killed ? "opacity-60" : ""}`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${memberStatusTone(member)}`}
                                />
                                <span className="font-medium">@{member.name}</span>
                                <Badge
                                  variant="secondary"
                                  className="px-1 py-0 text-[10px] font-normal text-muted-foreground"
                                >
                                  {memberStatusLabel(member)}
                                </Badge>
                                {(member.role === "coordinator" || member.role === "hub") && (
                                  <Badge
                                    variant="secondary"
                                    className="px-1 py-0 text-[10px] font-normal text-muted-foreground"
                                  >
                                    {member.role === "hub" ? "hub" : "coord"}
                                  </Badge>
                                )}
                                {member.workspaceMode && member.workspaceMode !== "inherit" && (
                                  <Badge
                                    variant="secondary"
                                    className="px-1 py-0 text-[10px] font-normal text-muted-foreground"
                                  >
                                    {member.workspaceMode}
                                  </Badge>
                                )}
                                {member.model && (
                                  <span className="max-w-[110px] truncate text-[10px] text-muted-foreground">
                                    {member.model}
                                  </span>
                                )}
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>{tooltipLines.join(" · ")}</TooltipContent>
                          </Tooltip>
                        );
                      })}
                    </div>
                  </section>
                )}

                <section className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-muted-foreground">
                    <div className="flex items-center gap-2">
                      <span>Board</span>
                      {data.truncated && (
                        <span className="text-[10px] font-normal">
                          (latest {data.messages.length} of {data.totalMessages})
                        </span>
                      )}
                    </div>
                    {ticketCounts.all > 0 && (
                      <div className="flex items-center gap-1 text-[10px]">
                        {(
                          [
                            ["all", `All (${ticketCounts.all})`],
                            ["active", `Active (${ticketCounts.active})`],
                            ["done", `Done (${ticketCounts.done})`],
                          ] as const
                        ).map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setTicketFilter(key)}
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 transition-colors ${
                              ticketFilter === key
                                ? "border-amber-400/60 bg-amber-500/15 font-medium text-foreground"
                                : "border-border bg-card/70 text-muted-foreground hover:border-amber-500/35 hover:text-foreground"
                            }`}
                          >
                            {key === "active" && ticketCounts.active > 0 && (
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                            )}
                            {label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {visibleTickets.length === 0 ? (
                    <EmptyStatePanel className="p-4 text-xs">
                      <EmptyState
                        message={
                          ticketFilter !== "all"
                            ? `No ${ticketFilter} tickets${selectedAgent ? ` for @${selectedAgent}` : ""}.`
                            : selectedAgent
                              ? `No posts involving @${selectedAgent} yet.`
                              : "No board posts yet."
                        }
                        className="justify-center"
                      />
                    </EmptyStatePanel>
                  ) : (
                    (() => {
                      const getTicketDateKey = (ticket: BoardTicket) =>
                        extractMessageDateKey((ticket.task ?? ticket.replies[0])?.time ?? null);
                      const distinctDates = new Set(
                        visibleTickets.map((item) => getTicketDateKey(item.ticket)).filter((d): d is string => d !== null),
                      );
                      const showDateDividers = distinctDates.size > 1;
                      return (
                        <div className="space-y-2.5">
                          {visibleTickets.map(({ ticket, status }, idx) => {
                            const curDate = showDateDividers ? getTicketDateKey(ticket) : null;
                            const prevDate =
                              showDateDividers && idx > 0
                                ? getTicketDateKey(visibleTickets[idx - 1]!.ticket)
                                : null;
                            const showHeader = showDateDividers && curDate !== null && curDate !== prevDate;
                            return (
                              <div key={ticket.id} className="space-y-2.5">
                                {showHeader && (
                                  <div className="flex items-center gap-2 px-1 pt-1 text-[10px] font-medium text-muted-foreground">
                                    <span className="h-px flex-1 bg-border/60" />
                                    <span className="rounded-full border border-border/70 bg-card/80 px-2 py-0.5">
                                      {formatDateDividerLabel(curDate)}
                                    </span>
                                    <span className="h-px flex-1 bg-border/60" />
                                  </div>
                                )}
                                <BoardTicketCard
                                  ticket={ticket}
                                  status={status}
                                  membersByName={membersByName}
                                  selectedAgent={selectedAgent}
                                  onSelectAgent={setSelectedAgent}
                                />
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()
                  )}
                </section>
              </div>
            </ScrollArea>
          </TabsContent>

          {screenshots.length > 0 && (
            <TabsContent value="shots" className="mt-0 min-h-0 min-w-0 flex-1 overflow-hidden">
              <ScrollArea className="h-full w-full [&_[data-radix-scroll-area-viewport]>div]:!block [&_[data-radix-scroll-area-viewport]>div]:!min-w-0">
                <div className="min-w-0 w-full space-y-2.5 p-3">
                  {screenshots.map((shot, idx) => (
                    <ScreenshotItem
                      key={`${shot.seq}-${shot.path}-${idx}`}
                      threadId={targetThreadId}
                      shot={shot}
                    />
                  ))}
                </div>
              </ScrollArea>
            </TabsContent>
          )}
        </Tabs>
      </div>
    </TooltipProvider>
  );
}

export function SwarmBoardTab({ threadId }: ExperimentalThreadTabProps) {
  const isVisible = experimental_useTabVisible();
  useSwarmStoreTick();
  const disabled = isSwarmDisabled();

  useEffect(() => {
    if (disabled || !isVisible) return;
    notifyHostThreadChanged(threadId);
  }, [disabled, isVisible, threadId]);

  // Completely unmount all Hive DOM, SVG/Canvas animations, ResizeObservers, and RPC polling
  // whenever the user disables Swarm Hive or the right panel is hidden/collapsed.
  if (disabled || !isVisible) {
    return null;
  }

  const knownSwarms = getAllKnownSwarms();
  const targetThreadId = resolveDisplayedSwarmThreadId(threadId);

  return (
    <SwarmBoardView
      targetThreadId={targetThreadId}
      hostThreadId={threadId}
      isVisible={isVisible}
      onSelectSwarm={(id) => selectSwarmInPanel(id)}
      knownSwarms={knownSwarms}
    />
  );
}
