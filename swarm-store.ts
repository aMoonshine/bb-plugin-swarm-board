import { useEffect, useState } from "react";
import {
  loadHiveVisualSettings,
  saveHiveVisualSettings,
  type HiveVisualSettings,
} from "./hive-skins.ts";
import {
  isIndependentSwarmThread,
  type SwarmBoardSnapshot,
  type SwarmMember,
  type SwarmThreadSummary,
} from "./swarm-contract.ts";

const ROLE_OBSERVER_RE = /^(?:narrator|monitor)(?:-\d+)?$/i;

function isTaskWorker(member: SwarmMember): boolean {
  if (member.role === "coordinator" || member.name === "coordinator") return false;
  if (member.role === "hub") return false;
  if (member.role === "monitor" || member.role === "narrator") return false;
  return !ROLE_OBSERVER_RE.test(member.name);
}

export function deriveSummaryFromSnapshot(
  threadId: string,
  snap: SwarmBoardSnapshot,
): SwarmThreadSummary {
  if (!snap.exists) {
    return {
      threadId,
      exists: false,
      active: false,
      workingCount: 0,
      waitingCount: 0,
      totalMembers: 0,
      title: null,
      createdAt: null,
    };
  }
  let workingCount = 0;
  let waitingCount = 0;
  let hasLiveSwarmWorker = false;
  let hasWorkingSubthread = false;
  let hasAnySwarmWorker = false;
  let subthreadCount = 0;

  for (const m of snap.members) {
    const isSub = m.kind === "bb-thread";
    if (isSub && m.role !== "coordinator" && m.name !== "coordinator" && m.role !== "hub") {
      subthreadCount += 1;
    }
    const taskWorker = isTaskWorker(m);
    if (taskWorker && !isSub) hasAnySwarmWorker = true;
    if (m.killed || m.phase.toLowerCase() === "killed") continue;
    const working =
      m.turnEnded === false ||
      (m.phase.toLowerCase() === "running" && m.wakeMode === "working");
    if (taskWorker) {
      if (isSub) {
        if (working) hasWorkingSubthread = true;
      } else {
        hasLiveSwarmWorker = true;
      }
    }
    if (working) workingCount += 1;
    else waitingCount += 1;
  }

  return {
    threadId,
    exists: true,
    active:
      hasLiveSwarmWorker ||
      hasWorkingSubthread ||
      workingCount > 0 ||
      (!hasAnySwarmWorker &&
        subthreadCount === 0 &&
        snap.members.some((m) => !m.killed && m.phase.toLowerCase() !== "killed")),
    workingCount,
    waitingCount,
    totalMembers: snap.members.length,
    title: snap.title,
    createdAt: snap.createdAt,
    hasSubthreads: snap.hasSubthreads ?? subthreadCount > 0,
    subthreadCount,
    rootThreadId: snap.rootThreadId ?? null,
  };
}

const SWARM_DOCKED_STORAGE_KEY = "swarm-board:docked:v1";
const SWARM_DISABLED_STORAGE_KEY = "swarm-board:disabled:v1";
const SWARM_CALM_STORAGE_KEY = "swarm-board:calm-mode:v1";
const BB_SECONDARY_PANEL_WIDTH_KEY = "bb.thread.secondaryPanel.widthPercent";
const BB_SECONDARY_PANEL_WIDTH_PREFIX = "bb.thread.secondaryPanel.widthPercent-";
const MIN_SYNC_PANEL_WIDTH_PCT = 15;
const MAX_SYNC_PANEL_WIDTH_PCT = 95;

function parseValidPanelWidthPct(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const num = typeof raw === "number" ? raw : Number.parseFloat(String(raw));
  if (!Number.isFinite(num) || num < MIN_SYNC_PANEL_WIDTH_PCT || num > MAX_SYNC_PANEL_WIDTH_PCT) {
    return null;
  }
  return Math.round(num * 100) / 100;
}

