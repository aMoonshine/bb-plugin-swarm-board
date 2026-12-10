import type { PluginRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

export const swarmMemberSchema = z
  .object({
    name: z.string(),
    role: z.string(),
    phase: z.string(),
    wakeMode: z.string().nullable(),
    model: z.string().nullable(),
    workspaceMode: z.string().nullable(),
    killed: z.boolean(),
    lastReadSeq: z.number().int().nullable(),
    conversationId: z.string().nullable(),
    activity: z.string().nullable().optional(),
    activityKind: z.enum(["tool", "thinking"]).nullable().optional(),
    steps: z.number().int().nonnegative().nullable().optional(),
    turnEnded: z.boolean().nullable().optional(),
    lastError: z.string().nullable().optional(),
    toolCalls: z.number().int().nonnegative().nullable().optional(),
    inputTokens: z.number().int().nonnegative().nullable().optional(),
    outputTokens: z.number().int().nonnegative().nullable().optional(),
    lastActiveAtMs: z.number().int().nonnegative().nullable().optional(),
    kind: z.enum(["swarm", "bb-thread"]).optional(),
    bbThreadId: z.string().nullable().optional(),
    providerId: z.string().nullable().optional(),
    displayTitle: z.string().nullable().optional(),
  })
  .strict();

export type SwarmMember = z.infer<typeof swarmMemberSchema>;

export const swarmMessageSchema = z
  .object({
    seq: z.number().int(),
    agent: z.string(),
    text: z.string(),
    time: z.string().nullable(),
    timeMs: z.number().int().nonnegative().nullable().optional(),
    kind: z.string().nullable(),
    channel: z.string().nullable(),
  })
  .strict();

export type SwarmMessage = z.infer<typeof swarmMessageSchema>;

export const swarmScreenshotSchema = z
  .object({
    path: z.string(),
    caption: z.string().nullable(),
    agent: z.string(),
    seq: z.number().int(),
    time: z.string().nullable(),
  })
  .strict();

export type SwarmScreenshot = z.infer<typeof swarmScreenshotSchema>;

export const swarmPlanThreadSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    goal: z.string().nullable(),
    tasks: z.array(z.string()),
  })
  .strict();

export const swarmPlanSchema = z
  .object({
    goalTitle: z.string().nullable(),
    goalLine: z.string().nullable(),
    tasks: z.record(z.string(), z.string()),
    threads: z.array(swarmPlanThreadSchema),
  })
  .strict();

export type SwarmPlan = z.infer<typeof swarmPlanSchema>;

export const swarmWorkstreamSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    owners: z.array(z.string()),
    state: z.string(),
    note: z.string().nullable(),
  })
  .strict();

export type SwarmWorkstream = z.infer<typeof swarmWorkstreamSchema>;

export const swarmBoardSnapshotSchema = z
  .object({
    exists: z.boolean(),
    providerThreadId: z.string().nullable(),
    title: z.string().nullable(),
    swarmId: z.string().nullable(),
    createdAt: z.string().nullable(),
    headline: z.string().nullable().optional(),
    plan: swarmPlanSchema.nullable(),
    workstreams: z.array(swarmWorkstreamSchema).optional(),
    members: z.array(swarmMemberSchema),
    messages: z.array(swarmMessageSchema),
    screenshots: z.array(swarmScreenshotSchema),
    totalMessages: z.number().int().nonnegative(),
    truncated: z.boolean(),
    generatedAtMs: z.number().int().nonnegative().optional(),
    rootThreadId: z.string().nullable().optional(),
    hasNativeSwarm: z.boolean().optional(),
    hasSubthreads: z.boolean().optional(),
  })
  .strict();

export type SwarmBoardSnapshot = z.infer<typeof swarmBoardSnapshotSchema>;

export const swarmScreenshotDataSchema = z
  .object({
    found: z.boolean(),
    dataUrl: z.string().nullable(),
    error: z.string().nullable(),
  })
  .strict();

