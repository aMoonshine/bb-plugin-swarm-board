import {
  emptySwarmBoardSnapshot,
  swarmMentionPattern,
  type SwarmBoardSnapshot,
  type SwarmMember,
  type SwarmMessage,
} from "./swarm-contract.ts";

export interface BbThreadLike {
  id: string;
  projectId?: string | null;
  parentThreadId?: string | null;
  originKind?: "fork" | null | string;
  providerId?: string | null;
  status?: string | null;
  title?: string | null;
  titleFallback?: string | null;
  archivedAt?: number | null;
  deletedAt?: number | null;
  createdAt?: number | null;
  updatedAt?: number | null;
  hasPendingInteraction?: boolean | null;
  runtime?: {
    displayStatus?: string | null;
    failure?: string | null;
  } | null;
}

export interface BbExecutionOptionsLike {
  model?: string | null;
  reasoningLevel?: string | null;
}

export type BbThreadDetailInput =
  | BbThreadLike
  | {
      thread: BbThreadLike;
      executionOptions?: BbExecutionOptionsLike | null;
    };

export interface BbThreadEventLike {
  seq?: number;
  type: string;
  createdAt?: number;
  data?: Record<string, unknown> | null;
}

export interface BbSubthreadEntry {
  memberName: string;
  threadId: string;
  events: readonly BbThreadEventLike[];
}

const TRAILING_MODEL_PAREN_RE = /\s*\(([a-z0-9][a-z0-9._:/-]{2,})\)\s*$/i;
const MAX_BOARD_SNIPPET_CHARS = 1800;

