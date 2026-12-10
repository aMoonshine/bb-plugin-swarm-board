import { useEffect, useMemo, useRef } from "react";
import {
  experimental_useSidebarThreads,
  useBbContext,
  useRpc,
  useSidebarSplitLayout,
} from "@get-bb/plugin-sdk/app";
import { swarmRpcContract } from "./swarm-contract.js";
import {
  getSwarmSummary,
  isSwarmDisabled,
  isSwarmDocked,
  isSwarmSidebarActive,
  notifyHostThreadChanged,
  subscribeSwarmStore,
  syncSidebarThreadTitles,
  unifyOtherThreadsPanelWidthOverrides,
  upsertSwarmSummaries,
  useSwarmDisabled,
} from "./swarm-store.js";

const SUMMARY_POLL_MS = 4500;
const MAX_PROBED_THREADS = 100;
const STYLE_ID = "swarm-board-header-hex-style";
const BTN_CLASS = "swarm-hdr-hex-btn";
const ACTIVE_CLASS = "swarm-hdr-hex-active";
const IDLE_CLASS = "swarm-hdr-hex-idle";
const FOOTER_BTN_CLASS = "swarm-footer-hive-btn";
const FOOTER_ACTIVE_CLASS = "swarm-footer-hive-active";
const HIDDEN_CHILD_CLASS = "swarm-hdr-hex-hidden";
const SVG_CLASS = "swarm-hdr-hex-svg";
const SVG_NS = "http://www.w3.org/2000/svg";

const HEADER_HEX_CSS = `
@keyframes swarm-hdr-core-glow {
  0%, 100% { opacity: 0.72; }
  50% { opacity: 1; }
}
button.${BTN_CLASS} {
  gap: 0 !important;
  padding-left: 6px !important;
  padding-right: 6px !important;
  min-width: 28px !important;
  justify-content: center !important;
  border-color: rgba(113, 113, 122, 0.28) !important;
  background-color: rgba(18, 18, 20, 0.55) !important;
  transition: border-color 180ms ease, background-color 180ms ease, transform 150ms ease !important;
}
button.${BTN_CLASS}:hover {
  border-color: rgba(161, 161, 170, 0.52) !important;
  background-color: rgba(28, 25, 21, 0.78) !important;
}
button.${BTN_CLASS} .${HIDDEN_CHILD_CLASS} {
  display: none !important;
}
button.${BTN_CLASS} .${SVG_CLASS} {
  width: 17px;
  height: 17px;
  display: block;
  overflow: visible;
  pointer-events: none;
}
button.${BTN_CLASS} .swarm-hdr-outer {
  fill: rgba(16, 15, 14, 0.85);
  stroke: rgba(113, 113, 122, 0.72);
  stroke-width: 1.85;
  stroke-linejoin: round;
  transition: stroke 180ms ease, fill 180ms ease;
}
button.${BTN_CLASS} .swarm-hdr-core {
  fill: transparent;
  stroke: rgba(113, 113, 122, 0.45);
  stroke-width: 1.35;
  stroke-linejoin: round;
  transition: fill 180ms ease, stroke 180ms ease, filter 180ms ease;
}
button.${BTN_CLASS}.${IDLE_CLASS}:hover .swarm-hdr-outer {
  stroke: rgba(212, 212, 216, 0.82);
}
button.${BTN_CLASS}.${ACTIVE_CLASS} {
  border-color: rgba(161, 120, 48, 0.5) !important;
  background-color: rgba(20, 15, 7, 0.84) !important;
}
button.${BTN_CLASS}.${ACTIVE_CLASS}:hover {
  border-color: rgba(251, 191, 36, 0.72) !important;
}
button.${BTN_CLASS}.${ACTIVE_CLASS} .swarm-hdr-outer {
  fill: rgba(20, 14, 6, 0.94);
  stroke: rgba(146, 116, 62, 0.85);
}
button.${BTN_CLASS}.${ACTIVE_CLASS} .swarm-hdr-core {
  fill: #fbbf24;
  stroke: #fef08a;
  stroke-width: 1.1;
  animation: swarm-hdr-core-glow 2.2s ease-in-out infinite;
}
button.${FOOTER_BTN_CLASS} {
  transition: color 150ms ease, background-color 150ms ease !important;
}
button.${FOOTER_BTN_CLASS}.${FOOTER_ACTIVE_CLASS} {
  color: var(--sidebar-accent-foreground, var(--foreground)) !important;
  background-color: var(--sidebar-accent, rgba(255, 255, 255, 0.08)) !important;
}
button.${FOOTER_BTN_CLASS}.${FOOTER_ACTIVE_CLASS} [data-icon-root] {
  opacity: 1 !important;
}
`;

function createFlatHexSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", SVG_CLASS);

  const outer = document.createElementNS(SVG_NS, "path");
  outer.setAttribute("class", "swarm-hdr-outer");
  outer.setAttribute("d", "M21.8 12 16.9 20.5H7.1L2.2 12 7.1 3.5h9.8L21.8 12Z");

  const core = document.createElementNS(SVG_NS, "path");
  core.setAttribute("class", "swarm-hdr-core");
  core.setAttribute("d", "M16.5 12 14.25 15.9H9.75L7.5 12 9.75 8.1h4.5L16.5 12Z");

  svg.appendChild(outer);
  svg.appendChild(core);
  return svg;
}

function isSwarmHeaderButton(btn: HTMLButtonElement): boolean {
  if (
    btn.closest(
      '[role="menu"], [role="menuitem"], [role="listbox"], [role="tablist"], [data-bb-plugin="swarm-board"], nav',
    )
  ) {
    return false;
  }
  const text = btn.textContent?.replace(/\s+/g, " ").trim() ?? "";
  if (text !== "Swarm") return false;
  if (btn.querySelector('[data-icon="swarm-board/hive"], [data-plugin-icon-asset*="swarm-board"]')) {
    return true;
  }
  const hasIconEl = Boolean(btn.querySelector('svg, img, [style*="mask"]'));
  return hasIconEl && Boolean(btn.closest("header, [data-split-pane-id]"));
}

function findSwarmFooterButtons(): HTMLButtonElement[] {
  const direct = document.querySelectorAll<HTMLButtonElement>(
    'button[data-testid="plugin-sidebar-footer-item-swarm-board-swarm-hive"], button[aria-label="Swarm Hive"]',
  );
  if (direct.length > 0) return Array.from(direct);
  const candidates = Array.from(
    document.querySelectorAll<HTMLButtonElement>("aside button, nav button, footer button"),
  );
  const matched: HTMLButtonElement[] = [];
  for (const btn of candidates) {
    if (btn.closest('[role="menu"], [role="menuitem"], [data-bb-plugin="swarm-board"], [data-split-pane-id]')) {
      continue;
    }
    const label = (btn.getAttribute("aria-label") ?? btn.getAttribute("title") ?? "").trim();
    if (/^Swarm Hive(?:\s*\(.*\))?$/i.test(label)) {
      matched.push(btn);
    }
  }
  return matched;
}

function decorateSwarmHeaderButton(btn: HTMLButtonElement): void {
  for (const child of Array.from(btn.childNodes)) {
    if (child instanceof Element && child.classList.contains(SVG_CLASS)) continue;
    if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) {
      const wrap = document.createElement("span");
      wrap.className = HIDDEN_CHILD_CLASS;
      wrap.textContent = child.textContent;
      child.parentNode?.replaceChild(wrap, child);
      continue;
    }
    if (child instanceof HTMLElement || child instanceof SVGElement) {
      child.classList.add(HIDDEN_CHILD_CLASS);
    }
  }
  if (!btn.querySelector(`.${SVG_CLASS}`)) {
    btn.appendChild(createFlatHexSvg());
  }
}

