import { type BbPluginApi } from "@get-bb/plugin-sdk";
import {
  emptySwarmBoardSnapshot,
  swarmHostContract,
  swarmRpcContract,
  type SwarmBoardSnapshot,
  type SwarmScreenshotData,
  type SwarmThreadSummary,
} from "./swarm-contract.js";

export { swarmRpcContract };

const MAX_THREAD_IDENTITY_CACHE = 256;
const SLASH_BOARD_RE = /^\/swarm(?:\s+board|-board)$/i;

interface CachedThreadTarget {
  providerThreadId: string;
  hostId: string;
}

class BoundedCache<K, V> {
  private readonly map = new Map<K, V>();
  constructor(private readonly maxSize: number) {}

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
  let threadEventsRevision = 0;

  function invalidateThreadTarget(threadId: string): void {
    threadEventsRevision += 1;
    threadIdentityCache.delete(threadId);
  }

  async function resolveThreadTarget(
    threadId: string,
    signal: AbortSignal,
  ): Promise<CachedThreadTarget | null> {
    const cached = threadIdentityCache.get(threadId);
    if (cached) return cached;

    const revision = threadEventsRevision;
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

    if (!providerThreadId) return null;
    const target = { providerThreadId, hostId };
    if (revision === threadEventsRevision) threadIdentityCache.set(threadId, target);
    return target;
  }

  bb.rpc.register(swarmRpcContract, {
    async getSwarmBoard({ threadId }, context): Promise<SwarmBoardSnapshot> {
      const target = await resolveThreadTarget(threadId, context.experimental_signal);
      if (!target) return emptySwarmBoardSnapshot(null);
      try {
        const override = currentSettings.appDataDirOverride.trim();
        return await hostClient.call(
          "readSwarmBoard",
          {
            providerThreadId: target.providerThreadId,
            ...(override ? { appDataDirOverride: override } : {}),
          },
          { hostId: target.hostId, signal: context.experimental_signal },
        );
      } catch (err) {
        bb.log.debug(
          `readSwarmBoard failed for ${threadId}: ${err instanceof Error ? err.message : String(err)}`,
        );
        return emptySwarmBoardSnapshot(target.providerThreadId);
      }
    },

    async getSwarmScreenshot({ threadId, filePath }, context): Promise<SwarmScreenshotData> {
      const target = await resolveThreadTarget(threadId, context.experimental_signal);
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
          { hostId: target.hostId, signal: context.experimental_signal },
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
      const uniqueIds = [...new Set(threadIds)].slice(0, 100);
      const override = currentSettings.appDataDirOverride.trim();
      const summaries = await Promise.all(
        uniqueIds.map(async (threadId): Promise<SwarmThreadSummary> => {
          const empty: SwarmThreadSummary = {
            threadId,
            exists: false,
            active: false,
            workingCount: 0,
            waitingCount: 0,
            totalMembers: 0,
            title: null,
            createdAt: null,
          };
          const target = await resolveThreadTarget(threadId, context.experimental_signal);
          if (!target) return empty;
          try {
            const res = await hostClient.call(
              "readSwarmSummary",
              {
                providerThreadId: target.providerThreadId,
                ...(override ? { appDataDirOverride: override } : {}),
              },
              { hostId: target.hostId, signal: context.experimental_signal },
            );
            return { threadId, ...res };
          } catch {
            return empty;
          }
        }),
      );
      return { summaries };
    },
  });

  bb.experimental_hooks.on("message.dispatch", (ctx) => {
    if (!currentSettings.interceptSlashCommand) return { action: "proceed" };
    if (ctx.initiator !== "user") return { action: "proceed" };
    if (!SLASH_BOARD_RE.test(ctx.input.text.trim())) return { action: "proceed" };

    bb.realtime.publish("swarm-open-request", { threadId: ctx.thread.id });
    return {
      action: "reject",
      message: "Swarm Board: открыта визуальная панель (команда не отправлена агенту).",
    };
  });

  bb.events.on("experimental_thread.events", ({ thread }) => {
    invalidateThreadTarget(thread.id);
    bb.rpc.experimental_invalidate([`swarm:${thread.id}`]);
  });

  bb.events.on("thread.deleted", ({ thread }) => {
    invalidateThreadTarget(thread.id);
  });

  bb.onDispose(() => {
    threadEventsRevision += 1;
    threadIdentityCache.clear();
  });
}
