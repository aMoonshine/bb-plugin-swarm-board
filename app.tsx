import { useEffect, useRef, useState } from "react";
import {
  definePluginApp,
  experimental_useAppPanel,
  experimental_usePanelTabs,
  experimental_useRpcQuery,
  useComposer,
  useRealtime,
  useRpc,
  useSettings,
  type ExperimentalPanelController,
  type ExperimentalPanelTabs,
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
  getLastVisitedHostThreadId,
  getSwarmSummary,
  hasAnyKnownSwarm,
  isAnySwarmTabShowing,
  isSwarmDisabled,
  isSwarmDocked,
  recordSwarmSnapshot,
  setSwarmDisabled,
  setSwarmDocked,
  setSwarmTabShowing,
  unifyOtherThreadsPanelWidthOverrides,
  upsertSwarmSummaries,
  useSwarmDisabled,
  useSwarmStoreTick,
} from "./swarm-store.js";
import { SwarmBoardTab, SwarmGlyph } from "./ui-swarm-board.js";

const RECENT_SWARM_AUTO_OPEN_WINDOW_MS = 2 * 60 * 1000;
const DOCKED_THREAD_SETTLE_MS = 450;
const SLASH_BOARD_RE = /^\/swarm(?:\s+board|-board)$/i;
const HIVE_ICON = "swarm-board/hive";
const SWARM_FIXED_TAB = {
  tab: { id: "swarm", context: { kind: "thread" as const }, availability: "fixed" as const },
};

function isSwarmTabSelected(tabs: ExperimentalPanelTabs): boolean {
  if (!tabs.open || !tabs.selectedKey) return false;
  return tabs.tabs.some(
    (t) =>
      t.key === tabs.selectedKey &&
      t.detail.kind === "plugin" &&
      t.detail.tab.id === "swarm",
  );
}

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
  setSwarmDisabled(false);
  focusOwnThreadSwarm(threadId);
  manuallyOpenedThreads.add(threadId);
  pendingOpenThreads.add(threadId);
  if (panel) {
    try {
      const opened = panel.openTab(SWARM_FIXED_TAB);
      if (opened) pendingOpenThreads.delete(threadId);
    } catch {
      // Tab opens on next render after useVisible flips true.
    }
  }
  notifyUi();
}

