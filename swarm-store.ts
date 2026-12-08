import { useEffect, useState } from "react";
import type {
  SwarmBoardSnapshot,
  SwarmMember,
  SwarmThreadSummary,
} from "./swarm-contract.js";

const ROLE_OBSERVER_RE = /^(?:narrator|monitor)(?:-\d+)?$/i;

function isTaskWorker(member: SwarmMember): boolean {
  if (member.role === "coordinator" || member.name === "coordinator") return false;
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
  let hasLiveWorker = false;
  let hasAnyWorker = false;

  for (const m of snap.members) {
    const taskWorker = isTaskWorker(m);
    if (taskWorker) hasAnyWorker = true;
    if (m.killed || m.phase.toLowerCase() === "killed") continue;
    if (taskWorker) hasLiveWorker = true;
    const working =
      m.turnEnded === false ||
      (m.phase.toLowerCase() === "running" && m.wakeMode === "working");
    if (working) workingCount += 1;
    else waitingCount += 1;
  }

  return {
    threadId,
    exists: true,
    active: hasLiveWorker || workingCount > 0 || (!hasAnyWorker && snap.members.length > 0),
    workingCount,
    waitingCount,
    totalMembers: snap.members.length,
    title: snap.title,
    createdAt: snap.createdAt,
  };
}

const summariesMap = new Map<string, SwarmThreadSummary>();
const threadTitlesMap = new Map<string, string>();
const listeners = new Set<() => void>();
let lastActiveSwarmThreadId: string | null = null;
let pinnedSwarmThreadId: string | null = null;
let lastVisitedHostThreadId: string | null = null;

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
    prev.createdAt !== next.createdAt
  );
}

export function upsertSwarmSummaries(items: readonly SwarmThreadSummary[]): void {
  let changed = false;
  for (const item of items) {
    if (summaryChanged(summariesMap.get(item.threadId), item)) {
      summariesMap.set(item.threadId, item);
      changed = true;
    }
    if (item.exists && !lastActiveSwarmThreadId) {
      lastActiveSwarmThreadId = item.threadId;
      changed = true;
    }
  }
  if (changed) emit();
}

export function recordSwarmSnapshot(threadId: string, snap: SwarmBoardSnapshot): void {
  const summary = deriveSummaryFromSnapshot(threadId, snap);
  let changed = summaryChanged(summariesMap.get(threadId), summary);
  summariesMap.set(threadId, summary);
  if (summary.exists && lastVisitedHostThreadId === threadId && pinnedSwarmThreadId === null) {
    if (lastActiveSwarmThreadId !== threadId) {
      lastActiveSwarmThreadId = threadId;
      changed = true;
    }
  }
  if (changed) emit();
}

export function syncSidebarThreadTitles(
  threads: ReadonlyArray<{ id: string; title?: string | null }>,
): void {
  let changed = false;
  for (const t of threads) {
    const clean = typeof t.title === "string" ? t.title.trim() : "";
    if (!clean) continue;
    if (threadTitlesMap.get(t.id) !== clean) {
      threadTitlesMap.set(t.id, clean);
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

export function getSwarmSummary(threadId: string): SwarmThreadSummary | undefined {
  return summariesMap.get(threadId);
}

export function getAllKnownSwarms(): SwarmThreadSummary[] {
  const existing = [...summariesMap.values()].filter((s) => s.exists);
  existing.sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    if (a.workingCount !== b.workingCount) return b.workingCount - a.workingCount;
    const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
    const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return tb - ta;
    return (a.title ?? a.threadId).localeCompare(b.title ?? b.threadId);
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
  if (summariesMap.get(threadId)?.exists) {
    lastActiveSwarmThreadId = threadId;
  }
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
  if (summariesMap.get(threadId)?.exists) {
    lastActiveSwarmThreadId = threadId;
  }
  emit();
}

export function resolveDisplayedSwarmThreadId(currentThreadId: string): string {
  if (pinnedSwarmThreadId && summariesMap.get(pinnedSwarmThreadId)?.exists) {
    return pinnedSwarmThreadId;
  }
  if (summariesMap.get(currentThreadId)?.exists) {
    lastActiveSwarmThreadId = currentThreadId;
    return currentThreadId;
  }
  if (lastActiveSwarmThreadId && summariesMap.get(lastActiveSwarmThreadId)?.exists) {
    return lastActiveSwarmThreadId;
  }
  const first = getAllKnownSwarms()[0];
  return first ? first.threadId : currentThreadId;
}