export type SwarmScreenshotData = z.infer<typeof swarmScreenshotDataSchema>;

export const swarmHostSummarySchema = z
  .object({
    exists: z.boolean(),
    active: z.boolean(),
    workingCount: z.number().int().nonnegative(),
    waitingCount: z.number().int().nonnegative(),
    totalMembers: z.number().int().nonnegative(),
    title: z.string().nullable(),
    createdAt: z.string().nullable(),
  })
  .strict();

export type SwarmHostSummary = z.infer<typeof swarmHostSummarySchema>;

export const swarmThreadSummarySchema = swarmHostSummarySchema.extend({
  threadId: z.string(),
  hasSubthreads: z.boolean().optional(),
  subthreadCount: z.number().int().nonnegative().optional(),
  rootThreadId: z.string().nullable().optional(),
});

export type SwarmThreadSummary = z.infer<typeof swarmThreadSummarySchema>;

export function emptySwarmBoardSnapshot(
  providerThreadId: string | null = null,
): SwarmBoardSnapshot {
  return {
    exists: false,
    providerThreadId,
    title: null,
    swarmId: null,
    createdAt: null,
    headline: null,
    plan: null,
    workstreams: [],
    members: [],
    messages: [],
    screenshots: [],
    totalMessages: 0,
    truncated: false,
  };
}

export function swarmMentionPattern(agent: string): RegExp {
  const escaped = agent.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
  return new RegExp(
    String.raw`(?<![\p{L}\p{N}_@-])@${escaped}(?![\p{L}\p{N}_-])`,
    "iu",
  );
}

export const swarmHostContract = {
  readSwarmBoard: {
    experimental_retryable: true,
    input: z
      .object({
        providerThreadId: z.string().min(1),
        appDataDirOverride: z.string().optional(),
      })
      .strict(),
    output: swarmBoardSnapshotSchema,
  },
  readSwarmScreenshot: {
    experimental_retryable: true,
    input: z
      .object({
        filePath: z.string().min(1),
        appDataDirOverride: z.string().optional(),
      })
      .strict(),
    output: swarmScreenshotDataSchema,
  },
  readSwarmSummary: {
    experimental_retryable: true,
    input: z
      .object({
        providerThreadId: z.string().min(1),
        appDataDirOverride: z.string().optional(),
      })
      .strict(),
    output: swarmHostSummarySchema,
  },
} as const satisfies PluginRpcContract;

export const swarmRpcContract = {
  getSwarmBoard: {
    input: z
      .object({
        threadId: z.string().min(1),
      })
      .strict(),
    output: swarmBoardSnapshotSchema,
    tags: ({ threadId }: { threadId: string }) => [`swarm:${threadId}`],
  },
  getSwarmScreenshot: {
    input: z
      .object({
        threadId: z.string().min(1),
        filePath: z.string().min(1),
      })
      .strict(),
    output: swarmScreenshotDataSchema,
  },
  getSwarmSummaries: {
    input: z
      .object({
        threadIds: z.array(z.string().min(1)).max(100),
      })
      .strict(),
    output: z.object({
      summaries: z.array(swarmThreadSummarySchema),
    }),
  },
} as const satisfies PluginRpcContract;

const SLASH_SWARM_START_RE = /^\/swarm(?:\s+(?!board\b|-board\b)|\s*$)/i;

/** Returns true when a thread was launched as its own `/swarm` session (excluding `/swarm board`). */
export function isIndependentSwarmThread(thread: {
  title?: string | null;
  titleFallback?: string | null;
}): boolean {
  const fallback = typeof thread.titleFallback === "string" ? thread.titleFallback.trim() : "";
  if (fallback && SLASH_SWARM_START_RE.test(fallback)) return true;
  const title = typeof thread.title === "string" ? thread.title.trim() : "";
  return Boolean(title && SLASH_SWARM_START_RE.test(title));
}
