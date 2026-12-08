import { useEffect, useRef, useState } from "react";
import {
  definePluginApp,
  experimental_useAppPanel,
  experimental_useRpcQuery,
  useComposer,
  useRealtime,
  useRpc,
  useSettings,
  type ExperimentalPanelController,
  type ExperimentalThreadContextSegmentInput,
  type ExperimentalThreadContextSegmentProps,
  type ExperimentalThreadTabProps,
} from "@get-bb/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { swarmRpcContract, type SwarmThreadSummary } from "./swarm-contract.js";
import { SwarmGlobalMonitor } from "./swarm-monitor.js";
import {
  focusOwnThreadSwarm,
  getAllKnownSwarms,
  getSwarmSummary,
  hasAnyKnownSwarm,
  recordSwarmSnapshot,
  upsertSwarmSummaries,
  useSwarmStoreTick,
} from "./swarm-store.js";
import { SwarmBoardTab, SwarmGlyph } from "./ui-swarm-board.js";

const RECENT_SWARM_AUTO_OPEN_WINDOW_MS = 2 * 60 * 1000;
const SLASH_BOARD_RE = /^\/swarm(?:\s+board|-board)$/i;
const HIVE_ICON = "swarm-board/hive";

const autoOpenedSwarms = new Set<string>();
const manuallyOpenedThreads = new Set<string>();
const pendingOpenThreads = new Set<string>();
const uiListeners = new Set<() => void>();

function notifyUi(): void {
  for (const listener of uiListeners) listener();
}

function useUiTick(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const listener = () => setTick((n) => n + 1);
    uiListeners.add(listener);
    return () => {
      uiListeners.delete(listener);
    };
  }, []);
  return tick;
}

function requestOpenSwarm(threadId: string, panel?: ExperimentalPanelController): void {
  focusOwnThreadSwarm(threadId);
  manuallyOpenedThreads.add(threadId);
  pendingOpenThreads.add(threadId);
  if (panel) {
    try {
      const opened = panel.openTab({
        tab: { id: "swarm", context: { kind: "thread" }, availability: "fixed" },
      });
      if (opened) pendingOpenThreads.delete(threadId);
    } catch {
      // Tab opens on next render after useVisible flips true.
    }
  }
  notifyUi();
}

function requestToggleSwarm(threadId: string, panel: ExperimentalPanelController): void {
  focusOwnThreadSwarm(threadId);
  manuallyOpenedThreads.add(threadId);
  notifyUi();
  try {
    const ok = panel.toggleTab({
      tab: { id: "swarm", context: { kind: "thread" }, availability: "fixed" },
    });
    if (!ok) {
      pendingOpenThreads.add(threadId);
      notifyUi();
    }
  } catch {
    pendingOpenThreads.add(threadId);
    notifyUi();
  }
}

function isRecentSwarm(createdAt: string | null): boolean {
  if (!createdAt) return false;
  const parsed = Date.parse(createdAt);
  if (!Number.isFinite(parsed)) return false;
  return Date.now() - parsed <= RECENT_SWARM_AUTO_OPEN_WINDOW_MS;
}

function toggleSwarmSidePanelOnly(panel: ExperimentalPanelController, preferredThreadId?: string | null): void {
  const targetId = preferredThreadId ?? getAllKnownSwarms()[0]?.threadId ?? null;
  if (targetId) {
    manuallyOpenedThreads.add(targetId);
  }
  notifyUi();
  try {
    const ok = panel.toggleTab({
      tab: { id: "swarm", context: { kind: "thread" }, availability: "fixed" },
    });
    if (!ok && targetId) {
      pendingOpenThreads.add(targetId);
      notifyUi();
    }
  } catch {
    // Ignore when focused surface has no right side panel.
  }
}