function nonEmpty(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function unwrapBbThreadDetail(input: BbThreadDetailInput): {
  thread: BbThreadLike;
  executionOptions: BbExecutionOptionsLike | null;
} {
  if ("thread" in input && input.thread && typeof input.thread === "object") {
    return {
      thread: input.thread,
      executionOptions: input.executionOptions ?? null,
    };
  }
  return { thread: input as BbThreadLike, executionOptions: null };
}

export function formatBbTimestamp(ms: number | null | undefined): string | null {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return null;
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function normalizeSubthreadName(
  title: string | null,
  fallback: string | null,
  threadId: string,
  usedNames: Set<string>,
): string {
  const raw = nonEmpty(title) ?? nonEmpty(fallback) ?? `thread-${threadId.slice(-6)}`;
  const stripped = raw.replace(TRAILING_MODEL_PAREN_RE, "").trim();
  let slug = (stripped || raw)
    .toLowerCase()
    .replace(/[@/\\:.,!?()[\]{}"'`]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");

  // Keep mention-friendly token length bounded while avoiding generic/coordinator collision.
  if (slug.length > 36) {
    slug = slug.slice(0, 36).replace(/-+$/g, "");
  }
  if (!slug || slug === "coordinator" || slug === "all" || slug === "everyone" || slug === "here") {
    slug = `thread-${threadId.slice(-6)}`;
  }

  let unique = slug;
  let suffix = 2;
  while (usedNames.has(unique)) {
    unique = `${slug}-${suffix}`;
    suffix += 1;
  }
  usedNames.add(unique);
  return unique;
}

function pathBasename(rawPath: string): string {
  const clean = rawPath.trim().replace(/[\\/]+$/, "");
  const slashIdx = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
  return (slashIdx >= 0 ? clean.slice(slashIdx + 1) : clean) || rawPath.trim();
}

function extractItemActivity(item: Record<string, unknown>): {
  text: string;
  kind: "tool" | "thinking";
} {
  const type = nonEmpty(item.type) ?? "";
  if (type === "reasoning") {
    return { text: "Thinking…", kind: "thinking" };
  }
  const pathVal = nonEmpty(item.path) ?? nonEmpty(item.filePath);
  if (type === "fileRead") {
    return { text: pathVal ? `Read ${pathBasename(pathVal)}` : "Read file", kind: "tool" };
  }
  if (type === "fileChange" || type === "fileEdit" || type === "fileWrite") {
    return { text: pathVal ? `Edit ${pathBasename(pathVal)}` : "Edit file", kind: "tool" };
  }
  if (type === "imageView") {
    return { text: pathVal ? `View ${pathBasename(pathVal)}` : "View image", kind: "tool" };
  }
  if (type === "commandExecution") {
    const cmd = nonEmpty(item.command);
    if (cmd) {
      const compact = cmd.replace(/\s+/g, " ").trim();
      return {
        text: compact.length > 38 ? `Run ${compact.slice(0, 35)}…` : `Run ${compact}`,
        kind: "tool",
      };
    }
    return { text: "Run command", kind: "tool" };
  }
  if (type === "mcpToolCall") {
    const tool = nonEmpty(item.toolName) ?? nonEmpty(item.tool) ?? nonEmpty(item.name);
    return { text: tool ? `MCP ${tool}` : "MCP tool", kind: "tool" };
  }
  if (type === "agentMessage") {
    return { text: "Writing reply…", kind: "thinking" };
  }
  return { text: type || "Working…", kind: "tool" };
}

function clipText(raw: string, maxLen = MAX_BOARD_SNIPPET_CHARS): string {
  const trimmed = raw.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen - 3).trimEnd()}...`;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function ensureMentionPrefix(text: string, targetName: string): string {
  return swarmMentionPattern(targetName).test(text) ? text : `@${targetName} ${text}`;
}

function readTurnRequestText(data: Record<string, unknown> | null | undefined): string | null {
  if (!data) return null;
  const input = data.input;
  if (!Array.isArray(input)) return null;
  const parts: string[] = [];
  for (const part of input) {
    if (!part || typeof part !== "object") continue;
    const obj = part as Record<string, unknown>;
    if (obj.type === "text" && typeof obj.text === "string" && obj.text.trim().length > 0) {
      parts.push(obj.text.trim());
    }
  }
  return parts.length > 0 ? clipText(parts.join("\n\n")) : null;
}

export function mapBbThreadToMember(
  input: BbThreadDetailInput,
  events: readonly BbThreadEventLike[],
  name: string,
  isRoot = false,
): SwarmMember {
  const { thread, executionOptions } = unwrapBbThreadDetail(input);
  const sorted = [...events].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));

  let eventModel: string | null = null;
  let toolCalls = 0;
  let steps = 0;
  let inputTokens = 0;
  let contextUsedTokens = 0;
  let outputTokens = 0;
  let lastActiveAtMs: number | null =
    typeof thread.updatedAt === "number" && Number.isFinite(thread.updatedAt) ? thread.updatedAt : null;

  const openItems = new Map<string, Record<string, unknown>>();
  let lastStartedItem: Record<string, unknown> | null = null;

  for (const ev of sorted) {
    if (typeof ev.createdAt === "number" && Number.isFinite(ev.createdAt)) {
      lastActiveAtMs = lastActiveAtMs === null ? ev.createdAt : Math.max(lastActiveAtMs, ev.createdAt);
    }
    if (ev.type === "turn/completed") {
      openItems.clear();
      lastStartedItem = null;
      continue;
    }
    const data = ev.data ?? null;
    if (!data) continue;

    if (ev.type === "client/turn/requested") {
      openItems.clear();
      lastStartedItem = null;
      steps += 1;
      const exec = data.execution as Record<string, unknown> | undefined;
      const m = nonEmpty(exec?.model);
      if (m) eventModel = m;
      continue;
    }

    if (ev.type === "item/started" && data.item && typeof data.item === "object") {
      const item = data.item as Record<string, unknown>;
      const id = nonEmpty(item.id);
      if (id) openItems.set(id, item);
      lastStartedItem = item;
      const t = nonEmpty(item.type);
      if (t !== "reasoning" && t !== "agentMessage") {
        toolCalls += 1;
      }
      steps += 1;
      continue;
    }

    if (ev.type === "item/completed" && data.item && typeof data.item === "object") {
      const item = data.item as Record<string, unknown>;
      const id = nonEmpty(item.id);
      if (id) openItems.delete(id);
      const t = nonEmpty(item.type);
      if (!id && t !== "reasoning" && t !== "agentMessage") {
        toolCalls += 1;
      }
      continue;
    }

    if (ev.type === "thread/tokenUsage/updated") {
      const tu = (data.tokenUsage as Record<string, unknown> | undefined)?.total as
        | Record<string, unknown>
        | undefined;
      if (tu) {
        if (typeof tu.inputTokens === "number" && Number.isFinite(tu.inputTokens)) {
          inputTokens = Math.max(inputTokens, Math.round(tu.inputTokens));
        }
        if (typeof tu.outputTokens === "number" && Number.isFinite(tu.outputTokens)) {
          outputTokens = Math.max(outputTokens, Math.round(tu.outputTokens));
        }
      }
      continue;
    }

    if (ev.type === "thread/contextWindowUsage/updated") {
      const cwu = data.contextWindowUsage as Record<string, unknown> | undefined;
      if (typeof cwu?.usedTokens === "number" && Number.isFinite(cwu.usedTokens)) {
        contextUsedTokens = Math.max(contextUsedTokens, Math.round(cwu.usedTokens));
      }
    }
  }

  const effectiveInputTokens = inputTokens > 0 ? inputTokens : contextUsedTokens;

  const archived = typeof thread.archivedAt === "number" && Number.isFinite(thread.archivedAt);
  const status = (thread.status ?? "idle").toLowerCase();
  const disp = (thread.runtime?.displayStatus ?? status).toLowerCase();
  const isWorking = !archived && (status === "active" || status === "starting" || disp === "active" || disp === "starting");
  const failureMsg = nonEmpty(thread.runtime?.failure);
  const hasError = !archived && (Boolean(failureMsg) || status === "error" || disp === "error");

  let activity: string | null = null;
  let activityKind: "tool" | "thinking" | null = null;
  if (isWorking) {
    const activeItem =
      openItems.size > 0 ? [...openItems.values()][openItems.size - 1]! : lastStartedItem;
    if (activeItem) {
      const info = extractItemActivity(activeItem);
      activity = info.text;
      activityKind = info.kind;
    } else {
      activity = "Thinking…";
      activityKind = "thinking";
    }
  } else if (!archived && steps === 0 && (nonEmpty(thread.title) || nonEmpty(thread.titleFallback))) {
    activity = nonEmpty(thread.title) ?? nonEmpty(thread.titleFallback);
  }

  return {
    name,
    role: isRoot ? "coordinator" : "worker",
    phase: archived ? "KILLED" : isWorking ? "RUNNING" : "WAITING",
    wakeMode: archived
      ? "idle"
      : isWorking
        ? "working"
        : thread.hasPendingInteraction
          ? "mentions"
          : "idle",
    model: nonEmpty(executionOptions?.model) ?? eventModel,
    workspaceMode: null,
    killed: archived,
    lastReadSeq: null,
    conversationId: null,
    activity,
    activityKind,
    steps: steps > 0 ? steps : null,
    turnEnded: !isWorking,
    lastError: hasError ? (failureMsg ?? "Thread error") : null,
    toolCalls: toolCalls > 0 ? toolCalls : null,
    inputTokens: effectiveInputTokens > 0 ? effectiveInputTokens : null,
    outputTokens: outputTokens > 0 ? outputTokens : null,
    lastActiveAtMs,
    kind: "bb-thread",
    bbThreadId: thread.id,
    providerId: nonEmpty(thread.providerId),
    displayTitle: nonEmpty(thread.title) ?? nonEmpty(thread.titleFallback),
  };
}

export function extractBbThreadBoardMessages(
  rootName: string,
  entries: readonly BbSubthreadEntry[],
  senderNameByThreadId: ReadonlyMap<string, string>,
  baseSeq = 0,
): SwarmMessage[] {
  const raw: Array<Omit<SwarmMessage, "seq"> & { sortMs: number; orderIdx: number }> = [];
  let nextOrderIdx = 0;

  for (const entry of entries) {
    const sorted = [...entry.events].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    let pendingReply: { text: string; ms: number } | null = null;

    const flushReply = () => {
      if (!pendingReply) return;
      raw.push({
        agent: entry.memberName,
        text: ensureMentionPrefix(pendingReply.text, rootName),
        time: formatBbTimestamp(pendingReply.ms),
        timeMs: pendingReply.ms || null,
        kind: null,
        channel: "subthread",
        sortMs: pendingReply.ms,
        orderIdx: nextOrderIdx++,
      });
      pendingReply = null;
    };

    for (const ev of sorted) {
      const ms = typeof ev.createdAt === "number" && Number.isFinite(ev.createdAt) ? ev.createdAt : 0;
      if (ev.type === "turn/completed") {
        flushReply();
        continue;
      }
      const data = ev.data ?? null;
      if (!data) continue;

      if (ev.type === "client/turn/requested") {
        // Skip internal BB system delivery turns (background task wakeup, child notifications, directory updates)
        // so they never masquerade as coordinator task briefs or split the active subthread ticket.
        if (nonEmpty(data.systemMessageKind) !== null) {
          continue;
        }
        flushReply();
        const reqText = readTurnRequestText(data);
        if (!reqText) continue;
        const senderId = nonEmpty(data.senderThreadId);
        const sender = (senderId ? senderNameByThreadId.get(senderId) : null) ?? rootName;
        raw.push({
          agent: sender,
          text: ensureMentionPrefix(reqText, entry.memberName),
          time: formatBbTimestamp(ms),
          timeMs: ms || null,
          kind: "brief",
          channel: "subthread",
          sortMs: ms,
          orderIdx: nextOrderIdx++,
        });
        continue;
      }

      if (ev.type === "item/completed" && data.item && typeof data.item === "object") {
        const item = data.item as Record<string, unknown>;
        if (item.type === "agentMessage") {
          const msgText = nonEmpty(item.text);
          if (msgText) {
            pendingReply = { text: clipText(msgText), ms };
          }
        }
        continue;
      }
    }
    flushReply();
  }

  raw.sort((a, b) => a.sortMs - b.sortMs || a.orderIdx - b.orderIdx);
  return raw.map((item, idx) => ({
    seq: baseSeq + idx + 1,
    agent: item.agent,
    text: item.text,
    time: item.time,
    timeMs: item.timeMs,
    kind: item.kind,
    channel: item.channel,
  }));
}

export function mergeSwarmAndBbSubthreads(
  nativeSnap: SwarmBoardSnapshot,
  bbSnap: SwarmBoardSnapshot,
): SwarmBoardSnapshot {
  if (!nativeSnap.exists && !bbSnap.exists) {
    return emptySwarmBoardSnapshot(nativeSnap.providerThreadId ?? bbSnap.providerThreadId);
  }
  if (!nativeSnap.exists && bbSnap.exists) {
    return {
      ...bbSnap,
      hasNativeSwarm: false,
      hasSubthreads: true,
    };
  }
  if (nativeSnap.exists && !bbSnap.exists) {
    return {
      ...nativeSnap,
      rootThreadId: bbSnap.rootThreadId ?? nativeSnap.rootThreadId ?? null,
      hasNativeSwarm: true,
      hasSubthreads: false,
    };
  }

  // Hybrid mode: both native /swarm AND BB subthreads exist on the same root thread.
  // Keep native /swarm Queen Bee intact and add a separate BB Hub orchestrator for subthreads.
  const bbRootCoord = bbSnap.members.find(
    (m) => m.role === "coordinator" || m.name === "coordinator",
  );
  const usedNames = new Set(nativeSnap.members.map((m) => m.name.toLowerCase()));
  const subRenames = new Map<string, string>();
  const bbSubMembers: SwarmMember[] = [];
  for (const sub of bbSnap.members) {
    if (sub.role === "coordinator" || sub.name === "coordinator") continue;
    let uniqueName = sub.name;
    let suffix = 2;
    while (usedNames.has(uniqueName.toLowerCase())) {
      uniqueName = `${sub.name}-${suffix}`;
      suffix += 1;
    }
    usedNames.add(uniqueName.toLowerCase());
    if (uniqueName !== sub.name) subRenames.set(sub.name, uniqueName);
    bbSubMembers.push(uniqueName === sub.name ? sub : { ...sub, name: uniqueName });
  }

  let hubName: string | null = null;
  let bbHubMember: SwarmMember | null = null;
  if (bbSubMembers.length > 0) {
    let candidate = "thread-hub";
    let suffix = 2;
    while (usedNames.has(candidate.toLowerCase())) {
      candidate = `thread-hub-${suffix}`;
      suffix += 1;
    }
    usedNames.add(candidate.toLowerCase());
    hubName = candidate;

    bbHubMember = bbRootCoord
      ? {
          ...bbRootCoord,
          name: hubName,
          role: "hub",
          kind: "bb-thread",
        }
      : {
          name: hubName,
          role: "hub",
          phase: "WAITING",
          wakeMode: "idle",
          model: null,
          workspaceMode: null,
          killed: false,
          lastReadSeq: null,
          conversationId: null,
          activity: null,
          activityKind: null,
          steps: null,
          turnEnded: true,
          lastError: null,
          toolCalls: null,
          inputTokens: null,
          outputTokens: null,
          lastActiveAtMs: null,
          kind: "bb-thread",
          bbThreadId: bbSnap.rootThreadId ?? null,
          providerId: null,
          displayTitle: "Main Thread",
        };
  }

  const nativeMembers: SwarmMember[] = nativeSnap.members.map((m) => ({
    ...m,
    kind: m.kind ?? "swarm",
  }));

  const mentionMap = new Map<string, string>();
  if (hubName) mentionMap.set("coordinator", hubName);
  for (const [oldName, newName] of subRenames) {
    mentionMap.set(oldName.toLowerCase(), newName);
  }
  const mentionKeys = [...mentionMap.keys()].sort((a, b) => b.length - a.length);
  const mentionRewriteRe =
    mentionKeys.length > 0
      ? new RegExp(
          `(?<![\\p{L}\\p{N}_@-])@(${mentionKeys.map(escapeRegExp).join("|")})(?![\\p{L}\\p{N}_-])`,
          "giu",
        )
      : null;

  const bbMsgs = bbSnap.messages.map((m) => {
    const renamedAuthor = mentionMap.get(m.agent.toLowerCase()) ?? m.agent;
    const text = mentionRewriteRe
      ? m.text.replace(mentionRewriteRe, (full, matched: string) => {
          const replacement = mentionMap.get(matched.toLowerCase());
          return replacement ? `@${replacement}` : full;
        })
      : m.text;
    return { ...m, agent: renamedAuthor, text };
  });

  const mergedMessages = [...nativeSnap.messages, ...bbMsgs]
    .sort(
      (a, b) =>
        (a.timeMs ?? 0) - (b.timeMs ?? 0) ||
        (a.channel ?? "").localeCompare(b.channel ?? "") ||
        a.seq - b.seq,
    )
    .map((m, idx) => ({ ...m, seq: idx + 1 }));

  return {
    ...nativeSnap,
    rootThreadId: bbSnap.rootThreadId ?? nativeSnap.rootThreadId ?? null,
    hasNativeSwarm: true,
    hasSubthreads: bbSubMembers.length > 0,
    members: [...nativeMembers, ...(bbHubMember ? [bbHubMember] : []), ...bbSubMembers],
    messages: mergedMessages,
    totalMessages: Math.max(nativeSnap.totalMessages + bbMsgs.length, mergedMessages.length),
    truncated: Boolean(nativeSnap.truncated || bbSnap.truncated),
    generatedAtMs: Math.max(nativeSnap.generatedAtMs ?? 0, bbSnap.generatedAtMs ?? 0) || Date.now(),
  };
}

/** Filters descendant threads to a root's own family, pruning independent child /swarm roots and their subtrees. */
export function filterFamilySubthreads(
  rootId: string,
  candidates: readonly (BbThreadLike | null)[],
  isolatedRootIds?: ReadonlySet<string>,
): BbThreadLike[] {
  const byId = new Map<string, BbThreadLike>();
  for (const t of candidates) {
    if (t) byId.set(t.id, t);
  }
  return candidates.filter((t): t is BbThreadLike => {
    if (!t || t.deletedAt || t.originKind === "fork") return false;
    if (t.id !== rootId && isolatedRootIds?.has(t.id)) return false;
    let cursorId = t.parentThreadId ?? null;
    const visited = new Set<string>([t.id]);
    while (cursorId && cursorId !== rootId) {
      if (visited.has(cursorId)) return false;
      visited.add(cursorId);
      if (isolatedRootIds?.has(cursorId)) return false;
      const parent = byId.get(cursorId);
      if (!parent) break;
      if (parent.deletedAt || parent.originKind === "fork") return false;
      cursorId = parent.parentThreadId ?? null;
    }
    return true;
  });
}
