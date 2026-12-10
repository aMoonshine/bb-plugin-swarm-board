import { type BbPluginApi } from "@get-bb/plugin-sdk";
import {
  extractBbThreadBoardMessages,
  filterFamilySubthreads,
  formatBbTimestamp,
  mapBbThreadToMember,
  mergeSwarmAndBbSubthreads,
  normalizeSubthreadName,
  unwrapBbThreadDetail,
  type BbSubthreadEntry,
  type BbThreadEventLike,
  type BbThreadLike,
} from "./bb-threads.ts";
import {
  emptySwarmBoardSnapshot,
  isIndependentSwarmThread,
  swarmHostContract,
  swarmRpcContract,
  type SwarmBoardSnapshot,
  type SwarmScreenshotData,
  type SwarmThreadSummary,
} from "./swarm-contract.ts";

export { swarmRpcContract };

const MAX_THREAD_IDENTITY_CACHE = 256;
const MAX_SUBTHREAD_DESCENDANTS = 32;
const SUBTHREAD_EVENTS_CACHE_TTL_MS = 30_000;
const SUBTHREAD_SUMMARY_CACHE_TTL_MS = 3_500;
const NATIVE_SWARM_NEGATIVE_TTL_MS = 2_000;
const NATIVE_SWARM_POSITIVE_TTL_MS = 30_000;
const SLASH_BOARD_RE = /^\/swarm(?:\s+board|-board)$/i;

interface CachedNativeSwarmPresence {
  exists: boolean;
  archived: boolean;
  updatedAt: number | null;
  fetchedAtMs: number;
}

interface CachedSubthreadEvents {
  updatedAt: number | null;
  fetchedAtMs: number;
  events: BbThreadEventLike[];
}

interface CachedSubthreadSummary {
  descendantsKey: string;
  fetchedAtMs: number;
  active: boolean;
  workingCount: number;
  waitingCount: number;
  subthreadCount: number;
  title: string | null;
  createdAt: string | null;
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;
  const runWorker = async () => {
    while (nextIdx < items.length) {
      const idx = nextIdx;
      nextIdx += 1;
      results[idx] = await fn(items[idx]!, idx);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => runWorker()));
  return results;
}

interface CachedThreadTarget {
  providerThreadId: string;
  hostId: string;
}

class BoundedCache<K, V> {
  private readonly map = new Map<K, V>();
  private readonly maxSize: number;
  constructor(maxSize: number) {
    this.maxSize = maxSize;
  }

  get(key: K): V | undefined {
    const val = this.map.get(key);
    if (val !== undefined) {
      this.map.delete(key);
      this.map.set(key, val);
    }
    return val;
  }

  set(key: K, value: V): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size > this.maxSize) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
  }

  delete(key: K): void {
    this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }
}