function readInitialDisabled(): boolean {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage.getItem(SWARM_DISABLED_STORAGE_KEY) === "1";
    }
  } catch {
    // Ignore storage access restrictions.
  }
  return false;
}

function persistDisabled(value: boolean): void {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      if (value) window.localStorage.setItem(SWARM_DISABLED_STORAGE_KEY, "1");
      else window.localStorage.removeItem(SWARM_DISABLED_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access restrictions.
  }
}

function readInitialDocked(): boolean {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      return window.sessionStorage.getItem(SWARM_DOCKED_STORAGE_KEY) === "1";
    }
  } catch {
    // Ignore storage access restrictions.
  }
  return false;
}

function persistDocked(value: boolean): void {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      if (value) window.sessionStorage.setItem(SWARM_DOCKED_STORAGE_KEY, "1");
      else window.sessionStorage.removeItem(SWARM_DOCKED_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access restrictions.
  }
}

function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof window === "undefined") {
      const desc = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
      if (!desc || !("value" in desc) || !desc.value) return null;
      const storage = desc.value as Storage;
      return typeof storage.getItem === "function" &&
        typeof storage.setItem === "function" &&
        typeof storage.removeItem === "function"
        ? storage
        : null;
    }
    const storage = window.localStorage;
    if (
      !storage ||
      typeof storage.getItem !== "function" ||
      typeof storage.setItem !== "function" ||
      typeof storage.removeItem !== "function"
    ) {
      return null;
    }
    return storage;
  } catch {
    return null;
  }
}

function readInitialCalmMode(): boolean {
  try {
    const storage = getSafeLocalStorage();
    if (storage) return storage.getItem(SWARM_CALM_STORAGE_KEY) === "1";
  } catch {
    // Ignore storage access restrictions.
  }
  return false;
}