function useSwarmTabVisible({ threadId }: ExperimentalThreadTabProps): boolean {
  const uiTick = useUiTick();
  useSwarmStoreTick();
  const { values } = useSettings();
  const panel = experimental_useAppPanel();
  const query = experimental_useRpcQuery({
    contract: swarmRpcContract,
    method: "getSwarmBoard",
    input: { threadId },
  });

  const data = query.data;
  const hasData = data !== undefined;
  const exists = Boolean(data?.exists);
  const swarmId = data?.swarmId ?? data?.providerThreadId ?? null;
  const createdAt = data?.createdAt ?? null;
  const autoOpenEnabled = values?.autoOpenSwarmBoard !== false;
  const manuallyOpened = manuallyOpenedThreads.has(threadId);

  const prevStateRef = useRef<{ threadId: string; exists: boolean } | null>(null);

  useEffect(() => {
    if (!data) return;
    recordSwarmSnapshot(threadId, data);
  }, [data, threadId]);

  useEffect(() => {
    if (pendingOpenThreads.has(threadId)) {
      try {
        const opened = panel.openTab({
          tab: { id: "swarm", context: { kind: "thread" }, availability: "fixed" },
        });
        if (opened) pendingOpenThreads.delete(threadId);
      } catch {
        // Ignore surfaces without a side panel.
      }
    }

    if (!hasData) return;
    const prev = prevStateRef.current;
    const transitionedToLive = prev !== null && prev.threadId === threadId && !prev.exists && exists;
    prevStateRef.current = { threadId, exists };

    if (!exists || !autoOpenEnabled) return;
    const key = `${threadId}:${swarmId ?? "default"}`;
    if (autoOpenedSwarms.has(key)) return;
    if (!transitionedToLive && !isRecentSwarm(createdAt)) return;

    try {
      const opened = panel.openTab({
        tab: { id: "swarm", context: { kind: "thread" }, availability: "fixed" },
      });
      if (opened) autoOpenedSwarms.add(key);
    } catch {
      // Ignore surfaces without a side panel.
    }
  }, [autoOpenEnabled, createdAt, exists, hasData, manuallyOpened, panel, swarmId, threadId, uiTick]);

  // Keep the fixed Swarm tab present across ALL threads whenever any swarm exists,
  // so switching between swarm and non-swarm threads never makes the right panel jump!
  return exists || hasAnyKnownSwarm() || manuallyOpened;
}

function useSwarmContextSegmentVisible({ threadId }: ExperimentalThreadContextSegmentInput): boolean {
  const query = experimental_useRpcQuery({
    contract: swarmRpcContract,
    method: "getSwarmBoard",
    input: { threadId },
  });
  return Boolean(query.data?.exists);
}

function SwarmContextSummary({ threadId }: ExperimentalThreadContextSegmentProps) {
  useSwarmStoreTick();
  const panel = experimental_useAppPanel();
  const query = experimental_useRpcQuery({
    contract: swarmRpcContract,
    method: "getSwarmBoard",
    input: { threadId },
  });

  const data = query.data;
  if (!data?.exists) return null;

  const summary = getSwarmSummary(threadId);
  const isActive = summary ? summary.active : data.members.some((m) => !m.killed);
  const activeCount = data.members.filter((m) => !m.killed).length;
  const postLabel = data.totalMessages === 1 ? "1 post" : `${data.totalMessages} posts`;

  return (
    <TooltipProvider delayDuration={350}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => requestToggleSwarm(threadId, panel)}
            className="h-auto min-w-0 gap-1.5 rounded px-1 py-0.5 text-xs font-normal text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <SwarmGlyph
              activeCore={isActive}
              className={`h-3.5 w-3.5 shrink-0 ${
                isActive ? "text-amber-300/80" : "text-muted-foreground/75"
              }`}
            />
            <span className="truncate font-medium text-foreground">
              {data.title ?? "Swarm"}
            </span>
            <span className="shrink-0 text-muted-foreground">
              · {activeCount} active · {postLabel}
            </span>
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          {data.title ? `Toggle Swarm Hive: ${data.title}` : "Toggle Swarm Hive"}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function readEditableText(target: EventTarget | null): string | null {
  if (!(target instanceof HTMLElement)) return null;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) {
    return target.value;
  }
  const editable = target.closest<HTMLElement>("[contenteditable='true']");
  return editable ? editable.textContent ?? "" : null;
}

function SwarmComposerWatcher() {
  const composer = useComposer();
  const panel = experimental_useAppPanel();
  const { values } = useSettings();
  const threadId = composer.scope.kind === "thread" ? composer.scope.threadId : null;

  const stateRef = useRef({ composer, panel, threadId, intercept: values?.interceptSlashCommand !== false });
  stateRef.current = {
    composer,
    panel,
    threadId,
    intercept: values?.interceptSlashCommand !== false,
  };

  useRealtime("swarm-open-request", (payload: unknown) => {
    const reqThreadId =
      payload && typeof payload === "object" && "threadId" in payload
        ? (payload as { threadId?: unknown }).threadId
        : null;
    if (typeof reqThreadId === "string" && reqThreadId === stateRef.current.threadId) {
      requestOpenSwarm(reqThreadId, stateRef.current.panel);
    }
  });

  useEffect(() => {
    const triggerBoard = () => {
      const cur = stateRef.current;
      if (!cur.threadId) return;
      cur.composer.replace({ text: "", mentions: [] });
      requestOpenSwarm(cur.threadId, cur.panel);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const cur = stateRef.current;
      if (!cur.intercept || !cur.threadId) return;
      if (event.key !== "Enter" || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) {
        return;
      }
      if (!SLASH_BOARD_RE.test(cur.composer.text.trim())) return;
      const targetText = readEditableText(event.target);
      if (targetText !== null && !SLASH_BOARD_RE.test(targetText.trim())) return;

      event.preventDefault();
      event.stopImmediatePropagation();
      triggerBoard();
    };

    const onClick = (event: MouseEvent) => {
      const cur = stateRef.current;
      if (!cur.intercept || !cur.threadId) return;
      if (!SLASH_BOARD_RE.test(cur.composer.text.trim())) return;
      if (!(event.target instanceof Element)) return;
      const sendBtn = event.target.closest<HTMLButtonElement>(
        'button[type="submit"], button[aria-label*="Send" i], button[aria-label*="Отправить" i]',
      );
      if (!sendBtn) return;

      event.preventDefault();
      event.stopImmediatePropagation();
      triggerBoard();
    };

    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("click", onClick, true);
    };
  }, []);

  return null;
}