export default async function plugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    autoOpenSwarmBoard: {
      type: "boolean",
      label: "Auto-open Swarm Board when /swarm starts",
      description:
        "Automatically open the Swarm side-panel tab once when a new /swarm session starts on a thread.",
      default: true,
    },
    interceptSlashCommand: {
      type: "boolean",
      label: "Intercept /swarm board in composer",
      description:
        "Open the visual Swarm Board tab instead of sending /swarm board as a chat prompt.",
      default: true,
    },
    appDataDirOverride: {
      type: "string",
      label: "Antigravity app data directory override (optional)",
      description:
        "Leave empty to auto-detect ~/.gemini/antigravity-cli on the target host.",
      default: "",
    },
  });

  let currentSettings = await settings.get();
  settings.onChange((next) => {
    currentSettings = next;
  });

  const hostClient = bb.hosts.experimental_client({ contract: swarmHostContract });
  const threadIdentityCache = new BoundedCache<string, CachedThreadTarget>(MAX_THREAD_IDENTITY_CACHE);
  const subthreadEventsCache = new BoundedCache<string, CachedSubthreadEvents>(MAX_THREAD_IDENTITY_CACHE);
  const subthreadSummaryCache = new BoundedCache<string, CachedSubthreadSummary>(MAX_THREAD_IDENTITY_CACHE);
  const archivedThreadCache = new BoundedCache<string, BbThreadLike>(MAX_THREAD_IDENTITY_CACHE);
  const nativeSwarmExistsCache = new BoundedCache<string, CachedNativeSwarmPresence>(
    MAX_THREAD_IDENTITY_CACHE,
  );
  const childToRootCache = new BoundedCache<string, string>(MAX_THREAD_IDENTITY_CACHE);
  const threadTargetRevisions = new BoundedCache<string, number>(MAX_THREAD_IDENTITY_CACHE);
  let disposeGeneration = 0;

  function bumpTargetRevision(threadId: string): number {
    const next = (threadTargetRevisions.get(threadId) ?? 0) + 1;
    threadTargetRevisions.set(threadId, next);
    return next;
  }

  function handleThreadLifecycleEvent(
    thread: BbThreadLike,
    options?: { dropIdentity?: boolean; extraParentId?: string | null },
  ): void {
    const affected = new Set<string>([thread.id]);
    const cachedRoot = childToRootCache.get(thread.id);
    if (cachedRoot) affected.add(cachedRoot);
    if (thread.parentThreadId && thread.originKind !== "fork") {
      affected.add(thread.parentThreadId);
      const grandRoot = childToRootCache.get(thread.parentThreadId);
      if (grandRoot) affected.add(grandRoot);
    }
    if (options?.extraParentId) {
      affected.add(options.extraParentId);
      const extraRoot = childToRootCache.get(options.extraParentId);
      if (extraRoot) affected.add(extraRoot);
    }

    if (options?.dropIdentity) {
      bumpTargetRevision(thread.id);
      threadIdentityCache.delete(thread.id);
      const cachedPresence = nativeSwarmExistsCache.get(thread.id);
      if (!cachedPresence?.exists) {
        nativeSwarmExistsCache.delete(thread.id);
      }
    }
    if (thread.deletedAt) {
      nativeSwarmExistsCache.delete(thread.id);
    }
    subthreadEventsCache.delete(thread.id);
    archivedThreadCache.delete(thread.id);
    for (const id of affected) {
      subthreadSummaryCache.delete(id);
    }
    bb.rpc.experimental_invalidate([...affected].map((id) => `swarm:${id}`));
  }

  async function hasThreadNativeSwarm(
    threadId: string,
    signal: AbortSignal,
    meta?: { archivedAt?: number | null; updatedAt?: number | null },
  ): Promise<boolean> {
    const now = Date.now();
    const archived = typeof meta?.archivedAt === "number" && Number.isFinite(meta.archivedAt);
    const updatedAt =
      typeof meta?.updatedAt === "number" && Number.isFinite(meta.updatedAt) ? meta.updatedAt : null;
    const cached = nativeSwarmExistsCache.get(threadId);
    if (cached) {
      if (archived && cached.archived) return cached.exists;
      const ttl = cached.exists ? NATIVE_SWARM_POSITIVE_TTL_MS : NATIVE_SWARM_NEGATIVE_TTL_MS;
      if ((updatedAt === null || cached.updatedAt === updatedAt) && now - cached.fetchedAtMs < ttl) {
        return cached.exists;
      }
    }

    const target = await resolveThreadTarget(threadId, signal);
    if (!target || signal.aborted) return cached?.exists ?? false;
    try {
      const override = currentSettings.appDataDirOverride.trim();
      const res = await hostClient.call(
        "readSwarmSummary",
        {
          providerThreadId: target.providerThreadId,
          ...(override ? { appDataDirOverride: override } : {}),
        },
        { hostId: target.hostId, signal },
      );
      const exists = Boolean(res?.exists);
      if (!signal.aborted) {
        nativeSwarmExistsCache.set(threadId, { exists, archived, updatedAt, fetchedAtMs: now });
      }
      return exists;
    } catch {
      return cached?.exists ?? false;
    }
  }

  async function collectIsolatedSubrootIds(
    rootId: string,
    candidates: readonly (BbThreadLike | null)[],
    signal: AbortSignal,
  ): Promise<Set<string>> {
    const unique: BbThreadLike[] = [];
    const seen = new Set<string>();
    for (const candidate of candidates) {
      if (!candidate || candidate.id === rootId || candidate.deletedAt || candidate.originKind === "fork") {
        continue;
      }
      if (seen.has(candidate.id)) continue;
      seen.add(candidate.id);
      unique.push(candidate);
    }
    const isolatedIds = new Set<string>();
    if (unique.length === 0) return isolatedIds;
    await mapWithConcurrency(unique, 8, async (sub) => {
      if (
        isIndependentSwarmThread(sub) ||
        (await hasThreadNativeSwarm(sub.id, signal, {
          archivedAt: sub.archivedAt,
          updatedAt: sub.updatedAt,
        }))
      ) {
        isolatedIds.add(sub.id);
        childToRootCache.delete(sub.id);
      }
    });
    return isolatedIds;
  }

  async function resolveThreadTarget(
    threadId: string,
    signal: AbortSignal,
  ): Promise<CachedThreadTarget | null> {
    const cached = threadIdentityCache.get(threadId);
    if (cached) return cached;

    const gen = disposeGeneration;
    const revision = threadTargetRevisions.get(threadId) ?? 0;
    let detail: unknown;
    try {
      detail = await bb.sdk.threads.get({ threadId, include: "environment", signal });
    } catch {
      return null;
    }

    const detailObj = detail as { thread?: { environmentId?: unknown }; environment?: { hostId?: unknown }; environmentId?: unknown } | null;
    const thread = detailObj?.thread ?? (detailObj as { environmentId?: unknown } | null);
    if (!thread) return null;

    let hostId: string | null =
      typeof detailObj?.environment?.hostId === "string" && detailObj.environment.hostId.length > 0
        ? detailObj.environment.hostId
        : null;

    if (!hostId && typeof thread.environmentId === "string" && thread.environmentId.length > 0) {
      try {
        const envDetail = (await bb.sdk.environments.get({
          environmentId: thread.environmentId,
          signal,
        })) as { environment?: { hostId?: unknown }; hostId?: unknown } | null;
        const envObj = envDetail?.environment ?? envDetail;
        if (typeof envObj?.hostId === "string" && envObj.hostId.length > 0) {
          hostId = envObj.hostId;
        }
      } catch {
        return null;
      }
    }

    if (!hostId) return null;

    let providerThreadId: string | null = null;
    try {
      const identityEvents = await bb.sdk.threads.events.list({
        threadId,
        types: ["thread/identity"],
        order: "desc",
        limit: "1",
        signal,
      });
      const first = identityEvents[0] as { data?: { providerThreadId?: unknown } } | undefined;
      if (typeof first?.data?.providerThreadId === "string" && first.data.providerThreadId.length > 0) {
        providerThreadId = first.data.providerThreadId;
      }
    } catch {
      return null;
    }

    if (!providerThreadId || signal.aborted) return null;
    const target = { providerThreadId, hostId };
    if (gen === disposeGeneration && revision === (threadTargetRevisions.get(threadId) ?? 0)) {
      threadIdentityCache.set(threadId, target);
    }
    return target;
  }

  async function readNativeSwarmBoard(
    threadId: string,
    signal: AbortSignal,
  ): Promise<SwarmBoardSnapshot> {
    const target = await resolveThreadTarget(threadId, signal);
    if (!target) return emptySwarmBoardSnapshot(null);
    try {
      const override = currentSettings.appDataDirOverride.trim();
      const snap = await hostClient.call(
        "readSwarmBoard",
        {
          providerThreadId: target.providerThreadId,
          ...(override ? { appDataDirOverride: override } : {}),
        },
        { hostId: target.hostId, signal },
      );
      if (snap.exists && !signal.aborted) {
        nativeSwarmExistsCache.set(threadId, {
          exists: true,
          archived: false,
          updatedAt: null,
          fetchedAtMs: Date.now(),
        });
      }
      return snap;
    } catch (err) {
      bb.log.debug(
        `readSwarmBoard failed for ${threadId}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return emptySwarmBoardSnapshot(target.providerThreadId);
    }
  }

  async function resolveFamilyRoot(
    threadId: string,
    signal: AbortSignal,
  ): Promise<{ rootId: string; rootThread: BbThreadLike | null }> {
    try {
      const curRaw = await bb.sdk.threads.get({ threadId, signal });
      const { thread: cur } = unwrapBbThreadDetail(curRaw as BbThreadLike);
      if (!cur.parentThreadId || cur.originKind === "fork" || isIndependentSwarmThread(cur)) {
        if (isIndependentSwarmThread(cur)) childToRootCache.delete(threadId);
        return { rootId: threadId, rootThread: cur };
      }
      const ancRes = await bb.sdk.threads.experimental_listAncestors({
        threadIds: [threadId],
        signal,
      });
      const ancIds = ancRes.threads[0]?.ancestorIds ?? [];
      let bestRootId = threadId;
      let bestRootThread: BbThreadLike | null = cur;
      for (let i = 0; i < ancIds.length; i += 1) {
        if (signal.aborted) break;
        const candidateId = ancIds[i]!;
        try {
          const ancRaw = await bb.sdk.threads.get({ threadId: candidateId, signal });
          const { thread: anc } = unwrapBbThreadDetail(ancRaw as BbThreadLike);
          if (anc.deletedAt) continue;
          const ancHasSwarm =
            isIndependentSwarmThread(anc) ||
            (await hasThreadNativeSwarm(candidateId, signal, {
              archivedAt: anc.archivedAt,
              updatedAt: anc.updatedAt,
            }));
          bestRootId = candidateId;
          bestRootThread = anc;
          // Stop climbing at root, fork, or any ancestor running its own independent /swarm.
          if (!anc.parentThreadId || anc.originKind === "fork" || ancHasSwarm) {
            break;
          }
        } catch {
          if (signal.aborted) break;
          /* try next ancestor */
        }
      }
      if (bestRootId !== threadId) {
        if (!signal.aborted) childToRootCache.set(threadId, bestRootId);
        return { rootId: bestRootId, rootThread: bestRootThread };
      }
      return { rootId: cur.parentThreadId, rootThread: null };
    } catch {
      return { rootId: threadId, rootThread: null };
    }
  }

  async function readSubthreadEvents(
    thread: BbThreadLike,
    signal: AbortSignal,
  ): Promise<BbThreadEventLike[]> {
    // Archived subthreads are hidden by default and immutable; skip event polling to keep large hives snappy.
    if (typeof thread.archivedAt === "number" && Number.isFinite(thread.archivedAt)) {
      return [];
    }

    const now = Date.now();
    const updatedAt = typeof thread.updatedAt === "number" ? thread.updatedAt : null;
    const st = (thread.status ?? "idle").toLowerCase();
    const disp = (thread.runtime?.displayStatus ?? st).toLowerCase();
    const isActiveSub = st === "active" || st === "starting" || disp === "active" || disp === "starting";
    const ttlMs = isActiveSub ? 1_100 : SUBTHREAD_EVENTS_CACHE_TTL_MS;
    const cached = subthreadEventsCache.get(thread.id);
    if (
      cached &&
      updatedAt !== null &&
      cached.updatedAt === updatedAt &&
      now - cached.fetchedAtMs < ttlMs
    ) {
      return cached.events;
    }

    let recent: BbThreadEventLike[];
    try {
      recent = (await bb.sdk.threads.events.list({
        threadId: thread.id,
        order: "desc",
        limit: "100",
        signal,
      })) as unknown as BbThreadEventLike[];
    } catch (err) {
      if (!signal.aborted) {
        bb.log.warn(
          `readSubthreadEvents failed for ${thread.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      return cached?.events ?? [];
    }
    if (signal.aborted) return cached?.events ?? recent;

    const combined = [...recent];
    const seenSeq = new Set<number>();
    for (const ev of recent) {
      if (typeof ev.seq === "number") seenSeq.add(ev.seq);
    }
    const appendUnique = (items: readonly BbThreadEventLike[]) => {
      for (const e of items) {
        if (typeof e.seq === "number") {
          if (seenSeq.has(e.seq)) continue;
          seenSeq.add(e.seq);
        }
        combined.push(e);
      }
    };

    if (!signal.aborted && !recent.some((ev) => ev.type === "client/turn/requested")) {
      try {
        const requests = (await bb.sdk.threads.events.list({
          threadId: thread.id,
          types: ["client/turn/requested"],
          order: "desc",
          limit: "6",
          signal,
        })) as unknown as BbThreadEventLike[];
        appendUnique(requests);
      } catch {
        /* keep primary events */
      }
    }

    if (!signal.aborted && recent.length >= 100) {
      try {
        const [startedItems, completedItems] = await Promise.all([
          bb.sdk.threads.events
            .list({
              threadId: thread.id,
              types: ["item/started"],
              order: "desc",
              limit: "100",
              signal,
            })
            .catch(() => []),
          bb.sdk.threads.events
            .list({
              threadId: thread.id,
              types: ["item/completed", "turn/completed"],
              order: "desc",
              limit: "100",
              signal,
            })
            .catch(() => []),
        ]);
        appendUnique(startedItems as unknown as BbThreadEventLike[]);
        appendUnique(completedItems as unknown as BbThreadEventLike[]);
      } catch {
        /* keep primary events */
      }
    }

    if (!signal.aborted && !recent.some((ev) => ev.type === "thread/tokenUsage/updated")) {
      try {
        const tokenUsage = (await bb.sdk.threads.events.list({
          threadId: thread.id,
          types: ["thread/tokenUsage/updated"],
          order: "desc",
          limit: "1",
          signal,
        })) as unknown as BbThreadEventLike[];
        appendUnique(tokenUsage);
      } catch {
        /* optional tokenUsage fallback */
      }
    }

    if (
      !signal.aborted &&
      !combined.some(
        (ev) => ev.type === "thread/tokenUsage/updated" || ev.type === "thread/contextWindowUsage/updated",
      )
    ) {
      try {
        const ctx = await bb.sdk.threads.context({ threadId: thread.id, signal });
        const usedTokens = ctx?.usage?.usedTokens;
        if (typeof usedTokens === "number" && Number.isFinite(usedTokens) && usedTokens > 0) {
          combined.push({
            seq: -1,
            type: "thread/contextWindowUsage/updated",
            data: { contextWindowUsage: { usedTokens: Math.round(usedTokens) } },
          });
        }
      } catch {
        /* optional context fallback */
      }
    }

    if (!signal.aborted) {
      subthreadEventsCache.set(thread.id, { updatedAt, fetchedAtMs: now, events: combined });
    }
    return combined;
  }

  async function readBbThreadHive(
    rootId: string,
    rootThreadOpt: BbThreadLike | null,
    signal: AbortSignal,
  ): Promise<SwarmBoardSnapshot> {
    let liveDescIds: string[] = [];
    let allDescIds: string[] = [];
    try {
      const [liveRes, allRes] = await Promise.all([
        bb.sdk.threads.experimental_listDescendants({
          threadIds: [rootId],
          includeArchived: false,
          signal,
        }),
        bb.sdk.threads.experimental_listDescendants({
          threadIds: [rootId],
          includeArchived: true,
          signal,
        }),
      ]);
      liveDescIds = liveRes.threads[0]?.descendantIds ?? [];
      allDescIds = allRes.threads[0]?.descendantIds ?? [];
    } catch {
      return { ...emptySwarmBoardSnapshot(null), rootThreadId: rootId };
    }
    if (allDescIds.length === 0) {
      return { ...emptySwarmBoardSnapshot(null), rootThreadId: rootId };
    }

    // Prioritize non-archived live subthreads first so archived history never crowds out active bees.
    const liveSet = new Set(liveDescIds);
    const orderedIds = [...liveDescIds, ...allDescIds.filter((id) => !liveSet.has(id))];
    const cappedIds = orderedIds.slice(0, MAX_SUBTHREAD_DESCENDANTS);
    let rootThread = rootThreadOpt;
    if (!rootThread) {
      try {
        const rawRoot = await bb.sdk.threads.get({ threadId: rootId, signal });
        rootThread = unwrapBbThreadDetail(rawRoot as BbThreadLike).thread;
      } catch {
        rootThread = null;
      }
    }

    const rawDetails = await mapWithConcurrency(cappedIds, 8, async (cid) => {
      if (!liveSet.has(cid)) {
        const cachedArch = archivedThreadCache.get(cid);
        if (cachedArch) return cachedArch;
      }
      try {
        const raw = await bb.sdk.threads.get({ threadId: cid, signal });
        const thread = unwrapBbThreadDetail(raw as BbThreadLike).thread;
        if (!signal.aborted && typeof thread.archivedAt === "number" && Number.isFinite(thread.archivedAt)) {
          archivedThreadCache.set(cid, thread);
        }
        return thread;
      } catch {
        return null;
      }
    });

    const isolatedIds = await collectIsolatedSubrootIds(rootId, rawDetails, signal);
    const subthreads = filterFamilySubthreads(rootId, rawDetails, isolatedIds).sort(
      (a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || a.id.localeCompare(b.id),
    );
    if (subthreads.length === 0) {
      return { ...emptySwarmBoardSnapshot(null), rootThreadId: rootId };
    }

    const [rootExec, rootEvents] = await Promise.all([
      bb.sdk.threads.defaultExecutionOptions({ threadId: rootId, signal }).catch(() => null),
      rootThread ? readSubthreadEvents(rootThread, signal) : Promise.resolve([]),
    ]);
    const rootCoord = mapBbThreadToMember(
      { thread: rootThread ?? { id: rootId }, executionOptions: rootExec },
      rootEvents,
      "coordinator",
      true,
    );

    const usedNames = new Set<string>(["coordinator"]);
    const senderNameById = new Map<string, string>([[rootId, "coordinator"]]);
    const namedSubs = subthreads.map((sub) => {
      const name = normalizeSubthreadName(
        sub.title ?? null,
        sub.titleFallback ?? null,
        sub.id,
        usedNames,
      );
      senderNameById.set(sub.id, name);
      childToRootCache.set(sub.id, rootId);
      return { sub, name };
    });

    const subResults = await mapWithConcurrency(namedSubs, 6, async ({ sub, name }) => {
      const events = await readSubthreadEvents(sub, signal);
      const entry: BbSubthreadEntry = { memberName: name, threadId: sub.id, events };
      const member = mapBbThreadToMember(sub, events, name, false);
      return { entry, member };
    });
    const entries = subResults.map((r) => r.entry);
    const subMembers = subResults.map((r) => r.member);

    const messages = extractBbThreadBoardMessages("coordinator", entries, senderNameById, 0);
    const title =
      (typeof rootThread?.title === "string" && rootThread.title.trim()) ||
      (typeof rootThread?.titleFallback === "string" && rootThread.titleFallback.trim()) ||
      null;

    return {
      exists: true,
      providerThreadId: null,
      title,
      swarmId: `bb:${rootId}`,
      createdAt: formatBbTimestamp(rootThread?.createdAt),
      headline: null,
      plan: null,
      workstreams: [],
      members: [rootCoord, ...subMembers],
      messages,
      screenshots: [],
      totalMessages: messages.length,
      truncated: allDescIds.length > MAX_SUBTHREAD_DESCENDANTS,
      generatedAtMs: Date.now(),
      rootThreadId: rootId,
      hasNativeSwarm: false,
      hasSubthreads: true,
    };
  }

  bb.rpc.register(swarmRpcContract, {
    async getSwarmBoard({ threadId }, context): Promise<SwarmBoardSnapshot> {
      const signal = context.experimental_signal;
      const nativeOwn = await readNativeSwarmBoard(threadId, signal);
      let rootId = threadId;
      let rootThread: BbThreadLike | null = null;
      if (nativeOwn.exists) {
        childToRootCache.delete(threadId);
      } else {
        const resolved = await resolveFamilyRoot(threadId, signal);
        rootId = resolved.rootId;
        rootThread = resolved.rootThread;
      }
      const nativeSnap =
        nativeOwn.exists || rootId === threadId
          ? nativeOwn
          : await readNativeSwarmBoard(rootId, signal);
      const bbSnap = await readBbThreadHive(rootId, rootThread, signal);
      return mergeSwarmAndBbSubthreads(nativeSnap, bbSnap);
    },

    async getSwarmScreenshot({ threadId, filePath }, context): Promise<SwarmScreenshotData> {
      const signal = context.experimental_signal;
      let target = await resolveThreadTarget(threadId, signal);
      if (!target) {
        const { rootId } = await resolveFamilyRoot(threadId, signal);
        if (rootId !== threadId) target = await resolveThreadTarget(rootId, signal);
      }
      if (!target) {
        return { found: false, dataUrl: null, error: "Thread host not found" };
      }
      try {
        const override = currentSettings.appDataDirOverride.trim();
        return await hostClient.call(
          "readSwarmScreenshot",
          {
            filePath,
            ...(override ? { appDataDirOverride: override } : {}),
          },
          { hostId: target.hostId, signal },
        );
      } catch (err) {
        return {
          found: false,
          dataUrl: null,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },

    async getSwarmSummaries({ threadIds }, context): Promise<{ summaries: SwarmThreadSummary[] }> {
      const signal = context.experimental_signal;
      const uniqueIds = [...new Set(threadIds)].slice(0, 100);
      if (uniqueIds.length === 0) return { summaries: [] };
      const override = currentSettings.appDataDirOverride.trim();

      const descMap = new Map<string, { orderedIds: string[]; liveSet: Set<string> }>();
      let descFailed = false;
      try {
        const [liveDescRes, allDescRes] = await Promise.all([
          bb.sdk.threads.experimental_listDescendants({
            threadIds: uniqueIds,
            includeArchived: false,
            signal,
          }),
          bb.sdk.threads.experimental_listDescendants({
            threadIds: uniqueIds,
            includeArchived: true,
            signal,
          }),
        ]);
        const liveByRoot = new Map<string, string[]>();
        for (const row of liveDescRes.threads) {
          liveByRoot.set(row.threadId, row.descendantIds);
        }
        for (const row of allDescRes.threads) {
          if (row.descendantIds.length === 0) continue;
          const liveIds = liveByRoot.get(row.threadId) ?? [];
          const liveSet = new Set(liveIds);
          const orderedIds = [...liveIds, ...row.descendantIds.filter((id) => !liveSet.has(id))];
          descMap.set(row.threadId, { orderedIds, liveSet });
        }
      } catch {
        descFailed = true;
        /* fallback to native swarm summaries only */
      }

      const resolveSubSummary = async (
        rootId: string,
        orderedIds: readonly string[],
        liveSet: ReadonlySet<string>,
      ): Promise<{ summary: CachedSubthreadSummary | null; failed: boolean }> => {
        const capped = orderedIds.slice(0, MAX_SUBTHREAD_DESCENDANTS);
        const key = `${capped.join(",")}|live:${[...liveSet].sort().join(",")}`;
        const now = Date.now();
        const cached = subthreadSummaryCache.get(rootId);
        if (cached && cached.descendantsKey === key && now - cached.fetchedAtMs < SUBTHREAD_SUMMARY_CACHE_TTL_MS) {
          return { summary: cached, failed: false };
        }
        try {
          let childFetchFailed = false;
          const [rawRoot, rawChildren] = await Promise.all([
            bb.sdk.threads.get({ threadId: rootId, signal }).catch(() => null),
            mapWithConcurrency(capped, 8, async (cid) => {
              if (!liveSet.has(cid)) {
                const cachedArch = archivedThreadCache.get(cid);
                if (cachedArch) return cachedArch;
              }
              try {
                const raw = await bb.sdk.threads.get({ threadId: cid, signal });
                const thread = unwrapBbThreadDetail(raw as BbThreadLike).thread;
                if (!signal.aborted && typeof thread.archivedAt === "number" && Number.isFinite(thread.archivedAt)) {
                  archivedThreadCache.set(cid, thread);
                }
                return thread;
              } catch {
                childFetchFailed = true;
                return null;
              }
            }),
          ]);
          if (signal.aborted) {
            return { summary: cached ?? null, failed: true };
          }
          const isolatedIds = await collectIsolatedSubrootIds(rootId, rawChildren, signal);
          const validSubs = filterFamilySubthreads(rootId, rawChildren, isolatedIds);
          if (validSubs.length === 0) {
            return childFetchFailed
              ? { summary: cached ?? null, failed: true }
              : { summary: null, failed: false };
          }

          let subWorkingCount = 0;
          let subWaitingCount = 0;
          for (const sub of validSubs) {
            childToRootCache.set(sub.id, rootId);
            if (typeof sub.archivedAt === "number" && Number.isFinite(sub.archivedAt)) continue;
            const st = (sub.status ?? "idle").toLowerCase();
            const disp = (sub.runtime?.displayStatus ?? st).toLowerCase();
            if (st === "active" || st === "starting" || disp === "active" || disp === "starting") {
              subWorkingCount += 1;
            } else {
              subWaitingCount += 1;
            }
          }
          const root = rawRoot ? unwrapBbThreadDetail(rawRoot as BbThreadLike).thread : null;
          const rootArchived = typeof root?.archivedAt === "number" && Number.isFinite(root.archivedAt);
          const rootSt = (root?.status ?? "idle").toLowerCase();
          const rootDisp = (root?.runtime?.displayStatus ?? rootSt).toLowerCase();
          const rootWorking =
            !rootArchived &&
            (rootSt === "active" || rootSt === "starting" || rootDisp === "active" || rootDisp === "starting");
          const rootWaiting = !rootArchived && !rootWorking;
          const title =
            (typeof root?.title === "string" && root.title.trim()) ||
            (typeof root?.titleFallback === "string" && root.titleFallback.trim()) ||
            null;
          const summary: CachedSubthreadSummary = {
            descendantsKey: key,
            fetchedAtMs: now,
            active: subWorkingCount > 0 || rootWorking,
            workingCount: subWorkingCount + (rootWorking ? 1 : 0),
            waitingCount: subWaitingCount + (rootWaiting ? 1 : 0),
            subthreadCount: validSubs.length,
            title,
            createdAt: formatBbTimestamp(root?.createdAt),
          };
          if (!signal.aborted && !childFetchFailed) {
            subthreadSummaryCache.set(rootId, summary);
          }
          return { summary, failed: false };
        } catch {
          return { summary: cached ?? null, failed: true };
        }
      };

      const rawSummaries = await mapWithConcurrency(
        uniqueIds,
        8,
        async (threadId): Promise<SwarmThreadSummary | null> => {
          let native: SwarmThreadSummary = {
            threadId,
            exists: false,
            active: false,
            workingCount: 0,
            waitingCount: 0,
            totalMembers: 0,
            title: null,
            createdAt: null,
          };
          let nativeFailed = false;
          const target = await resolveThreadTarget(threadId, signal);
          if (target) {
            try {
              const res = await hostClient.call(
                "readSwarmSummary",
                {
                  providerThreadId: target.providerThreadId,
                  ...(override ? { appDataDirOverride: override } : {}),
                },
                { hostId: target.hostId, signal },
              );
              native = {
                threadId,
                ...res,
                ...(res.exists ? { rootThreadId: threadId } : {}),
              };
              if (!signal.aborted) {
                nativeSwarmExistsCache.set(threadId, {
                  exists: Boolean(res?.exists),
                  archived: false,
                  updatedAt: null,
                  fetchedAtMs: Date.now(),
                });
              }
            } catch {
              nativeFailed = true;
              /* keep empty native */
            }
          }

          const descEntry = descMap.get(threadId);
          if (!descEntry || descEntry.orderedIds.length === 0) {
            if (!native.exists && (nativeFailed || descFailed || signal.aborted)) return null;
            return native;
          }
          const { summary: sub, failed: subFailed } = await resolveSubSummary(
            threadId,
            descEntry.orderedIds,
            descEntry.liveSet,
          );
          if (!sub) {
            if (!native.exists && (nativeFailed || subFailed || signal.aborted)) return null;
            return native;
          }

          if (!native.exists) {
            return {
              threadId,
              exists: true,
              active: sub.active,
              workingCount: sub.workingCount,
              waitingCount: sub.waitingCount,
              totalMembers: sub.subthreadCount + 1,
              title: sub.title,
              createdAt: sub.createdAt,
              hasSubthreads: true,
              subthreadCount: sub.subthreadCount,
              rootThreadId: threadId,
            };
          }

          const nativeActiveInHybrid =
            native.workingCount > 0 || (native.totalMembers > 1 && native.active);
          return {
            ...native,
            active: nativeActiveInHybrid || sub.active,
            workingCount: native.workingCount + sub.workingCount,
            waitingCount: native.waitingCount + sub.waitingCount,
            totalMembers: native.totalMembers + sub.subthreadCount + (sub.subthreadCount > 0 ? 1 : 0),
            hasSubthreads: true,
            subthreadCount: sub.subthreadCount,
            rootThreadId: threadId,
          };
        },
      );
      return {
        summaries: rawSummaries.filter((s): s is SwarmThreadSummary => s !== null),
      };
    },
  });

  bb.experimental_hooks.on("message.dispatch", (ctx) => {
    if (!currentSettings.interceptSlashCommand) return { action: "proceed" };
    if (ctx.initiator !== "user") return { action: "proceed" };
    if (ctx.queuedMessages.length > 1) return { action: "proceed" };
    if (ctx.input.blocks.some((b) => b.type !== "text")) return { action: "proceed" };
    if (!SLASH_BOARD_RE.test(ctx.input.text.trim())) return { action: "proceed" };

    bb.realtime.publish("swarm-open-request", { threadId: ctx.thread.id });
    return {
      action: "reject",
      message: "Swarm Board: открыта визуальная панель (команда не отправлена агенту).",
    };
  });

  bb.events.on("experimental_thread.events", ({ thread }) => {
    handleThreadLifecycleEvent(thread, { dropIdentity: true });
  });

  for (const eventName of [
    "thread.created",
    "thread.active",
    "thread.idle",
    "thread.failed",
    "thread.archived",
    "thread.unarchived",
    "interaction.pending",
  ] as const) {
    bb.events.on(eventName, ({ thread }) => {
      handleThreadLifecycleEvent(thread);
    });
  }

  bb.events.on("experimental_thread.parentChanged", ({ thread, previousParentThreadId }) => {
    childToRootCache.delete(thread.id);
    handleThreadLifecycleEvent(thread, { extraParentId: previousParentThreadId });
  });

  bb.events.on("thread.deleted", ({ thread }) => {
    handleThreadLifecycleEvent(thread, { dropIdentity: true });
    childToRootCache.delete(thread.id);
  });

  bb.onDispose(() => {
    disposeGeneration += 1;
    threadTargetRevisions.clear();
    threadIdentityCache.clear();
    subthreadEventsCache.clear();
    subthreadSummaryCache.clear();
    archivedThreadCache.clear();
    nativeSwarmExistsCache.clear();
    childToRootCache.clear();
  });
}