function persistCalmMode(value: boolean): void {
  try {
    const storage = getSafeLocalStorage();
    if (storage) {
      if (value) storage.setItem(SWARM_CALM_STORAGE_KEY, "1");
      else storage.removeItem(SWARM_CALM_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access restrictions.
  }
}

const SNAPSHOT_SUMMARY_GRACE_MS = 10_000;
const LOCAL_CREATED_TS_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/;

function parseSummaryCreatedMs(raw: string | null): number {
  if (!raw) return 0;
  const trimmed = raw.trim();
  const local = LOCAL_CREATED_TS_RE.exec(trimmed);
  if (local) {
    const ms = new Date(
      Number(local[1]),
      Number(local[2]) - 1,
      Number(local[3]),
      Number(local[4]),
      Number(local[5]),
      Number(local[6]),
    ).getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : 0;
}

const summariesMap = new Map<string, SwarmThreadSummary>();
const snapshotsMap = new Map<string, SwarmBoardSnapshot>();
const snapshotUpdatedAtMap = new Map<string, number>();
const threadTitlesMap = new Map<string, string>();
const parentByThreadId = new Map<string, string>();
const liveSwarmVisibleThreads = new Set<string>();
const listeners = new Set<() => void>();
let lastActiveSwarmThreadId: string | null = null;
let pinnedSwarmThreadId: string | null = null;
let lastVisitedHostThreadId: string | null = null;
let swarmDisabled: boolean = readInitialDisabled();
let swarmDocked: boolean = !swarmDisabled && readInitialDocked();
let swarmCalmMode: boolean = readInitialCalmMode();
let hiveVisualSettingsState: HiveVisualSettings = loadHiveVisualSettings();

function emit(): void {
  for (const fn of listeners) fn();
}

export function subscribeSwarmStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSwarmStoreTick(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => subscribeSwarmStore(() => setTick((n) => n + 1)), []);
  return tick;
}

function summaryChanged(prev: SwarmThreadSummary | undefined, next: SwarmThreadSummary): boolean {
  if (!prev) return true;
  return (
    prev.exists !== next.exists ||
    prev.active !== next.active ||
    prev.workingCount !== next.workingCount ||
    prev.waitingCount !== next.waitingCount ||
    prev.totalMembers !== next.totalMembers ||
    prev.title !== next.title ||
    prev.createdAt !== next.createdAt ||
    Boolean(prev.hasSubthreads) !== Boolean(next.hasSubthreads) ||
    (prev.subthreadCount ?? 0) !== (next.subthreadCount ?? 0) ||
    (prev.rootThreadId ?? null) !== (next.rootThreadId ?? null)
  );
}

export function upsertSwarmSummaries(items: readonly SwarmThreadSummary[]): void {
  const now = Date.now();
  let changed = false;
  for (const item of items) {
    const canonicalId =
      item.exists && item.rootThreadId && item.rootThreadId !== item.threadId
        ? item.rootThreadId
        : item.threadId;
    if (canonicalId !== item.threadId) {
      if (parentByThreadId.get(item.threadId) !== canonicalId) {
        parentByThreadId.set(item.threadId, canonicalId);
        changed = true;
      }
      if (summariesMap.delete(item.threadId)) {
        changed = true;
      }
    }

    const prev = summariesMap.get(canonicalId);
    // Transient 4.5s summary probe errors must never erase an already-known swarm.
    if (prev?.exists && !item.exists) {
      continue;
    }
    // Avoid overwriting fresh detailed snapshot telemetry while the live board poll is active.
    const snapAt = snapshotUpdatedAtMap.get(canonicalId);
    if (prev?.exists && snapAt !== undefined && now - snapAt < SNAPSHOT_SUMMARY_GRACE_MS) {
      continue;
    }
    const next: SwarmThreadSummary = {
      ...item,
      threadId: canonicalId,
      createdAt: item.createdAt ?? prev?.createdAt ?? null,
    };
    if (summaryChanged(prev, next)) {
      summariesMap.set(canonicalId, next);
      changed = true;
    }
    if (
      next.exists &&
      (!lastActiveSwarmThreadId ||
        (pinnedSwarmThreadId === null && lastVisitedHostThreadId === canonicalId))
    ) {
      if (lastActiveSwarmThreadId !== canonicalId) {
        lastActiveSwarmThreadId = canonicalId;
        changed = true;
      }
    }
  }
  if (changed) emit();
}

export function recordSwarmSnapshot(threadId: string, snap: SwarmBoardSnapshot): void {
  const canonicalId =
    snap.exists && snap.rootThreadId && snap.rootThreadId !== threadId
      ? snap.rootThreadId
      : threadId;
  let changed = false;

  if (canonicalId !== threadId) {
    if (parentByThreadId.get(threadId) !== canonicalId) {
      parentByThreadId.set(threadId, canonicalId);
      changed = true;
    }
    if (summariesMap.delete(threadId)) changed = true;
    if (snapshotsMap.delete(threadId)) changed = true;
    snapshotUpdatedAtMap.delete(threadId);
  }

  if (snap.exists) {
    snapshotsMap.set(canonicalId, snap);
    snapshotUpdatedAtMap.set(canonicalId, Date.now());
  } else {
    snapshotsMap.delete(canonicalId);
    snapshotUpdatedAtMap.delete(canonicalId);
  }
  const rawSummary = deriveSummaryFromSnapshot(canonicalId, snap);
  const prev = summariesMap.get(canonicalId);
  const summary: SwarmThreadSummary = {
    ...rawSummary,
    createdAt: rawSummary.createdAt ?? prev?.createdAt ?? null,
  };
  if (summaryChanged(prev, summary)) changed = true;
  summariesMap.set(canonicalId, summary);
  if (
    summary.exists &&
    (lastVisitedHostThreadId === threadId || lastVisitedHostThreadId === canonicalId) &&
    pinnedSwarmThreadId === null
  ) {
    if (lastActiveSwarmThreadId !== canonicalId) {
      lastActiveSwarmThreadId = canonicalId;
      changed = true;
    }
  }
  if (changed) emit();
}

export function getCachedSwarmSnapshot(threadId: string): SwarmBoardSnapshot | undefined {
  const direct = snapshotsMap.get(threadId);
  if (direct) return direct;
  const resolved = findAncestorSwarmId(threadId);
  return resolved ? snapshotsMap.get(resolved) : undefined;
}

export function isSwarmCalmMode(): boolean {
  return swarmCalmMode;
}

export function setSwarmCalmMode(next: boolean): void {
  const normalized = Boolean(next);
  persistCalmMode(normalized);
  if (swarmCalmMode === normalized) return;
  swarmCalmMode = normalized;
  emit();
}

export function reloadSwarmCalmModeFromStorage(): boolean {
  const next = readInitialCalmMode();
  if (next !== swarmCalmMode) {
    swarmCalmMode = next;
    emit();
  }
  return swarmCalmMode;
}

export function useSwarmCalmMode(): boolean {
  const [calm, setCalm] = useState(() => swarmCalmMode);
  useEffect(() => {
    const sync = () => setCalm(swarmCalmMode);
    sync();
    return subscribeSwarmStore(sync);
  }, []);
  return calm;
}

export function getHiveVisualSettingsState(): HiveVisualSettings {
  return hiveVisualSettingsState;
}

export function setHiveVisualSettingsState(next: HiveVisualSettings): void {
  saveHiveVisualSettings(next);
  hiveVisualSettingsState = loadHiveVisualSettings();
  emit();
}

export function useHiveVisualSettings(): HiveVisualSettings {
  const [settings, setSettings] = useState<HiveVisualSettings>(() => hiveVisualSettingsState);
  useEffect(() => {
    const sync = () => setSettings(hiveVisualSettingsState);
    sync();
    return subscribeSwarmStore(sync);
  }, []);
  return settings;
}

export function isSwarmDisabled(): boolean {
  return swarmDisabled;
}

export function setSwarmDisabled(next: boolean): void {
  if (swarmDisabled === next && (!next || (!swarmDocked && liveSwarmVisibleThreads.size === 0))) {
    return;
  }
  swarmDisabled = next;
  persistDisabled(next);
  if (next) {
    swarmDocked = false;
    persistDocked(false);
    liveSwarmVisibleThreads.clear();
  }
  emit();
}

export function useSwarmDisabled(): boolean {
  const [disabled, setDisabled] = useState(() => swarmDisabled);
  useEffect(() => subscribeSwarmStore(() => setDisabled(swarmDisabled)), []);
  return disabled;
}

export function isSwarmDocked(): boolean {
  return !swarmDisabled && swarmDocked;
}

export function setSwarmDocked(next: boolean): void {
  if (next && swarmDisabled) {
    swarmDisabled = false;
    persistDisabled(false);
  }
  if (swarmDocked === next) {
    if (next) emit();
    return;
  }
  swarmDocked = next;
  persistDocked(next);
  emit();
}

export function setSwarmTabShowing(threadId: string, showing: boolean): void {
  if (showing && swarmDisabled) return;
  const had = liveSwarmVisibleThreads.has(threadId);
  if (showing === had) return;
  if (showing) {
    liveSwarmVisibleThreads.add(threadId);
    // Clear stale per-thread overrides on OTHER threads only (never touching the active thread or global key)
    unifyOtherThreadsPanelWidthOverrides(threadId, { promoteActiveOverrideToGlobal: false });
  } else {
    liveSwarmVisibleThreads.delete(threadId);
  }
  emit();
}

export function isAnySwarmTabShowing(): boolean {
  return !swarmDisabled && liveSwarmVisibleThreads.size > 0;
}

export function isSwarmSidebarActive(): boolean {
  return !swarmDisabled && (swarmDocked || liveSwarmVisibleThreads.size > 0);
}

export function getLastVisitedHostThreadId(): string | null {
  return lastVisitedHostThreadId;
}

function dispatchStorageNotification(
  storage: Storage,
  key: string,
  oldValue: string | null,
  newValue: string | null,
): void {
  try {
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
      const ev =
        typeof StorageEvent === "function"
          ? new StorageEvent("storage", {
              key,
              oldValue,
              newValue,
              storageArea: storage,
            })
          : null;
      if (ev) window.dispatchEvent(ev);
    }
  } catch {
    // Ignore environments where synthetic StorageEvent construction is unsupported.
  }
}

/**
 * Clears stale per-thread `bb.thread.secondaryPanel.widthPercent-*` overrides on OTHER threads so
 * switching threads inherits BB's own live global `bb.thread.secondaryPanel.widthPercent` without
 * ever fighting or snapping back the user's current resize drag.
 */
export function unifyOtherThreadsPanelWidthOverrides(
  activeThreadId?: string | null,
  options?: {
    promoteActiveOverrideToGlobal?: boolean;
    storageOverride?: Storage | null;
  },
): number {
  let storage: Storage | null = options?.storageOverride ?? null;
  if (!storage) {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        storage = window.localStorage;
      }
    } catch {
      storage = null;
    }
  }
  if (!storage) return 0;

  const activeKey = activeThreadId
    ? `${BB_SECONDARY_PANEL_WIDTH_PREFIX}${encodeURIComponent(activeThreadId)}`
    : null;
  let changedCount = 0;

  // Optionally promote the currently visible thread's override to global when enabling docked mode,
  // so other threads match the width the user is currently looking at.
  if (options?.promoteActiveOverrideToGlobal && activeKey) {
    try {
      const activeRaw = storage.getItem(activeKey);
      const validActive = parseValidPanelWidthPct(activeRaw);
      if (validActive !== null) {
        const serialized = String(validActive);
        const prevGlobal = storage.getItem(BB_SECONDARY_PANEL_WIDTH_KEY);
        if (prevGlobal !== serialized) {
          storage.setItem(BB_SECONDARY_PANEL_WIDTH_KEY, serialized);
          dispatchStorageNotification(storage, BB_SECONDARY_PANEL_WIDTH_KEY, prevGlobal, serialized);
          changedCount += 1;
        }
      }
    } catch {
      // Ignore storage failures.
    }
  }

  const otherOverrideKeys: string[] = [];
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && k.startsWith(BB_SECONDARY_PANEL_WIDTH_PREFIX) && k !== activeKey) {
        otherOverrideKeys.push(k);
      }
    }
  } catch {
    // Ignore enumeration errors.
  }

  for (const key of otherOverrideKeys) {
    try {
      const oldValue = storage.getItem(key);
      if (oldValue === null) continue;
      storage.removeItem(key);
      dispatchStorageNotification(storage, key, oldValue, null);
      changedCount += 1;
    } catch {
      // Ignore individual key failures.
    }
  }

  return changedCount;
}

