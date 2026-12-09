import { closeSync, existsSync, fstatSync, openSync, readdirSync, readSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { extname, isAbsolute, join, normalize, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  emptySwarmBoardSnapshot,
  type SwarmBoardSnapshot,
  type SwarmHostSummary,
  type SwarmMember,
  type SwarmMessage,
  type SwarmPlan,
  type SwarmScreenshot,
  type SwarmScreenshotData,
  type SwarmWorkstream,
} from "./swarm-contract.ts";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MESSAGES = 200;
const MAX_SCREENSHOTS = 40;
const MAX_MESSAGE_TEXT_CHARS = 8_000;
const MAX_JSON_FILE_BYTES = 2 * 1024 * 1024;
const MAX_SCREENSHOT_BYTES = 4 * 1024 * 1024;
const SCREENSHOT_LINE_RE = /^Screenshot:\s*(.+?)(?:\s*\|\s*(.*))?$/i;

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

export interface ReadSwarmBoardOptions {
  appDataDir?: string;
  env?: NodeJS.ProcessEnv;
  home?: string;
  maxFileBytes?: number;
}

function readArgFlag(args: readonly string[], ...names: string[]): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    for (const name of names) {
      if (args[i] === name) return args[i + 1];
      if (args[i]?.startsWith(`${name}=`)) return args[i].slice(name.length + 1);
    }
  }
  return undefined;
}

function expandHomePath(raw: string, home: string): string {
  if (raw === "~") return normalize(home);
  if (raw.startsWith("~/") || raw.startsWith("~\\")) {
    return join(home, raw.slice(2));
  }
  return raw;
}

export function resolveSwarmAppDataDir(options?: ReadSwarmBoardOptions): string {
  const home = options?.home ?? homedir();
  const override = options?.appDataDir?.trim();
  if (override) return normalize(expandHomePath(override, home));
  const env = options?.env ?? process.env;
  const extraFlags = [env.AGY_FLAGS, env.ANTIGRAVITY_FLAGS]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .flatMap((v) => v.trim().split(/\s+/));
  const geminiRaw = expandHomePath(
    env.GEMINI_CLI_HOME ||
      readArgFlag(extraFlags, "--gemini-dir", "--gemini_dir") ||
      ".gemini",
    home,
  );
  const geminiDir = isAbsolute(geminiRaw) ? normalize(geminiRaw) : join(home, geminiRaw);
  const appDataRaw = expandHomePath(
    env.ANTIGRAVITY_APP_DATA_DIR ||
      readArgFlag(extraFlags, "--app-data-dir", "--app_data_dir") ||
      "antigravity-cli",
    home,
  );
  return isAbsolute(appDataRaw) ? normalize(appDataRaw) : join(geminiDir, appDataRaw);
}

function readBoundedJsonText(path: string, maxBytes: number): string | null {
  if (!existsSync(path)) return null;
  let fd: number | null = null;
  try {
    fd = openSync(path, "r");
    const st = fstatSync(fd);
    if (!st.isFile() || st.size === 0 || st.size > maxBytes) return null;
    const size = st.size;
    const buf = Buffer.allocUnsafe(size);
    const bytesRead = readSync(fd, buf, 0, size, 0);
    return buf.subarray(0, bytesRead).toString("utf8");
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        /* ignore */
      }
    }
  }
}

function readBoundedTailLines(
  path: string,
  maxBytes: number,
): { text: string; tailTruncated: boolean; fileSize: number; bytesRead: number } | null {
  if (!existsSync(path)) return null;
  let fd: number | null = null;
  try {
    fd = openSync(path, "r");
    const st = fstatSync(fd);
    if (!st.isFile()) return null;
    const size = st.size;
    if (size === 0) return { text: "", tailTruncated: false, fileSize: 0, bytesRead: 0 };
    const start = Math.max(0, size - maxBytes);
    const toRead = size - start;
    const buf = Buffer.allocUnsafe(toRead);
    const bytesRead = readSync(fd, buf, 0, toRead, start);
    let text = buf.subarray(0, bytesRead).toString("utf8");
    const tailTruncated = start > 0;
    if (tailTruncated) {
      const firstNewline = text.indexOf("\n");
      text = firstNewline >= 0 ? text.slice(firstNewline + 1) : "";
    }
    return { text, tailTruncated, fileSize: size, bytesRead };
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        /* ignore */
      }
    }
  }
}

const LOCAL_TIMESTAMP_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/;