export function SwarmGlobalMonitor() {
  const { threads } = experimental_useSidebarThreads();
  const { threadId } = useBbContext();
  const split = useSidebarSplitLayout();
  const rpc = useRpc<typeof swarmRpcContract>();
  const disabled = useSwarmDisabled();

  const focusedThreadId = split?.panes.find((p) => p.isFocused)?.threadId ?? threadId ?? null;
  const focusedRef = useRef<string | null>(focusedThreadId);
  focusedRef.current = focusedThreadId;

  const paneThreadsRef = useRef<Map<string, string>>(new Map());
  const paintRef = useRef<() => void>(() => {});

  useEffect(() => {
    syncSidebarThreadTitles(threads);
  }, [threads]);

  useEffect(() => {
    const nextMap = new Map<string, string>();
    for (const pane of split?.panes ?? []) {
      if (pane.threadId) nextMap.set(pane.paneId, pane.threadId);
    }
    paneThreadsRef.current = nextMap;
    paintRef.current();
  }, [split]);

  useEffect(() => {
    if (focusedThreadId) {
      notifyHostThreadChanged(focusedThreadId);
    }
    paintRef.current();
  }, [focusedThreadId]);

  useEffect(() => {
    if (disabled) return;
    let draggingDivider = false;
    let clearTimer: number | null = null;

    const scheduleClearOthers = () => {
      if (!isSwarmSidebarActive() && !isSwarmDocked()) return;
      if (clearTimer !== null) window.clearTimeout(clearTimer);
      // Wait for BB's own usePanelResizeSnap -> setPersistedWidthPercent to commit first,
      // then remove stale per-thread overrides ONLY on OTHER threads so they inherit BB's new width.
      clearTimer = window.setTimeout(() => {
        clearTimer = null;
        if (!isSwarmSidebarActive() && !isSwarmDocked()) return;
        unifyOtherThreadsPanelWidthOverrides(focusedRef.current, {
          promoteActiveOverrideToGlobal: false,
        });
      }, 60);
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest("[data-panel-resize-snap-handle]")) {
        draggingDivider = true;
      }
    };

    const onDragEnd = () => {
      if (!draggingDivider) return;
      draggingDivider = false;
      scheduleClearOthers();
    };

    const onDblClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest("[data-panel-resize-snap-handle]")) {
        scheduleClearOthers();
      }
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointerup", onDragEnd, true);
    window.addEventListener("pointercancel", onDragEnd, true);
    window.addEventListener("mouseup", onDragEnd, true);
    window.addEventListener("dblclick", onDblClick, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointerup", onDragEnd, true);
      window.removeEventListener("pointercancel", onDragEnd, true);
      window.removeEventListener("mouseup", onDragEnd, true);
      window.removeEventListener("dblclick", onDblClick, true);
      if (clearTimer !== null) window.clearTimeout(clearTimer);
    };
  }, [disabled]);

  const probeIds = useMemo(() => {
    const ids = new Set<string>();
    if (focusedThreadId) ids.add(focusedThreadId);
    for (const pane of split?.panes ?? []) {
      if (pane.threadId) ids.add(pane.threadId);
    }
    for (const t of threads) {
      if (ids.size >= MAX_PROBED_THREADS) break;
      ids.add(t.id);
    }
    return [...ids];
  }, [focusedThreadId, split, threads]);

  const probeIdsKey = probeIds.join(",");
  const probeIdsRef = useRef<string[]>(probeIds);
  probeIdsRef.current = probeIds;

  useEffect(() => {
    if (disabled) return;
    let active = true;
    const runProbe = () => {
      if (!active || isSwarmDisabled()) return;
      if (typeof document !== "undefined" && document.hidden) return;
      const ids = probeIdsRef.current;
      if (ids.length === 0) return;
      rpc
        .call("getSwarmSummaries", { threadIds: ids })
        .then((res) => {
          if (!active || isSwarmDisabled()) return;
          if (Array.isArray(res?.summaries)) {
            upsertSwarmSummaries(res.summaries);
          }
        })
        .catch(() => {
          /* ignore transient poll failures */
        });
    };

    runProbe();
    const timer = window.setInterval(runProbe, SUMMARY_POLL_MS);
    const onVisibility = () => {
      if (!document.hidden) runProbe();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [disabled, rpc, probeIdsKey]);

  useEffect(() => {
    const cleanupDecorations = () => {
      document.querySelectorAll(`.${SVG_CLASS}`).forEach((el) => el.remove());
      document.querySelectorAll(`.${BTN_CLASS}`).forEach((el) => {
        el.classList.remove(BTN_CLASS, ACTIVE_CLASS, IDLE_CLASS);
      });
      document.querySelectorAll(`.${FOOTER_BTN_CLASS}`).forEach((el) => {
        el.classList.remove(FOOTER_BTN_CLASS, FOOTER_ACTIVE_CLASS);
      });
      document.querySelectorAll(`.${HIDDEN_CHILD_CLASS}`).forEach((el) => {
        el.classList.remove(HIDDEN_CHILD_CLASS);
      });
    };

    if (disabled) {
      cleanupDecorations();
      document.getElementById(STYLE_ID)?.remove();
      paintRef.current = () => {};
      return;
    }

    let styleEl = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = STYLE_ID;
      styleEl.textContent = HEADER_HEX_CSS;
      document.head.appendChild(styleEl);
    }

    let paintTimer: number | null = null;
    let paintRaf: number | null = null;

    const paint = () => {
      const footerActive = isSwarmSidebarActive();
      const footerBtns = findSwarmFooterButtons();
      for (const btn of footerBtns) {
        btn.classList.add(FOOTER_BTN_CLASS);
        btn.classList.toggle(FOOTER_ACTIVE_CLASS, footerActive);
      }

      if (isSwarmDisabled()) {
        cleanupDecorations();
        return;
      }

      const headerButtons = Array.from(
        document.querySelectorAll<HTMLButtonElement>(
          `header button, [data-split-pane-id] button, button.${BTN_CLASS}`,
        ),
      );
      for (const btn of headerButtons) {
        const matched = btn.classList.contains(BTN_CLASS) || isSwarmHeaderButton(btn);
        if (!matched) continue;
        btn.classList.add(BTN_CLASS);
        decorateSwarmHeaderButton(btn);

        const pane = btn.closest("[data-split-pane-id]") as HTMLElement | null;
        const tid =
          (pane ? paneThreadsRef.current.get(pane.dataset.splitPaneId ?? "") : null) ??
          focusedRef.current;
        const summary = tid ? getSwarmSummary(tid) : undefined;
        const isActive = Boolean(summary?.active);

        btn.classList.toggle(ACTIVE_CLASS, isActive);
        btn.classList.toggle(IDLE_CLASS, !isActive);
      }
    };

    // Coalesce DOM mutations so streaming chat tokens never trigger per-mutation document scans.
    const schedulePaint = () => {
      if (paintTimer !== null || paintRaf !== null) return;
      paintTimer = window.setTimeout(() => {
        paintTimer = null;
        paintRaf = window.requestAnimationFrame(() => {
          paintRaf = null;
          paint();
        });
      }, 140);
    };

    paintRef.current = paint;
    const unsubStore = subscribeSwarmStore(paint);
    const observer = new MutationObserver((records) => {
      for (const rec of records) {
        if (rec.addedNodes.length > 0 || rec.removedNodes.length > 0) {
          schedulePaint();
          return;
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    paint();

    return () => {
      unsubStore();
      observer.disconnect();
      if (paintTimer !== null) window.clearTimeout(paintTimer);
      if (paintRaf !== null) window.cancelAnimationFrame(paintRaf);
      paintRef.current = () => {};
      cleanupDecorations();
      document.getElementById(STYLE_ID)?.remove();
    };
  }, [disabled]);

  return null;
}