export function syncSidebarThreadTitles(
  threads: ReadonlyArray<{
    id: string;
    title?: string | null;
    titleFallback?: string | null;
    parentThreadId?: string | null;
    originKind?: string | null;
  }>,
): void {
  let changed = false;
  for (const t of threads) {
    const clean =
      (typeof t.title === "string" ? t.title.trim() : "") ||
      (typeof t.titleFallback === "string" ? t.titleFallback.trim() : "");
    if (clean && threadTitlesMap.get(t.id) !== clean) {
      threadTitlesMap.set(t.id, clean);
      changed = true;
    }
    const nextParent =
      typeof t.parentThreadId === "string" &&
      t.parentThreadId.length > 0 &&
      t.originKind !== "fork" &&
      !isIndependentSwarmThread(t)
        ? t.parentThreadId
        : null;
    const prevParent = parentByThreadId.get(t.id) ?? null;
    if (nextParent !== prevParent) {
      if (nextParent) parentByThreadId.set(t.id, nextParent);
      else parentByThreadId.delete(t.id);
      changed = true;
    }
  }
  if (changed) emit();
}

export function getThreadDisplayTitle(
  threadId: string,
  fallbackSwarmTitle?: string | null,
): string {
  const bbTitle = threadTitlesMap.get(threadId);
  if (bbTitle && bbTitle.length > 0) return bbTitle;
  const fallback = fallbackSwarmTitle?.trim();
  if (fallback && fallback.length > 0) return fallback;
  return `Swarm ${threadId.slice(-6)}`;
}