export function parseTimestampMs(raw: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const localMatch = LOCAL_TIMESTAMP_RE.exec(trimmed);
  if (localMatch) {
    const dt = new Date(
      Number(localMatch[1]),
      Number(localMatch[2]) - 1,
      Number(localMatch[3]),
      Number(localMatch[4]),
      Number(localMatch[5]),
      Number(localMatch[6]),
    );
    const ms = dt.getTime();
    return Number.isFinite(ms) && ms >= 0 ? Math.floor(ms) : null;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : null;
}

function parseJsonObject(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseMembers(raw: Record<string, unknown> | null): { title: string | null; members: SwarmMember[] } {
  if (!raw) return { title: null, members: [] };
  const title = nonEmptyString(raw.title);
  const membersMap =
    raw.members && typeof raw.members === "object" && !Array.isArray(raw.members)
      ? (raw.members as Record<string, unknown>)
      : null;
  if (!membersMap) return { title, members: [] };

  const members: SwarmMember[] = [];
  for (const [name, entry] of Object.entries(membersMap)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    members.push({
      name,
      role: nonEmptyString(obj.role) ?? (name === "coordinator" ? "coordinator" : "worker"),
      phase: nonEmptyString(obj.phase) ?? nonEmptyString(obj.desired_state) ?? "UNKNOWN",
      wakeMode: nonEmptyString(obj.wake_mode),
      model: nonEmptyString(obj.applied_model) ?? nonEmptyString(obj.model) ?? nonEmptyString(obj.desired_model),
      workspaceMode: nonEmptyString(obj.workspace_mode),
      killed: obj.killed === true,
      lastReadSeq:
        typeof obj.last_read_seq === "number" && Number.isInteger(obj.last_read_seq) ? obj.last_read_seq : null,
      conversationId: nonEmptyString(obj.conversation_id),
    });
  }

  members.sort((a, b) => {
    if (a.role === "coordinator" && b.role !== "coordinator") return -1;
    if (b.role === "coordinator" && a.role !== "coordinator") return 1;
    if (a.killed !== b.killed) return a.killed ? 1 : -1;
    return a.name.localeCompare(b.name);
  });

  return { title, members };
}

function parsePlan(raw: Record<string, unknown> | null): SwarmPlan | null {
  if (!raw) return null;
  const goalObj =
    raw.goal && typeof raw.goal === "object" && !Array.isArray(raw.goal)
      ? (raw.goal as Record<string, unknown>)
      : null;
  const goalTitle = nonEmptyString(goalObj?.title);
  const goalLine = nonEmptyString(goalObj?.line);

  const tasks: Record<string, string> = {};
  if (raw.tasks && typeof raw.tasks === "object" && !Array.isArray(raw.tasks)) {
    for (const [key, value] of Object.entries(raw.tasks as Record<string, unknown>)) {
      const text = nonEmptyString(value);
      if (text) tasks[key] = text;
    }
  }

  const threads: SwarmPlan["threads"] = [];
  if (Array.isArray(raw.threads)) {
    for (const item of raw.threads) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const obj = item as Record<string, unknown>;
      const id = nonEmptyString(obj.id);
      const title = nonEmptyString(obj.title);
      if (!id || !title) continue;
      const taskList = Array.isArray(obj.tasks)
        ? obj.tasks.filter((t): t is string => typeof t === "string" && t.trim().length > 0)
        : [];
      threads.push({ id, title, goal: nonEmptyString(obj.goal), tasks: taskList });
    }
  }

  if (!goalTitle && !goalLine && Object.keys(tasks).length === 0 && threads.length === 0) {
    return null;
  }
  return { goalTitle, goalLine, tasks, threads };
}

function normalizeScreenshotInputPath(rawPath: string): string {
  let cleaned = rawPath.trim();
  if (
    (cleaned.startsWith("`") && cleaned.endsWith("`")) ||
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  const mdLink = /^\[[^\]]*\]\(([^)]+)\)$/.exec(cleaned);
  if (mdLink?.[1]) {
    cleaned = mdLink[1].trim();
  }
  if (/^file:\/\//i.test(cleaned)) {
    try {
      return fileURLToPath(cleaned);
    } catch {
      return cleaned.replace(/^file:\/\/\/?/i, "");
    }
  }
  return cleaned;
}