function useHeaderSwarmSummaries(threadIds: readonly string[]): Map<string, SwarmThreadSummary> {
  useSwarmStoreTick();
  const rpc = useRpc<typeof swarmRpcContract>();
  const probedRef = useRef(new Set<string>());

  useEffect(() => {
    const missing = threadIds.filter((id) => !getSwarmSummary(id) && !probedRef.current.has(id));
    if (missing.length === 0) return;
    for (const id of missing) probedRef.current.add(id);
    rpc
      .call("getSwarmSummaries", { threadIds: missing })
      .then((res) => {
        if (Array.isArray(res?.summaries)) {
          upsertSwarmSummaries(res.summaries);
        }
      })
      .catch(() => {
        for (const id of missing) probedRef.current.delete(id);
      });
  }, [rpc, threadIds]);

  const map = new Map<string, SwarmThreadSummary>();
  for (const id of threadIds) {
    const summary = getSwarmSummary(id);
    if (summary) map.set(id, summary);
  }
  return map;
}

export default definePluginApp((app) => {
  app.slots.experimental_appOverlay({
    id: "swarm-monitor",
    component: SwarmGlobalMonitor,
  });

  // Open Swarm ONLY in the right side panel — never as a full-screen nav page replacing an active thread.
  app.experimental_sidebarFooter.register({
    id: "swarm-hive",
    label: "Swarm Hive (side panel)",
    icon: HIVE_ICON,
    kind: "action",
    onActivate: ({ panel }) => {
      toggleSwarmSidePanelOnly(panel);
    },
  });

  app.slots.experimental_tab({
    id: "swarm",
    title: "Swarm",
    icon: HIVE_ICON,
    tooltip: "Antigravity Swarm Hive",
    layout: "flush",
    context: { kind: "thread" },
    availability: "fixed",
    useVisible: useSwarmTabVisible,
    component: (props) => <SwarmBoardTab {...props} />,
  });

  app.slots.experimental_threadContextSegment({
    id: "swarm",
    title: "Swarm Hive",
    group: "2_swarm",
    useVisible: useSwarmContextSegmentVisible,
    summary: SwarmContextSummary,
  });

  app.slots.experimental_threadAction({
    id: "swarm-board",
    title: "Swarm Hive",
    icon: HIVE_ICON,
    group: "swarm",
    placement: "header",
    useData: ({ threadIds }) => useHeaderSwarmSummaries(threadIds),
    item: ({ thread, data, panel }) => {
      const summary = data.get(thread.id);
      if (!summary?.exists) return null;
      const titleSuffix = summary.title ? ` · ${summary.title}` : "";
      const detail = summary.active
        ? `Swarm active (${summary.workingCount} working, ${summary.waitingCount} waiting)${titleSuffix}`
        : `Swarm finished (${summary.totalMembers} bees)${titleSuffix}`;
      return {
        label: "Swarm",
        detail,
        icon: HIVE_ICON,
        run: () => requestToggleSwarm(thread.id, panel),
      };
    },
  });

  app.composer.customize({
    id: "swarm-board",
    scopes: ["thread"],
    plusMenu: [
      {
        id: "open-swarm-board",
        label: "Open Swarm Hive",
        icon: HIVE_ICON,
        description: "Show the visual /swarm honeycomb hive and board",
        run: ({ composer, panel }) => {
          if (composer.scope.kind === "thread") {
            requestOpenSwarm(composer.scope.threadId, panel);
          }
        },
      },
    ],
    banners: [
      {
        id: "swarm-slash-watcher",
        chrome: "bare",
        component: SwarmComposerWatcher,
      },
    ],
  });

  app.commands.register({
    id: "toggle-swarm-board",
    title: "Swarm: Toggle Hive",
    defaultShortcut: { key: "s", alt: true },
    isAvailable: ({ threadId }) => threadId !== null,
    run: ({ threadId, panel }) => {
      if (threadId) requestToggleSwarm(threadId, panel);
    },
  });
});