function findAncestorSwarmId(threadId: string): string | null {
  if (summariesMap.get(threadId)?.exists) return threadId;
  const ownSnap = snapshotsMap.get(threadId);
  if (ownSnap?.exists && (ownSnap.rootThreadId ?? threadId) === threadId) {
    return threadId;
  }
  let cursor: string | undefined = parentByThreadId.get(threadId);
  const visited = new Set<string>([threadId]);
  for (let hop = 0; hop < 8 && cursor; hop += 1) {
    if (visited.has(cursor)) break;
    visited.add(cursor);
    if (summariesMap.get(cursor)?.exists) return cursor;
    cursor = parentByThreadId.get(cursor);
  }
  return null;
}

export function resolveOwnThreadSwarmId(threadId: string): string | null {
  return findAncestorSwarmId(threadId);
}

export function getSwarmSummary(threadId: string): SwarmThreadSummary | undefined {
  const resolved = findAncestorSwarmId(threadId);
  return resolved ? summariesMap.get(resolved) : summariesMap.get(threadId);
}

export function getAllKnownSwarms(): SwarmThreadSummary[] {
  const existing = [...summariesMap.values()].filter((s) => s.exists);
  existing.sort((a, b) => {
    const ta = parseSummaryCreatedMs(a.createdAt);
    const tb = parseSummaryCreatedMs(b.createdAt);
    if (ta !== tb) return tb - ta;
    return a.threadId.localeCompare(b.threadId);
  });
  return existing;
}