function extractScreenshots(messages: readonly SwarmMessage[]): SwarmScreenshot[] {
  const items: SwarmScreenshot[] = [];
  for (const msg of messages) {
    for (const line of msg.text.split(/\r?\n/)) {
      const match = line.trim().match(SCREENSHOT_LINE_RE);
      if (!match) continue;
      const filePath = match[1] ? normalizeScreenshotInputPath(match[1]) : "";
      if (!filePath) continue;
      items.push({
        path: filePath,
        caption: match[2]?.trim() || null,
        agent: msg.agent,
        seq: msg.seq,
        time: msg.time,
      });
    }
  }
  return items.length > MAX_SCREENSHOTS ? items.slice(-MAX_SCREENSHOTS) : items;
}

function parseBoardMessages(
  raw: { text: string; tailTruncated: boolean } | null,
): { messages: SwarmMessage[]; screenshots: SwarmScreenshot[]; totalMessages: number; truncated: boolean } {
  if (!raw) return { messages: [], screenshots: [], totalMessages: 0, truncated: false };
  const parsed: SwarmMessage[] = [];
  let fallbackSeq = 0;

  for (const line of raw.text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let obj: Record<string, unknown>;
    try {
      const candidate = JSON.parse(trimmed);
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
      obj = candidate as Record<string, unknown>;
    } catch {
      continue;
    }
    fallbackSeq += 1;
    const seq = typeof obj.seq === "number" && Number.isInteger(obj.seq) ? obj.seq : fallbackSeq;
    const agent = nonEmptyString(obj.agent) ?? "unknown";
    const rawText = typeof obj.text === "string" ? obj.text : "";
    const text =
      rawText.length > MAX_MESSAGE_TEXT_CHARS
        ? `${rawText.slice(0, MAX_MESSAGE_TEXT_CHARS - 3)}...`
        : rawText;
    const timeStr = nonEmptyString(obj.time);
    parsed.push({
      seq,
      agent,
      text,
      time: timeStr,
      timeMs: parseTimestampMs(timeStr),
      kind: nonEmptyString(obj.kind),
      channel: nonEmptyString(obj.channel),
    });
  }

  const maxSeq = parsed.length > 0 ? parsed[parsed.length - 1]!.seq : 0;
  const totalMessages = raw.tailTruncated ? Math.max(parsed.length, maxSeq) : parsed.length;
  const truncated = raw.tailTruncated || totalMessages > MAX_MESSAGES;
  const messages = parsed.length > MAX_MESSAGES ? parsed.slice(-MAX_MESSAGES) : parsed;
  const screenshots = extractScreenshots(messages);
  return { messages, screenshots, totalMessages, truncated };
}