function requestToggleSwarm(threadId: string, panel: ExperimentalPanelController): void {
  focusOwnThreadSwarm(threadId);
  try {
    if (!isSwarmDisabled() && isSwarmTabSelected(panel.getTabs())) {
      setSwarmDocked(false);
      panel.close();
      notifyUi();
      return;
    }
  } catch {
    // Fall through to standard toggle.
  }
  setSwarmDisabled(false);
  manuallyOpenedThreads.add(threadId);
  notifyUi();
  try {
    const ok = panel.openTab(SWARM_FIXED_TAB);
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

function toggleSwarmDockedMode(panel: ExperimentalPanelController, preferredThreadId?: string | null): void {
  let currentlyShowing = false;
  try {
    currentlyShowing = isSwarmTabSelected(panel.getTabs());
  } catch {
    currentlyShowing = false;
  }

  const currentlyActive =
    !isSwarmDisabled() && (isSwarmDocked() || currentlyShowing || isAnySwarmTabShowing());

  if (currentlyActive) {
    // Fully turn OFF Swarm Hive: unmount tab, halt all rendering/polling, dim footer icon.
    setSwarmDisabled(true);
    manuallyOpenedThreads.clear();
    pendingOpenThreads.clear();
    if (currentlyShowing) {
      try {
        panel.close();
      } catch {
        // Ignore surfaces without a right side panel.
      }
    }
    notifyUi();
    return;
  }

  const activeTid = preferredThreadId ?? getLastVisitedHostThreadId();
  const targetId = activeTid ?? getAllKnownSwarms()[0]?.threadId ?? null;
  setSwarmDisabled(false);
  if (targetId) {
    manuallyOpenedThreads.add(targetId);
    pendingOpenThreads.add(targetId);
  }
  unifyOtherThreadsPanelWidthOverrides(activeTid, { promoteActiveOverrideToGlobal: true });
  setSwarmDocked(true);
  notifyUi();
  try {
    const opened = panel.openTab(SWARM_FIXED_TAB);
    if (opened && targetId) {
      pendingOpenThreads.delete(targetId);
    }
  } catch {
    // Ignore when focused surface has no right side panel; docked mode will open on the next thread view.
  }
}

function useSwarmTabVisible({ threadId }: ExperimentalThreadTabProps): boolean {
  const uiTick = useUiTick();
  useSwarmStoreTick();
  const disabled = isSwarmDisabled();
  const { values } = useSettings();
  const panel = experimental_useAppPanel();
  const panelTabs = experimental_usePanelTabs();
  const query = experimental_useRpcQuery({
    contract: swarmRpcContract,
    method: "getSwarmBoard",
    input: { threadId },
    enabled: !disabled,
  });

  const data = disabled ? undefined : query.data;
  const hasData = data !== undefined;
  const exists = Boolean(data?.exists);
  const swarmId = data?.swarmId ?? data?.providerThreadId ?? null;
  const createdAt = data?.createdAt ?? null;
  const autoOpenEnabled = values?.autoOpenSwarmBoard !== false;
  const manuallyOpened = manuallyOpenedThreads.has(threadId);
  const docked = isSwarmDocked();
  const swarmSelected = !disabled && isSwarmTabSelected(panelTabs);

  const prevStateRef = useRef<{ threadId: string; exists: boolean } | null>(null);
  const dockSyncRef = useRef<{
    threadId: string;
    docked: boolean;
    enteredAtMs: number;
    prevOpen: boolean;
  }>({
    threadId,
    docked,
    enteredAtMs: Date.now(),
    prevOpen: panelTabs.open,
  });

  useEffect(() => {
    if (!data) return;
    recordSwarmSnapshot(threadId, data);
  }, [data, threadId]);

  useEffect(() => {
    setSwarmTabShowing(threadId, swarmSelected);
    return () => {
      setSwarmTabShowing(threadId, false);
    };
  }, [swarmSelected, threadId]);

  // Keep Swarm Hive active across thread switches when docked via the sidebar footer button.
  // Runs in useEffect + rAF (AFTER BB's parent SplitWorkspaceSecondaryPanelHost layout effect)
  // so it never collides with BB's own visibility preservation toggle or bounces the side panel.
  useEffect(() => {
    const now = Date.now();
    const prev = dockSyncRef.current;
    const threadChanged = prev.threadId !== threadId;
    const justDocked = !prev.docked && docked;

    if (threadChanged || justDocked) {
      prev.threadId = threadId;
      prev.docked = docked;
      prev.enteredAtMs = now;
      prev.prevOpen = panelTabs.open;
    }

    if (!docked) {
      prev.docked = false;
      prev.prevOpen = panelTabs.open;
      return;
    }

    const inSettleWindow = now - prev.enteredAtMs <= DOCKED_THREAD_SETTLE_MS;
    if (inSettleWindow) {
      prev.prevOpen = panelTabs.open;
      if (!swarmSelected) {
        let cancelled = false;
        let rafId: number | null = null;
        let rafId2: number | null = null;
        if (typeof window !== "undefined") {
          rafId = window.requestAnimationFrame(() => {
            if (cancelled || !isSwarmDocked()) return;
            try {
              if (!isSwarmTabSelected(panel.getTabs())) {
                const opened = panel.openTab(SWARM_FIXED_TAB);
                if (!opened) {
                  rafId2 = window.requestAnimationFrame(() => {
                    if (cancelled || !isSwarmDocked()) return;
                    try {
                      if (!isSwarmTabSelected(panel.getTabs())) {
                        panel.openTab(SWARM_FIXED_TAB);
                      }
                    } catch {
                      // Ignore surfaces without a side panel.
                    }
                  });
                }
              }
            } catch {
              // Ignore surfaces without a side panel.
            }
          });
        } else {
          try {
            panel.openTab(SWARM_FIXED_TAB);
          } catch {
            // Ignore surfaces without a side panel.
          }
        }
        return () => {
          cancelled = true;
          if (rafId !== null && typeof window !== "undefined") {
            window.cancelAnimationFrame(rafId);
          }
          if (rafId2 !== null && typeof window !== "undefined") {
            window.cancelAnimationFrame(rafId2);
          }
        };
      }
      return;
    }

    // After settle window on the same thread: closing the side panel explicitly turns docked mode off.
    if (prev.prevOpen && !panelTabs.open) {
      setSwarmDocked(false);
    }
    prev.prevOpen = panelTabs.open;
  }, [docked, panel, panelTabs.open, panelTabs.selectedKey, swarmSelected, threadId]);

  useEffect(() => {
    if (disabled) return;
    let cancelled = false;
    let rafId: number | null = null;
    let autoOpenRafId: number | null = null;

    if (pendingOpenThreads.has(threadId)) {
      let opened = false;
      try {
        opened = Boolean(panel.openTab(SWARM_FIXED_TAB));
        if (opened) pendingOpenThreads.delete(threadId);
      } catch {
        // Ignore surfaces without a side panel.
      }
      if (!opened && typeof window !== "undefined") {
        rafId = window.requestAnimationFrame(() => {
          if (cancelled || isSwarmDisabled() || !pendingOpenThreads.has(threadId)) return;
          try {
            if (panel.openTab(SWARM_FIXED_TAB)) {
              pendingOpenThreads.delete(threadId);
            }
          } catch {
            // Ignore surfaces without a side panel.
          }
        });
      }
    }

    if (hasData) {
      const prev = prevStateRef.current;
      const transitionedToLive = prev !== null && prev.threadId === threadId && !prev.exists && exists;
      prevStateRef.current = { threadId, exists };

      if (exists && autoOpenEnabled) {
        const key = `${threadId}:${swarmId ?? "default"}`;
        if (!autoOpenedSwarms.has(key) && (transitionedToLive || isRecentSwarm(createdAt))) {
          let opened = false;
          try {
            opened = Boolean(panel.openTab(SWARM_FIXED_TAB));
            if (opened) autoOpenedSwarms.add(key);
          } catch {
            // Retry on animation frame once fixed tab becomes available.
          }
          if (!opened && typeof window !== "undefined") {
            autoOpenRafId = window.requestAnimationFrame(() => {
              if (cancelled || isSwarmDisabled() || autoOpenedSwarms.has(key)) return;
              try {
                if (panel.openTab(SWARM_FIXED_TAB)) {
                  autoOpenedSwarms.add(key);
                }
              } catch {
                // Ignore surfaces without a side panel.
              }
            });
          }
        }
      }
    }

    return () => {
      cancelled = true;
      if (rafId !== null && typeof window !== "undefined") {
        window.cancelAnimationFrame(rafId);
      }
      if (autoOpenRafId !== null && typeof window !== "undefined") {
        window.cancelAnimationFrame(autoOpenRafId);
      }
    };
  }, [autoOpenEnabled, createdAt, disabled, exists, hasData, manuallyOpened, panel, swarmId, threadId, uiTick]);

  if (disabled) return false;
  // Keep the fixed Swarm tab present across ALL threads whenever docked or any swarm exists,
  // so switching between swarm and non-swarm threads never makes the right panel jump!
  return exists || hasAnyKnownSwarm() || manuallyOpened || docked;
}

function useSwarmContextSegmentVisible({ threadId }: ExperimentalThreadContextSegmentInput): boolean {
  const disabled = useSwarmDisabled();
  const query = experimental_useRpcQuery({
    contract: swarmRpcContract,
    method: "getSwarmBoard",
    input: { threadId },
    enabled: !disabled,
  });
  return !disabled && Boolean(query.data?.exists);
}

function SwarmContextSummary({ threadId }: ExperimentalThreadContextSegmentProps) {
  useSwarmStoreTick();
  const disabled = isSwarmDisabled();
  const panel = experimental_useAppPanel();
  const query = experimental_useRpcQuery({
    contract: swarmRpcContract,
    method: "getSwarmBoard",
    input: { threadId },
    enabled: !disabled,
  });

  const data = query.data;
  if (disabled || !data?.exists) return null;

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
  const disabled = isSwarmDisabled();
  const rpc = useRpc<typeof swarmRpcContract>();
  const probedRef = useRef(new Set<string>());

  useEffect(() => {
    if (disabled) return;
    const missing = threadIds.filter((id) => !getSwarmSummary(id) && !probedRef.current.has(id));
    if (missing.length === 0) return;
    for (const id of missing) probedRef.current.add(id);
    rpc
      .call("getSwarmSummaries", { threadIds: missing })
      .then((res) => {
        if (isSwarmDisabled()) return;
        if (Array.isArray(res?.summaries)) {
          upsertSwarmSummaries(res.summaries);
        }
      })
      .catch(() => {
        for (const id of missing) probedRef.current.delete(id);
      });
  }, [disabled, rpc, threadIds]);

  const map = new Map<string, SwarmThreadSummary>();
  if (disabled) return map;
  for (const id of threadIds) {
    const summary = getSwarmSummary(id);
    if (summary) map.set(id, summary);
  }
  return map;
}

function HiveOutlineIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M20.5 12 16.25 19.36H7.75L3.5 12 7.75 4.64h8.5L20.5 12Z" />
    </svg>
  );
}

export default definePluginApp((app) => {
  app.experimental_icons.register({
    name: HIVE_ICON,
    component: HiveOutlineIcon,
  });

  app.slots.experimental_appOverlay({
    id: "swarm-monitor",
    component: SwarmGlobalMonitor,
  });

  // Open Swarm ONLY in the right side panel — never as a full-screen nav page replacing an active thread.
  app.experimental_sidebarFooter.register({
    id: "swarm-hive",
    label: "Swarm Hive",
    icon: HIVE_ICON,
    kind: "action",
    onActivate: ({ panel }) => {
      toggleSwarmDockedMode(panel);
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