export function getActiveSwarmCount(): number {
  let count = 0;
  for (const s of summariesMap.values()) {
    if (s.exists && s.active) count += 1;
  }
  return count;
}

export function hasAnyKnownSwarm(): boolean {
  for (const s of summariesMap.values()) {
    if (s.exists) return true;
  }
  return false;
}

export function notifyHostThreadChanged(threadId: string): void {
  if (lastVisitedHostThreadId === threadId) return;
  lastVisitedHostThreadId = threadId;
  // Switching chat threads clears manual swarm-chip pin so if the new thread
  // has its own swarm, the side panel automatically follows it!
  pinnedSwarmThreadId = null;
  const resolved = findAncestorSwarmId(threadId);
  if (resolved) lastActiveSwarmThreadId = resolved;
  emit();
}

export function selectSwarmInPanel(targetThreadId: string): void {
  pinnedSwarmThreadId = targetThreadId;
  lastActiveSwarmThreadId = targetThreadId;
  emit();
}

export function focusOwnThreadSwarm(threadId: string): void {
  pinnedSwarmThreadId = null;
  lastVisitedHostThreadId = threadId;
  const resolved = findAncestorSwarmId(threadId);
  if (resolved) lastActiveSwarmThreadId = resolved;
  emit();
}

export function resolveDisplayedSwarmThreadId(currentThreadId: string): string {
  if (pinnedSwarmThreadId && summariesMap.get(pinnedSwarmThreadId)?.exists) {
    return pinnedSwarmThreadId;
  }
  const resolved = findAncestorSwarmId(currentThreadId);
  if (resolved) {
    lastActiveSwarmThreadId = resolved;
    return resolved;
  }
  if (lastActiveSwarmThreadId && summariesMap.get(lastActiveSwarmThreadId)?.exists) {
    return lastActiveSwarmThreadId;
  }
  const first = getAllKnownSwarms()[0];
  return first ? first.threadId : currentThreadId;
}