const MAX_TRANSCRIPT_TAIL_BYTES = 128 * 1024;
const MAX_TRANSCRIPT_SCAN_BYTES = 1024 * 1024;
const MAX_VIEW_JSON_BYTES = 64 * 1024;
const INPUT_TOKENS_RE = /"input_tokens"\s*:\s*(\d+)/g;
const OUTPUT_TOKENS_RE = /"output_tokens"\s*:\s*(\d+)/g;
const TOOL_CALL_NAME_RE = /"tool_calls"\s*:\s*\[\s*\{/g;
const GENERIC_STEP_RE = /"type"\s*:\s*"GENERIC"/g;

function pathBasename(rawPath: string): string {
  const clean = rawPath.trim().replace(/[\\/]+$/, "");
  const slashIdx = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
  return (slashIdx >= 0 ? clean.slice(slashIdx + 1) : clean) || rawPath.trim();
}

const BOARD_ACTIVITY_LABELS: Record<string, string> = {
  swarm_wait: "Waiting for posts",
  read_board: "Reading the board",
  post_message: "Posting to the board",
};

function cleanActivityLine(value: string, maxLen = 88): string {
  const cleaned = value
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1).trimEnd()}…` : cleaned;
}

function unquoteArg(val: unknown): string {
  if (typeof val !== "string") return "";
  const trimmed = val.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return String(JSON.parse(trimmed));
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

function describeToolCallStep(tc: Record<string, unknown>): string {
  const name = typeof tc.name === "string" ? tc.name : "";
  if (!name) return "";
  if (BOARD_ACTIVITY_LABELS[name]) return BOARD_ACTIVITY_LABELS[name];
  const args = tc.args && typeof tc.args === "object" ? (tc.args as Record<string, unknown>) : {};
  const summary = unquoteArg(args.toolSummary) || unquoteArg(args.toolAction);
  if (summary) return cleanActivityLine(summary);
  const pathArg = unquoteArg(args.Path || args.AbsolutePath || args.TargetFile);
  if (pathArg) {
    const verb =
      name === "read_file" ? "Read" : name === "write_file" ? "Write" : name === "edit_file" ? "Edit" : "";
    if (verb) return `${verb} ${pathBasename(pathArg)}`;
  }
  if (name === "code_search" && args.Query) return cleanActivityLine(`Search ${unquoteArg(args.Query)}`);
  if (name === "swarm" && args.action) return cleanActivityLine(`swarm ${unquoteArg(args.action)} ${unquoteArg(args.name)}`);
  return name;
}

function extractThinkingHeading(thinking: unknown): string {
  if (typeof thinking !== "string") return "";
  const matches = [...thinking.matchAll(/(?:^|\n)\s*\*\*([^*\n]{3,96})\*\*\s*(?=\n|$)/g)];
  const last = matches.length > 0 ? matches[matches.length - 1]?.[1] : undefined;
  return last ? cleanActivityLine(last) : "";
}

interface MemberLiveInfo {
  activity: string | null;
  activityKind: "tool" | "thinking" | null;
  steps: number | null;
  turnEnded: boolean | null;
  lastError: string | null;
  toolCalls: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  lastActiveAtMs: number | null;
}

function scanTranscriptWorkMetrics(
  text: string,
  fileSize: number,
  bytesRead: number,
  tailTruncated: boolean,
): { toolCalls: number; inputTokens: number; outputTokens: number } {
  let inputTokens = 0;
  let outputTokens = 0;
  let toolCalls = 0;

  INPUT_TOKENS_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = INPUT_TOKENS_RE.exec(text)) !== null) {
    inputTokens += Number(m[1] ?? 0);
  }
  OUTPUT_TOKENS_RE.lastIndex = 0;
  while ((m = OUTPUT_TOKENS_RE.exec(text)) !== null) {
    outputTokens += Number(m[1] ?? 0);
  }
  TOOL_CALL_NAME_RE.lastIndex = 0;
  while (TOOL_CALL_NAME_RE.exec(text) !== null) {
    toolCalls += 1;
  }

  // Also count GENERIC tool results as a reliable lower-bound on executed tools
  let genericResults = 0;
  GENERIC_STEP_RE.lastIndex = 0;
  while (GENERIC_STEP_RE.exec(text) !== null) {
    genericResults += 1;
  }
  toolCalls = Math.max(toolCalls, genericResults);

  if (tailTruncated && bytesRead > 0 && fileSize > bytesRead) {
    const scale = Math.min(8, fileSize / bytesRead);
    inputTokens = Math.round(inputTokens * scale);
    outputTokens = Math.round(outputTokens * scale);
    toolCalls = Math.round(toolCalls * scale);
  }

  return { toolCalls, inputTokens, outputTokens };
}

const MAX_TRANSCRIPT_CACHE = 256;
const REVERSE_INDEX_TTL_MS = 4_000;
const MAX_REVERSE_CACHE_DIRS = 16;

interface CachedTranscriptEntry {
  size: number;
  mtimeMs: number;
  ctimeMs: number;
  info: MemberLiveInfo;
}

const transcriptInfoCache = new Map<string, CachedTranscriptEntry>();
const memberToSwarmCache = new Map<
  string,
  { builtAtMs: number; byMemberConv: Map<string, string> }
>();

const WAKE_NOTICE_ABORT_RE = /stopped due to (?:server restart|user force cancellation)/i;
const WAKE_SYSTEM_MSG_RE = /\[swarm\]|\[board\]|\[bb message|\[bb system\]|Child thread updates|<USER_REQUEST>/i;

function isWakeSystemMessage(content: unknown): boolean {
  if (typeof content !== "string" || content.trim().length === 0) return false;
  if (WAKE_NOTICE_ABORT_RE.test(content)) return false;
  return WAKE_SYSTEM_MSG_RE.test(content);
}

function readMemberLiveInfo(appDataDir: string, conversationId: string | null): MemberLiveInfo {
  const empty: MemberLiveInfo = {
    activity: null,
    activityKind: null,
    steps: null,
    turnEnded: null,
    lastError: null,
    toolCalls: null,
    inputTokens: null,
    outputTokens: null,
    lastActiveAtMs: null,
  };
  if (!conversationId || !UUID_PATTERN.test(conversationId)) return empty;
  const transcriptFile = join(appDataDir, "brain", conversationId, ".system_generated", "logs", "transcript.jsonl");
  let stSize = -1;
  let stMtimeMs = -1;
  let stCtimeMs = -1;
  try {
    const st = statSync(transcriptFile);
    stSize = st.size;
    stMtimeMs = st.mtimeMs;
    stCtimeMs = st.ctimeMs;
    const cached = transcriptInfoCache.get(transcriptFile);
    if (cached && cached.size === stSize && cached.mtimeMs === stMtimeMs && cached.ctimeMs === stCtimeMs) {
      return cached.info;
    }
  } catch {
    return empty;
  }
  const scanned = readBoundedTailLines(transcriptFile, MAX_TRANSCRIPT_SCAN_BYTES);
  if (!scanned) return empty;
  const work = scanTranscriptWorkMetrics(
    scanned.text,
    scanned.fileSize,
    scanned.bytesRead,
    scanned.tailTruncated,
  );
  const tailSlice =
    scanned.text.length > MAX_TRANSCRIPT_TAIL_BYTES
      ? (() => {
          let pos = scanned.text.length;
          if (pos > 0 && scanned.text.charCodeAt(pos - 1) === 10) pos -= 1;
          for (let count = 0; count < 12 && pos > 0; count += 1) {
            const nl = scanned.text.lastIndexOf("\n", pos - 1);
            if (nl < 0) {
              pos = 0;
              break;
            }
            pos = nl;
          }
          const minLinesStart = pos > 0 ? pos + 1 : 0;
          const minStart = scanned.text.length - MAX_TRANSCRIPT_TAIL_BYTES;
          const nextNl = scanned.text.indexOf("\n", minStart);
          const byteCutStart =
            nextNl >= 0 && nextNl < scanned.text.length - 1 ? nextNl + 1 : scanned.text.length;
          return scanned.text.slice(Math.min(byteCutStart, minLinesStart));
        })()
      : scanned.text;
  const lines = tailSlice.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return {
      ...empty,
      toolCalls: work.toolCalls,
      inputTokens: work.inputTokens,
      outputTokens: work.outputTokens,
    };
  }

  let steps: number | null = lines.length;
  let activity: string | null = null;
  let activityKind: "tool" | "thinking" | null = null;
  let lastError: string | null = null;
  let lastActiveAtMs: number | null = null;
  let checkedLast = false;
  let resultsCount = 0;
  let hasRunningGeneric = false;
  let resolvedTurnEnded: boolean | null = null;

  for (let i = lines.length - 1; i >= 0; i -= 1) {
    let step: Record<string, unknown>;
    try {
      const parsed = JSON.parse(lines[i]);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
      step = parsed as Record<string, unknown>;
    } catch {
      continue;
    }

    if (lastActiveAtMs === null) {
      const ts = parseTimestampMs(nonEmptyString(step.created_at));
      if (ts !== null) lastActiveAtMs = ts;
    }

    if (!checkedLast) {
      checkedLast = true;
      if (typeof step.step_index === "number" && Number.isFinite(step.step_index) && step.step_index >= 0) {
        steps = Math.max(lines.length, Math.floor(step.step_index) + 1 + (lines.length - 1 - i));
      }
      if (step.type === "ERROR_MESSAGE" || step.status === "ERROR") {
        lastError = nonEmptyString(step.error) ?? nonEmptyString(step.content) ?? "Step error";
      }
    }

    if (step.type === "ERROR_MESSAGE") {
      if (resolvedTurnEnded === null) resolvedTurnEnded = true;
      continue;
    }
    if (step.type === "GENERIC") {
      resultsCount += 1;
      if (resolvedTurnEnded === null && step.status === "RUNNING") {
        hasRunningGeneric = true;
      }
      continue;
    }
    if (step.type === "SYSTEM_MESSAGE") {
      if (typeof step.content === "string" && WAKE_NOTICE_ABORT_RE.test(step.content)) {
        if (resolvedTurnEnded === null) resolvedTurnEnded = true;
        continue;
      }
      if (resolvedTurnEnded === null && isWakeSystemMessage(step.content)) {
        resolvedTurnEnded = false;
        if (!activity) {
          activity = "Thinking…";
          activityKind = "thinking";
        }
        break;
      }
      continue;
    }
    if (step.type === "USER_INPUT") {
      if (resolvedTurnEnded === null) resolvedTurnEnded = false;
      if (!activity) {
        activity = "Thinking…";
        activityKind = "thinking";
      }
      break;
    }
    if (step.type !== "PLANNER_RESPONSE") continue;

    const calls = Array.isArray(step.tool_calls) ? (step.tool_calls as Array<Record<string, unknown>>) : [];
    if (resolvedTurnEnded === null) {
      if (step.status === "CANCELED") {
        resolvedTurnEnded = true;
      } else if (step.status === "RUNNING" || step.status === "IN_PROGRESS") {
        resolvedTurnEnded = false;
      } else if (calls.length === 0) {
        resolvedTurnEnded = resultsCount === 0;
      } else {
        const hasWait = calls.some((c) => c?.name === "swarm_wait");
        resolvedTurnEnded = hasWait && resultsCount >= calls.length && !hasRunningGeneric;
      }
    }

    if (!activity) {
      if (calls.some((c) => c?.name === "swarm_wait")) break;
      const labeled = [...calls].reverse().find((c) => describeToolCallStep(c));
      const toolLabel = labeled ? describeToolCallStep(labeled) : "";
      const heading = extractThinkingHeading(step.thinking);
      if (toolLabel) {
        activity = toolLabel;
        activityKind = "tool";
        break;
      }
      if (heading) {
        activity = heading;
        activityKind = "thinking";
        break;
      }
    } else {
      break;
    }
  }

  const info: MemberLiveInfo = {
    activity,
    activityKind,
    steps,
    turnEnded: resolvedTurnEnded,
    lastError,
    toolCalls: work.toolCalls,
    inputTokens: work.inputTokens,
    outputTokens: work.outputTokens,
    lastActiveAtMs,
  };
  if (stSize >= 0) {
    if (transcriptInfoCache.has(transcriptFile)) transcriptInfoCache.delete(transcriptFile);
    transcriptInfoCache.set(transcriptFile, {
      size: stSize,
      mtimeMs: stMtimeMs,
      ctimeMs: stCtimeMs,
      info,
    });
    if (transcriptInfoCache.size > MAX_TRANSCRIPT_CACHE) {
      const oldestKey = transcriptInfoCache.keys().next().value;
      if (oldestKey !== undefined) transcriptInfoCache.delete(oldestKey);
    }
  }
  return info;
}

function parseViewJson(
  swarmDir: string,
  appDataDir: string,
  members: readonly SwarmMember[],
): { headline: string | null; workstreams: SwarmWorkstream[] } {
  let raw = parseJsonObject(readBoundedJsonText(join(swarmDir, "view.json"), MAX_VIEW_JSON_BYTES));
  if (!raw) {
    const narrator = [...members]
      .reverse()
      .find((m) => (m.role === "narrator" || /^narrator(?:-\d+)?$/i.test(m.name)) && m.conversationId);
    if (narrator?.conversationId && UUID_PATTERN.test(narrator.conversationId)) {
      raw = parseJsonObject(
        readBoundedJsonText(join(appDataDir, "brain", narrator.conversationId, "swarm_view", "view.json"), MAX_VIEW_JSON_BYTES),
      );
    }
  }
  if (!raw) return { headline: null, workstreams: [] };
  const headline = nonEmptyString(raw.headline);
  const workstreams: SwarmWorkstream[] = [];
  if (Array.isArray(raw.workstreams)) {
    for (const ws of raw.workstreams.slice(0, 64)) {
      if (!ws || typeof ws !== "object" || Array.isArray(ws)) continue;
      const obj = ws as Record<string, unknown>;
      const id = nonEmptyString(obj.id) ?? nonEmptyString(obj.title);
      const title = nonEmptyString(obj.title);
      if (!id || !title) continue;
      const owners = Array.isArray(obj.owners)
        ? obj.owners.filter((o): o is string => typeof o === "string" && o.trim().length > 0)
        : [];
      workstreams.push({
        id,
        title,
        owners,
        state: nonEmptyString(obj.state) ?? "active",
        note: nonEmptyString(obj.note),
      });
    }
  }
  return { headline, workstreams };
}

function buildReverseMemberToSwarmIndex(appDataDir: string, maxBytes: number): Map<string, string> {
  const byMemberConv = new Map<string, string>();
  const brainDir = join(appDataDir, "brain");
  if (!existsSync(brainDir)) return byMemberConv;
  let entries: string[];
  try {
    entries = readdirSync(brainDir);
  } catch {
    return byMemberConv;
  }
  for (const conv of entries) {
    if (!UUID_PATTERN.test(conv)) continue;
    const candidate = join(brainDir, conv, ".system_generated", "swarm");
    const membersPath = join(candidate, "members.json");
    if (!existsSync(membersPath)) continue;
    const parsed = parseJsonObject(readBoundedJsonText(membersPath, maxBytes));
    const map = parsed?.members;
    if (!map || typeof map !== "object" || Array.isArray(map)) continue;
    for (const m of Object.values(map as Record<string, unknown>)) {
      const cid =
        m && typeof m === "object" ? nonEmptyString((m as Record<string, unknown>).conversation_id) : null;
      if (cid && !byMemberConv.has(cid)) {
        byMemberConv.set(cid, candidate);
      }
    }
  }
  return byMemberConv;
}

function resolveSwarmDirectory(appDataDir: string, trimmedId: string, maxBytes: number): string | null {
  const direct = join(appDataDir, "brain", trimmedId, ".system_generated", "swarm");
  if (existsSync(direct)) return direct;

  const now = Date.now();
  const cached = memberToSwarmCache.get(appDataDir);
  if (cached && now - cached.builtAtMs < REVERSE_INDEX_TTL_MS) {
    return cached.byMemberConv.get(trimmedId) ?? null;
  }

  const byMemberConv = buildReverseMemberToSwarmIndex(appDataDir, maxBytes);
  if (memberToSwarmCache.has(appDataDir)) memberToSwarmCache.delete(appDataDir);
  memberToSwarmCache.set(appDataDir, { builtAtMs: now, byMemberConv });
  if (memberToSwarmCache.size > MAX_REVERSE_CACHE_DIRS) {
    const oldest = memberToSwarmCache.keys().next().value;
    if (oldest !== undefined) memberToSwarmCache.delete(oldest);
  }
  return byMemberConv.get(trimmedId) ?? null;
}

export function readSwarmBoard(providerThreadId: string, options?: ReadSwarmBoardOptions): SwarmBoardSnapshot {
  const trimmedId = providerThreadId.trim();
  if (!UUID_PATTERN.test(trimmedId)) {
    return emptySwarmBoardSnapshot(null);
  }

  const maxBytes = options?.maxFileBytes ?? MAX_JSON_FILE_BYTES;
  const appDataDir = resolveSwarmAppDataDir(options);
  const swarmDir = resolveSwarmDirectory(appDataDir, trimmedId, maxBytes);
  if (!swarmDir) {
    return emptySwarmBoardSnapshot(trimmedId);
  }

  const membersRaw = parseJsonObject(readBoundedJsonText(join(swarmDir, "members.json"), maxBytes));
  const boardRaw = readBoundedTailLines(join(swarmDir, "board.jsonl"), maxBytes);
  const swarmRaw = parseJsonObject(readBoundedJsonText(join(swarmDir, "swarm.json"), maxBytes));
  const planRaw = parseJsonObject(readBoundedJsonText(join(swarmDir, "plan.json"), maxBytes));

  if (membersRaw === null && boardRaw === null && swarmRaw === null) {
    return emptySwarmBoardSnapshot(trimmedId);
  }

  const { title, members: parsedMembers } = parseMembers(membersRaw);
  const members = parsedMembers.map((member) => {
    const live = readMemberLiveInfo(appDataDir, member.conversationId);
    if (member.killed || member.phase.toLowerCase() === "killed") {
      return {
        ...member,
        ...live,
        activity: null,
        activityKind: null,
        turnEnded: true,
      };
    }
    return {
      ...member,
      ...live,
    };
  });
  const { messages, screenshots, totalMessages, truncated } = parseBoardMessages(boardRaw);
  const plan = parsePlan(planRaw);
  const { headline, workstreams } = parseViewJson(swarmDir, appDataDir, members);

  return {
    exists: true,
    providerThreadId: trimmedId,
    title,
    swarmId: nonEmptyString(swarmRaw?.swarm_id) ?? trimmedId,
    createdAt: nonEmptyString(swarmRaw?.created_at),
    headline,
    plan,
    workstreams,
    members,
    messages,
    screenshots,
    totalMessages,
    truncated,
    generatedAtMs: Date.now(),
  };
}

const ROLE_OBSERVER_NAME_RE = /^(?:narrator|monitor)(?:-\d+)?$/i;

function isObserverOrCoordinator(member: SwarmMember): boolean {
  if (member.role === "coordinator" || member.name === "coordinator") return true;
  if (member.role === "monitor" || member.role === "narrator") return true;
  return ROLE_OBSERVER_NAME_RE.test(member.name);
}

export function computeSwarmActiveSummary(
  members: readonly SwarmMember[],
  title: string | null,
  createdAt: string | null,
): SwarmHostSummary {
  let workingCount = 0;
  let waitingCount = 0;
  let hasLiveWorker = false;
  let hasAnyWorker = false;

  for (const member of members) {
    const isTaskWorker = !isObserverOrCoordinator(member);
    if (isTaskWorker) hasAnyWorker = true;
    if (member.killed || member.phase.toLowerCase() === "killed") continue;
    if (isTaskWorker) hasLiveWorker = true;
    const isWorking =
      member.turnEnded === false ||
      (member.phase.toLowerCase() === "running" && member.wakeMode === "working");
    if (isWorking) {
      workingCount += 1;
    } else {
      waitingCount += 1;
    }
  }

  // Active when any task worker is still alive, anyone is mid-turn, or swarm just started (live coordinator only).
  const hasLiveMember = workingCount + waitingCount > 0;
  const active = hasLiveWorker || workingCount > 0 || (!hasAnyWorker && hasLiveMember);
  return {
    exists: true,
    active,
    workingCount,
    waitingCount,
    totalMembers: members.length,
    title,
    createdAt,
  };
}

export function readSwarmSummary(
  providerThreadId: string,
  options?: ReadSwarmBoardOptions,
): SwarmHostSummary {
  const empty: SwarmHostSummary = {
    exists: false,
    active: false,
    workingCount: 0,
    waitingCount: 0,
    totalMembers: 0,
    title: null,
    createdAt: null,
  };
  const trimmedId = providerThreadId.trim();
  if (!UUID_PATTERN.test(trimmedId)) return empty;

  const maxBytes = options?.maxFileBytes ?? MAX_JSON_FILE_BYTES;
  const appDataDir = resolveSwarmAppDataDir(options);
  const swarmDir = resolveSwarmDirectory(appDataDir, trimmedId, maxBytes);
  if (!swarmDir) return empty;

  const membersRaw = parseJsonObject(readBoundedJsonText(join(swarmDir, "members.json"), maxBytes));
  const swarmRaw = parseJsonObject(readBoundedJsonText(join(swarmDir, "swarm.json"), maxBytes));
  if (membersRaw === null && swarmRaw === null) return empty;

  const { title, members: parsedMembers } = parseMembers(membersRaw);
  const members = parsedMembers.map((member) => {
    if (member.killed || member.phase.toLowerCase() === "killed") return member;
    return { ...member, ...readMemberLiveInfo(appDataDir, member.conversationId) };
  });
  return computeSwarmActiveSummary(members, title, nonEmptyString(swarmRaw?.created_at));
}

export function readSwarmScreenshot(filePath: string, options?: ReadSwarmBoardOptions): SwarmScreenshotData {
  let fd: number | null = null;
  try {
    const normalizedInput = normalizeScreenshotInputPath(filePath);
    if (!normalizedInput) {
      return { found: false, dataUrl: null, error: "Empty screenshot path" };
    }
    const appDataDir = resolveSwarmAppDataDir(options);
    const home = options?.home ?? homedir();
    const brainRoot = realpathSync(join(appDataDir, "brain"));
    const resolvedTarget = realpathSync(resolve(expandHomePath(normalizedInput, home)));
    const rel = relative(brainRoot, resolvedTarget);
    if (!rel || rel === ".." || rel.startsWith("../") || rel.startsWith("..\\") || isAbsolute(rel)) {
      return { found: false, dataUrl: null, error: "Path outside Antigravity brain directory" };
    }
    const ext = extname(resolvedTarget).toLowerCase();
    const mimeType = MIME_BY_EXT[ext];
    if (!mimeType) {
      return { found: false, dataUrl: null, error: "Unsupported image extension" };
    }
    fd = openSync(resolvedTarget, "r");
    const st = fstatSync(fd);
    if (!st.isFile() || st.size === 0 || st.size > MAX_SCREENSHOT_BYTES) {
      return { found: false, dataUrl: null, error: "Screenshot exceeds size limit" };
    }
    const buf = Buffer.allocUnsafe(st.size);
    const bytesRead = readSync(fd, buf, 0, st.size, 0);
    if (bytesRead === 0) {
      return { found: false, dataUrl: null, error: "Screenshot exceeds size limit" };
    }
    return {
      found: true,
      dataUrl: `data:${mimeType};base64,${buf.subarray(0, bytesRead).toString("base64")}`,
      error: null,
    };
  } catch (err) {
    return {
      found: false,
      dataUrl: null,
      error: err instanceof Error ? err.message : "Failed to read screenshot",
    };
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        /* ignore */
      }
    }
  }
}
