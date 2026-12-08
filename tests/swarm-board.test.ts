import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  extractBbThreadBoardMessages,
  mapBbThreadToMember,
  mergeSwarmAndBbSubthreads,
  normalizeSubthreadName,
} from "../bb-threads.ts";
import { computeSwarmActiveSummary, readSwarmBoard, readSwarmScreenshot } from "../swarm-board.ts";
import {
  deriveSummaryFromSnapshot,
  getAllKnownSwarms,
  getCachedSwarmSnapshot,
  isAnySwarmTabShowing,
  isSwarmDisabled,
  isSwarmDocked,
  isSwarmSidebarActive,
  notifyHostThreadChanged,
  recordSwarmSnapshot,
  resolveDisplayedSwarmThreadId,
  setSwarmDisabled,
  setSwarmDocked,
  setSwarmTabShowing,
  unifyOtherThreadsPanelWidthOverrides,
  upsertSwarmSummaries,
} from "../swarm-store.ts";

test("readSwarmBoard parses plan, members, board posts, and screenshot entries", () => {
  const root = mkdtempSync(join(tmpdir(), "swarm-board-test-"));
  try {
    const convId = "39f3d431-154c-4e41-adb9-72f37fe5f737";
    const workerId = "f437d187-ef4e-4a55-9e4c-0ab6dbbf18b1";
    const swarmDir = join(root, "brain", convId, ".system_generated", "swarm");
    const workerDir = join(root, "brain", workerId);
    mkdirSync(swarmDir, { recursive: true });
    mkdirSync(workerDir, { recursive: true });

    const workerLogsDir = join(workerDir, ".system_generated", "logs");
    mkdirSync(workerLogsDir, { recursive: true });
    writeFileSync(
      join(workerLogsDir, "transcript.jsonl"),
      [
        JSON.stringify({
          step_index: 0,
          type: "PLANNER_RESPONSE",
          created_at: "2026-12-07T18:00:10Z",
          input_tokens: 18500,
          output_tokens: 4200,
          tool_calls: [{ name: "read_file", args: { Path: "app.tsx" } }],
        }),
        JSON.stringify({ step_index: 1, type: "GENERIC", created_at: "2026-12-07T18:00:12Z" }),
      ].join("\n"),
    );

    const shotPath = join(workerDir, "step1.png");
    writeFileSync(shotPath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

    writeFileSync(
      join(swarmDir, "swarm.json"),
      JSON.stringify({ swarm_id: convId, created_at: "2026-12-07T14:44:59Z" }),
    );
    writeFileSync(
      join(swarmDir, "plan.json"),
      JSON.stringify({
        goal: { title: "Ship Swarm Board", line: "Verify plan, roster, and screenshots." },
        tasks: { worker: "Render screenshots" },
        threads: [{ id: "t1", title: "UI", goal: "Build tab", tasks: ["worker"] }],
      }),
    );
    writeFileSync(
      join(swarmDir, "members.json"),
      JSON.stringify({
        title: "Test Swarm",
        members: {
          coordinator: { role: "coordinator", phase: "RUNNING", model: "gemini-4-neon", killed: false },
          worker: {
            role: "worker",
            phase: "WAITING",
            model: "gemini-4-hydrogen",
            workspace_mode: "share",
            killed: false,
            conversation_id: workerId,
          },
        },
      }),
    );
    writeFileSync(
      join(swarmDir, "board.jsonl"),
      [
        JSON.stringify({ seq: 1, agent: "coordinator", text: "@worker start", kind: "brief", time: "2026-12-07 18:00:00" }),
        JSON.stringify({
          seq: 2,
          agent: "worker",
          text: `@coordinator [done] Finished.\nScreenshot: ${shotPath} | Updated header layout`,
          time: "2026-12-07 18:01:00",
        }),
      ].join("\n"),
    );

    const snap = readSwarmBoard(convId, { appDataDir: root });
    assert.equal(snap.exists, true);
    assert.equal(snap.title, "Test Swarm");
    assert.equal(snap.members.length, 2);
    assert.equal(snap.members[0]?.name, "coordinator");
    assert.equal(snap.members[1]?.workspaceMode, "share");
    assert.equal(snap.members[1]?.inputTokens, 18500);
    assert.equal(snap.members[1]?.outputTokens, 4200);
    assert.ok((snap.members[1]?.toolCalls ?? 0) >= 1);
    assert.ok(typeof snap.generatedAtMs === "number" && snap.generatedAtMs > 0);
    assert.ok(typeof snap.messages[0]?.timeMs === "number" && snap.messages[0]!.timeMs! > 0);
    assert.equal(snap.plan?.goalTitle, "Ship Swarm Board");
    assert.equal(snap.totalMessages, 2);
    assert.equal(snap.screenshots.length, 1);
    assert.equal(snap.screenshots[0]?.caption, "Updated header layout");

    const shot = readSwarmScreenshot(shotPath, { appDataDir: root });
    assert.equal(shot.found, true);
    assert.match(shot.dataUrl ?? "", /^data:image\/png;base64,/);

    const blocked = readSwarmScreenshot(join(root, "outside.png"), { appDataDir: root });
    assert.equal(blocked.found, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

import {
  axialDistance,
  beePriorityRank,
  buildBoardTickets,
  buildHiveCells,
  buildMemberDigests,
  classifyBoardTicketStatus,
  classifyCellRole,
  computeHiveLayout,
  computeHiveLinks,
  countArchivedUnplannedWorkers,
  estimateTextWidthPx,
  formatBeeStatusText,
  HEX_K,
  hexChordWidth,
  isDoneStatusMessage,
  MAX_BEES_PER_CELL,
  QUEEN_LINK_COLOR,
  resolveBeeState,
  wrapHexTitle,
} from "../hive-layout.ts";
import { emptySwarmBoardSnapshot, type SwarmBoardSnapshot, type SwarmMember } from "../swarm-contract.ts";

function makeMember(
  name: string,
  overrides: Partial<SwarmMember> = {},
): SwarmMember {
  return {
    name,
    role: name === "coordinator" ? "coordinator" : "worker",
    phase: overrides.killed ? "KILLED" : "RUNNING",
    wakeMode: overrides.killed ? "working" : "mentions",
    model: "gemini-4-neon-high",
    workspaceMode: "inherit",
    killed: false,
    lastReadSeq: 1,
    conversationId: null,
    activity: null,
    activityKind: null,
    steps: 42,
    turnEnded: true,
    lastError: null,
    ...overrides,
  };
}

test("wrapHexTitle never exceeds per-line pixel budgets for English, Cyrillic, and unbroken tokens", () => {
  const cases = [
    "Full style rules for repo & docs",
    "Webhook publishing via @release-bot",
    "Gemini + recipes routing in team.md",
    "Полная проверка правил стиля для репозитория и документации",
    "SuperLongUnbrokenIdentifierWithoutAnySpacesAtAll1234567890",
  ];
  for (const title of cases) {
    for (const [w1, w2, fs] of [
      [125, 145, 11.5],
      [90, 108, 10.5],
      [64, 78, 9.5],
    ] as const) {
      const lines = wrapHexTitle(title, w1, w2, fs, 2);
      assert.ok(lines.length >= 1 && lines.length <= 2, `Expected 1-2 lines for ${title}`);
      assert.ok(
        estimateTextWidthPx(lines[0]!, fs) <= w1 + 0.5,
        `Line 1 "${lines[0]}" exceeded budget ${w1}px`,
      );
      if (lines[1]) {
        assert.ok(
          estimateTextWidthPx(lines[1], fs) <= w2 + 0.5,
          `Line 2 "${lines[1]}" exceeded budget ${w2}px`,
        );
      }
    }
  }
});

test("computeHiveLayout guarantees zero bee-label overlap and full title readability on wide screens", () => {
  const snap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("3734f300-5300-44a0-b8ea-61d32cef1369"),
    exists: true,
    title: "Style audit, webhook & recipe routing",
    plan: {
      goalTitle: "Wire webhook bot, style skills & team.md",
      goalLine: "Complete style audit for docs, deploy webhook publisher, update team routing.",
      tasks: {
        "style-audit": "Audit all style guide rules",
        verifier: "Verify updated docs and scripts",
        "webhook-check": "Verify @release-bot admin rights",
        "browser-recipes": "Update team.md & AGENTS.md",
      },
      threads: [
        { id: "t1", title: "Full style rules for repo & docs", goal: "Zero missed rules", tasks: ["style-audit", "verifier"] },
        { id: "t2", title: "Webhook publishing via @release-bot", goal: "Verified admin rights", tasks: ["webhook-check"] },
        { id: "t3", title: "Gemini + recipes routing in team.md", goal: "Updated routing", tasks: ["browser-recipes"] },
      ],
    },
    members: [
      makeMember("coordinator", { turnEnded: false, activity: "Check Gemini and Claude quotas" }),
      makeMember("monitor", { wakeMode: "anything", turnEnded: true }),
      makeMember("style-audit", { killed: true }),
      makeMember("verifier", { killed: true }),
      makeMember("webhook-check", { killed: true }),
      makeMember("browser-recipes", { killed: true }),
      makeMember("validator-upgrade", { killed: true }),
    ],
  };

  const cells = buildHiveCells(snap);
  // 3 plan threads + 1 specialist (validator-upgrade) + 1 observer (monitor) = 5 cells (organic hive growth!)
  assert.equal(cells.length, 5);

  for (const width of [300, 340, 380, 420, 480, 600, 720, 1000, 1280, 1600]) {
    const layout = computeHiveLayout({
      cells,
      coordinator: snap.members[0]!,
      containerWidth: width,
      zoomScale: 1,
    });

    assert.ok(Number.isFinite(layout.stageW) && layout.stageW >= 300);
    assert.ok(Number.isFinite(layout.stageH) && layout.stageH >= 240);
    assert.ok(layout.ambientHexes.length > 0, `Expected ambient honeycomb tiles at width=${width}`);

    // Ambient cells never collide with (0,0) or active cells
    const activeKeys = new Set(["0,0", ...layout.cells.map((c) => `${c.q},${c.r}`)]);
    for (const ah of layout.ambientHexes) {
      assert.equal(activeKeys.has(ah.key), false, `Ambient hex ${ah.key} collided with active cell`);
    }

    // No two bees in the same cell may have overlapping label boxes
    for (const pc of layout.cells) {
      const cellBees = [...layout.bees.values()].filter((b) => b.cellId === pc.cell.id);
      for (let i = 0; i < cellBees.length; i += 1) {
        const a = cellBees[i]!;
        assert.ok(
          Math.abs(a.y - pc.cy) < HEX_K * layout.R,
          `Bee ${a.member.name} vertically outside cell at width=${width}`,
        );
        for (let j = i + 1; j < cellBees.length; j += 1) {
          const b = cellBees[j]!;
          if (Math.abs(a.y - b.y) < 26 && a.showLabel && b.showLabel) {
            const aRight = a.x + a.maxLabelWidth / 2;
            const bLeft = b.x - b.maxLabelWidth / 2;
            const bRight = b.x + b.maxLabelWidth / 2;
            const aLeft = a.x - a.maxLabelWidth / 2;
            const separated = aRight + 2 <= bLeft || bRight + 2 <= aLeft;
            assert.ok(
              separated,
              `Label collision between ${a.member.name} and ${b.member.name} at width=${width}`,
            );
          }
        }
      }

      // Every title line fits within the exact hexagon chord width at its Y coordinate
      pc.titleLines.forEach((line, lIdx) => {
        const y = pc.titleStartY + lIdx * pc.titleLineHeight;
        const chord = hexChordWidth(layout.R, y - pc.cy);
        assert.ok(
          estimateTextWidthPx(line, pc.titleFontSize) <= chord - 12,
          `Title line "${line}" too wide for hex chord (${chord.toFixed(1)}px) at width=${width}`,
        );
      });
    }
  }

  // On wide desktop (1280px), none of the 3 real thread titles should need truncation
  const wide = computeHiveLayout({
    cells,
    coordinator: snap.members[0]!,
    containerWidth: 1280,
    zoomScale: 1,
  });
  for (const pc of wide.cells) {
    const joined = pc.titleLines.join(" ");
    assert.equal(joined.includes("…"), false, `Unexpected ellipsis on wide layout: "${joined}"`);
  }
});

test("crowded groups (>5 bees) split into adjacent glued companion cells with ALL bees visible and zero +N hiding", () => {
  const workers = [
    makeMember("done-1", { killed: true }),
    makeMember("done-2", { killed: true }),
    makeMember("done-3", { killed: true }),
    makeMember("done-4", { killed: true }),
    makeMember("done-5", { killed: true }),
    makeMember("done-6", { killed: true }),
    makeMember("done-7", { killed: true }),
    makeMember("active-worker", { turnEnded: false, activity: "Fixing 429 storm" }),
    makeMember("waiting-worker", { turnEnded: true }),
    makeMember("errored-worker", { turnEnded: false, lastError: "Quota exceeded" }),
  ];
  const snap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("efd8eb3d-9648-4918-9f6c-d91ef1ad9f5b"),
    exists: true,
    members: [makeMember("coordinator"), ...workers],
    plan: {
      goalTitle: "Big swarm",
      goalLine: null,
      tasks: {},
      threads: [{ id: "t1", title: "Crowded chamber", goal: null, tasks: workers.map((w) => w.name) }],
    },
  };

  const cells = buildHiveCells(snap);
  assert.equal(cells.length, 2);
  assert.equal(cells[0]!.groupId, "t1");
  assert.equal(cells[1]!.groupId, "t1");
  assert.equal(cells[0]!.groupPartCount, 2);
  assert.equal(cells[0]!.title, "Crowded chamber");
  assert.equal(cells[1]!.title, "Crowded chamber");
  assert.ok(cells[0]!.groupAccent && cells[0]!.groupAccent === cells[1]!.groupAccent);
  assert.equal(cells[0]!.tone, "bad");
  assert.ok(cells.every((c) => c.bees.length <= MAX_BEES_PER_CELL));

  const layout = computeHiveLayout({
    cells,
    coordinator: snap.members[0]!,
    containerWidth: 1100,
    zoomScale: 1,
  });
  // Both glued cells must be directly adjacent (axial distance === 1) with a bridge
  assert.equal(axialDistance(layout.cells[0]!.q, layout.cells[0]!.r, layout.cells[1]!.q, layout.cells[1]!.r), 1);
  assert.equal(layout.groupBridges.length, 1);
  // Every single bee is rendered visibly, zero +N overflow pill!
  for (const pc of layout.cells) {
    assert.equal(pc.overflowPill, null);
  }
  for (const w of workers) {
    assert.equal(layout.bees.has(w.name), true, `Expected bee ${w.name} to be visible`);
  }
});

test("workstream owners resolve into threads, links detect @mentions and waiting-on, and empty swarms stay safe", () => {
  const snap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("39f3d431-154c-4e41-adb9-72f37fe5f737"),
    exists: true,
    members: [
      makeMember("coordinator", { turnEnded: true }),
      makeMember("alice", { turnEnded: true }),
      makeMember("bob", { turnEnded: false, activity: "Running tests" }),
    ],
    plan: {
      goalTitle: "Verify workstreams",
      goalLine: null,
      tasks: { alice: "Build API" },
      threads: [{ id: "t1", title: "Backend", goal: null, tasks: ["ws-api"] }],
    },
    workstreams: [
      { id: "ws-api", title: "API", owners: ["alice"], state: "active", note: null },
    ],
    messages: [
      { seq: 1, agent: "coordinator", text: "@bob please run tests", time: "2026-12-07 10:00:00", kind: "brief", channel: null },
      { seq: 2, agent: "alice", text: "@coordinator can you confirm the schema?", time: "2026-12-07 10:01:00", kind: null, channel: null },
    ],
  };

  const cells = buildHiveCells(snap);
  const backendCell = cells.find((c) => c.id === "t1");
  assert.ok(backendCell);
  assert.deepEqual(backendCell.bees.map((b) => b.name), ["alice"]);

  const layout = computeHiveLayout({
    cells,
    coordinator: snap.members[0]!,
    containerWidth: 800,
    zoomScale: 1,
  });
  const links = computeHiveLinks(snap, layout.bees);
  assert.ok(links.filter((l) => l.kind === "beam").length <= 3);
  assert.ok(links.some((l) => l.kind === "beam" && l.from === "alice" && l.to === "coordinator"));
  // Undirected pair dedup: alice<->coordinator already has a beam, so no duplicate wait link is emitted
  assert.equal(
    links.filter((l) => [l.from, l.to].sort().join("<->") === "alice<->coordinator").length,
    1,
  );

  // When alice's unanswered ask falls outside recent beams, the waiting-on arc is emitted cleanly
  const fillerMsgs = Array.from({ length: 18 }, (_, idx) => ({
    seq: idx + 3,
    agent: "bob",
    text: `progress update ${idx + 1}`,
    time: "2026-12-07 10:02:00",
    kind: null,
    channel: null,
  }));
  const waitSnap: SwarmBoardSnapshot = {
    ...snap,
    messages: [...snap.messages, ...fillerMsgs],
  };
  const waitLinks = computeHiveLinks(waitSnap, layout.bees);
  assert.ok(waitLinks.some((l) => l.kind === "wait" && l.from === "alice" && l.to === "coordinator"));

  const digests = buildMemberDigests(snap);
  assert.equal(digests.get("alice")?.postCount, 1);
  assert.equal(digests.get("alice")?.summary, "Build API");

  // Empty swarm (0 workers, no coordinator, narrow container)
  const emptyLayout = computeHiveLayout({
    cells: [],
    coordinator: null,
    containerWidth: 280,
    zoomScale: 1,
  });
  assert.equal(emptyLayout.cells.length, 0);
  assert.equal(emptyLayout.bees.size, 0);
  assert.ok(Number.isFinite(emptyLayout.ox) && Number.isFinite(emptyLayout.oy));
});


test("numbered worker pools (researcher-1..3) group into one cell with or without plan.json and support @prefix links", () => {
  const members = [
    makeMember("coordinator", { turnEnded: false }),
    makeMember("researcher-1", { turnEnded: false }),
    makeMember("researcher-2", { turnEnded: false }),
    makeMember("researcher-3", { turnEnded: true }),
    makeMember("verifier", { turnEnded: true }),
  ];

  // Case 1: plan.json references the group prefix "researcher"
  const withPlan: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("3734f300-5300-44a0-b8ea-61d32cef1369"),
    exists: true,
    members,
    plan: {
      goalTitle: "Parallel research",
      goalLine: "Three researchers inspect sources in parallel.",
      tasks: { researcher: "Deep dive", verifier: "Audit findings" },
      threads: [
        { id: "t-res", title: "Deep Research", goal: "Check primary docs", tasks: ["researcher"] },
        { id: "t-ver", title: "Verification", goal: null, tasks: ["verifier"] },
      ],
    },
    messages: [
      { seq: 1, agent: "coordinator", text: "@researcher compare all three APIs", time: "2026-12-07 12:00:00", kind: "brief", channel: null },
    ],
  };

  const planCells = buildHiveCells(withPlan);
  assert.equal(planCells.length, 2);
  const resCell = planCells.find((c) => c.id === "t-res");
  assert.ok(resCell);
  assert.deepEqual(
    resCell.bees.map((b) => b.name).sort(),
    ["researcher-1", "researcher-2", "researcher-3"],
  );

  const layout = computeHiveLayout({
    cells: planCells,
    coordinator: members[0]!,
    containerWidth: 900,
    zoomScale: 1,
  });
  const links = computeHiveLinks(withPlan, layout.bees);
  assert.ok(links.some((l) => l.from === "coordinator" && l.to.startsWith("researcher-")));

  // Case 2: without plan.json, researcher-1..3 auto-group into a shared Researcher pool cell
  const noPlan: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("3734f300-5300-44a0-b8ea-61d32cef1369"),
    exists: true,
    members,
    plan: null,
  };
  const autoCells = buildHiveCells(noPlan);
  const poolCell = autoCells.find((c) => c.id === "_pool_researcher");
  assert.ok(poolCell, "Expected researcher-1..3 to auto-group into _pool_researcher");
  assert.equal(poolCell.bees.length, 3);
});

test("large swarms (12 and 30 cells, up to 60 workers) scale smoothly and zoom all the way to readable full mode", () => {
  for (const cellCount of [12, 30]) {
    const members: SwarmMember[] = [makeMember("coordinator", { turnEnded: false })];
    const threads = [];
    for (let i = 1; i <= cellCount; i += 1) {
      const a = `worker-${i}-a`;
      const b = `worker-${i}-b`;
      members.push(makeMember(a, { turnEnded: i % 3 !== 0 }));
      members.push(makeMember(b, { killed: i % 2 === 0 }));
      threads.push({
        id: `t-${i}`,
        title: `Workstream Module ${i}`,
        goal: `Deliver slice ${i}`,
        tasks: [a, b],
      });
    }

    const snap: SwarmBoardSnapshot = {
      ...emptySwarmBoardSnapshot("39f3d431-154c-4e41-adb9-72f37fe5f737"),
      exists: true,
      members,
      plan: { goalTitle: "Mega Swarm", goalLine: null, tasks: {}, threads },
    };

    const cells = buildHiveCells(snap);
    assert.equal(cells.length, cellCount);

    for (const width of [360, 640, 1280]) {
      const fit = computeHiveLayout({
        cells,
        coordinator: members[0]!,
        containerWidth: width,
        zoomScale: 1,
      });
      assert.ok(fit.R >= 20, `R shrunk below safe floor at cells=${cellCount}, width=${width}`);
      assert.ok(fit.zmax >= 1.85);
      const queenAtFit = fit.bees.get("coordinator");
      assert.ok(queenAtFit);
      if (fit.R < 42) {
        assert.equal(queenAtFit.size, "queen-xs");
      }

      // Zooming to zmax MUST reach readable "full" mode with zero bee-label collisions and titles inside chords
      const zoomed = computeHiveLayout({
        cells,
        coordinator: members[0]!,
        containerWidth: width,
        zoomScale: fit.zmax,
      });
      assert.equal(zoomed.mode, "full", `Zooming to zmax must reach full mode for cells=${cellCount}, width=${width}`);
      assert.equal(zoomed.bees.get("coordinator")?.size, "queen");

      for (const pc of zoomed.cells) {
        const cellBees = [...zoomed.bees.values()].filter((b) => b.cellId === pc.cell.id);
        for (let i = 0; i < cellBees.length; i += 1) {
          for (let j = i + 1; j < cellBees.length; j += 1) {
            const a = cellBees[i]!;
            const b = cellBees[j]!;
            if (Math.abs(a.y - b.y) < 24 && a.showLabel && b.showLabel) {
              const sep =
                a.x + a.maxLabelWidth / 2 + 2 <= b.x - b.maxLabelWidth / 2 ||
                b.x + b.maxLabelWidth / 2 + 2 <= a.x - a.maxLabelWidth / 2;
              assert.ok(sep, `Label overlap in zoomed mega swarm cell ${pc.cell.id}`);
            }
          }
        }
        pc.titleLines.forEach((line, lIdx) => {
          const y = pc.titleStartY + lIdx * pc.titleLineHeight;
          const chord = hexChordWidth(zoomed.R, y - pc.cy);
          assert.ok(
            estimateTextWidthPx(line, pc.titleFontSize) <= chord - 12,
            `Title "${line}" overflowed zoomed chord ${chord}`,
          );
        });
      }
    }
  }
});

test("12-bee pool splits evenly into 3 adjacent glued cells (4+4+4) with every bee visible and zero label overlap", () => {
  const workers = Array.from({ length: 12 }, (_, idx) =>
    makeMember(`researcher-${idx + 1}`, { turnEnded: idx >= 4, killed: idx >= 8 }),
  );
  const snap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("3734f300-5300-44a0-b8ea-61d32cef1369"),
    exists: true,
    members: [makeMember("coordinator", { turnEnded: false }), ...workers],
    plan: null,
  };
  const cells = buildHiveCells(snap);
  assert.equal(cells.length, 3);
  assert.deepEqual(
    cells.map((c) => c.bees.length),
    [4, 4, 4],
  );
  assert.ok(cells.every((c) => c.groupId === "_pool_researcher" && c.groupPartCount === 3));

  const layout = computeHiveLayout({
    cells,
    coordinator: snap.members[0]!,
    containerWidth: 1280,
    zoomScale: 1,
  });
  assert.ok(layout.groupBridges.length >= 2, "Expected connected glued bridges across all 3 cells");
  for (const pc of layout.cells) {
    assert.equal(pc.overflowPill, null);
  }
  for (const w of workers) {
    assert.equal(layout.bees.has(w.name), true, `Expected ${w.name} to be rendered`);
  }
});

test("relative honey fill reflects actual workload contrast across hive chambers (0 empty -> 7 brimming)", () => {
  const snap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("39f3d431-154c-4e41-adb9-72f37fe5f737"),
    exists: true,
    members: [
      makeMember("coordinator", { steps: 200, toolCalls: 90 }),
      makeMember("heavy-bee", {
        killed: true,
        steps: 180,
        toolCalls: 110,
        inputTokens: 450_000,
        outputTokens: 78_000,
      }),
      makeMember("light-bee", {
        turnEnded: true,
        steps: 10,
        toolCalls: 6,
        inputTokens: 12_000,
        outputTokens: 1_500,
      }),
      makeMember("idle-bee", {
        turnEnded: true,
        steps: 0,
        toolCalls: 0,
        inputTokens: 0,
        outputTokens: 0,
      }),
    ],
    plan: {
      goalTitle: "Honey contrast test",
      goalLine: null,
      tasks: {},
      threads: [
        { id: "heavy", title: "Heavy Work", goal: null, tasks: ["heavy-bee"] },
        { id: "light", title: "Light Work", goal: null, tasks: ["light-bee"] },
        { id: "empty", title: "Fresh Chamber", goal: null, tasks: ["idle-bee"] },
      ],
    },
    messages: [
      { seq: 1, agent: "heavy-bee", text: "@coordinator [done] Completed full migration", time: "2026-12-07 13:05:00", kind: null, channel: null },
      { seq: 2, agent: "heavy-bee", text: "@light-bee handoff notes ready", time: "2026-12-07 13:06:00", kind: null, channel: null },
    ],
  };

  const cells = buildHiveCells(snap);
  const heavy = cells.find((c) => c.id === "heavy")!;
  const light = cells.find((c) => c.id === "light")!;
  const empty = cells.find((c) => c.id === "empty")!;

  assert.equal(empty.honey.level, 0);
  assert.equal(empty.honey.ratio, 0);
  assert.ok(heavy.honey.level >= 6, `Expected heavy cell honey level >= 6, got ${heavy.honey.level}`);
  assert.ok(light.honey.level >= 1 && light.honey.level < heavy.honey.level, `Expected light honey (${light.honey.level}) strictly between 1 and heavy (${heavy.honey.level})`);
  assert.ok(heavy.honey.sharePct > light.honey.sharePct);
});

test("computeHiveLinks marks ONLY live active communication active=true and keeps historical/finished links inactive", () => {
  const nowMs = Date.parse("2026-12-07T18:00:00Z");

  // Case 1: Active live exchange (20s ago) + live working dispatch
  const liveMembers = [
    makeMember("coordinator", { turnEnded: false }),
    makeMember("builder", { turnEnded: false }),
    makeMember("verifier", { turnEnded: true }),
  ];
  const liveSnap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("39f3d431-154c-4e41-adb9-72f37fe5f737"),
    exists: true,
    generatedAtMs: nowMs,
    members: liveMembers,
    plan: {
      goalTitle: "Live links",
      goalLine: null,
      tasks: {},
      threads: [
        { id: "t1", title: "Build", goal: null, tasks: ["builder"] },
        { id: "t2", title: "Verify", goal: null, tasks: ["verifier"] },
      ],
    },
    messages: [
      { seq: 1, agent: "coordinator", text: "@builder implement feature", time: null, timeMs: nowMs - 120_000, kind: "brief", channel: null },
      { seq: 2, agent: "builder", text: "@verifier check this diff", time: null, timeMs: nowMs - 20_000, kind: null, channel: null },
      { seq: 3, agent: "verifier", text: "@coordinator old note", time: null, timeMs: nowMs - 30 * 60_000, kind: null, channel: null },
    ],
  };

  const liveLayout = computeHiveLayout({
    cells: buildHiveCells(liveSnap),
    coordinator: liveMembers[0]!,
    containerWidth: 960,
    zoomScale: 1,
  });
  const liveLinks = computeHiveLinks(liveSnap, liveLayout.bees, nowMs);
  assert.equal(liveLinks.find((l) => l.from === "coordinator" && l.to === "builder")?.active, true);
  assert.equal(liveLinks.find((l) => l.from === "builder" && l.to === "verifier")?.active, true);
  assert.equal(liveLinks.find((l) => l.from === "verifier" && l.to === "coordinator")?.active, false);

  // Case 2: Finished swarm (workers killed, old messages) -> ZERO active links
  const deadMembers = [
    makeMember("coordinator", { turnEnded: true }),
    makeMember("builder", { killed: true }),
    makeMember("verifier", { killed: true }),
  ];
  const deadSnap: SwarmBoardSnapshot = {
    ...liveSnap,
    members: deadMembers,
    messages: [
      { seq: 1, agent: "coordinator", text: "@builder implement feature", time: null, timeMs: nowMs - 20 * 60_000, kind: "brief", channel: null },
      { seq: 2, agent: "builder", text: "@coordinator [done] finished", time: null, timeMs: nowMs - 10 * 60_000, kind: null, channel: null },
    ],
  };
  const deadLayout = computeHiveLayout({
    cells: buildHiveCells(deadSnap),
    coordinator: deadMembers[0]!,
    containerWidth: 960,
    zoomScale: 1,
  });
  const deadLinks = computeHiveLinks(deadSnap, deadLayout.bees, nowMs);
  assert.equal(deadLinks.some((l) => l.active), false, "Finished swarm must have zero active animated links");
});


test("computeHiveLinks classifies dispatch briefs, [done] returns, and peer handoffs accurately", () => {
  const members = [
    makeMember("coordinator", { turnEnded: false }),
    makeMember("builder", { turnEnded: false }),
    makeMember("verifier", { turnEnded: false }),
  ];
  const snap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("39f3d431-154c-4e41-adb9-72f37fe5f737"),
    exists: true,
    members,
    plan: {
      goalTitle: "Ship feature",
      goalLine: null,
      tasks: { builder: "Code", verifier: "Verify" },
      threads: [
        { id: "t1", title: "Build", goal: null, tasks: ["builder"] },
        { id: "t2", title: "Verify", goal: null, tasks: ["verifier"] },
      ],
    },
    messages: [
      { seq: 1, agent: "coordinator", text: "@builder implement parser", time: "2026-12-07 13:00:00", kind: "brief", channel: null },
      { seq: 2, agent: "builder", text: "@verifier please check parser diff", time: "2026-12-07 13:02:00", kind: null, channel: null },
      { seq: 3, agent: "verifier", text: "@coordinator [done] All tests green", time: "2026-12-07 13:05:00", kind: null, channel: null },
    ],
  };

  const cells = buildHiveCells(snap);
  const layout = computeHiveLayout({
    cells,
    coordinator: members[0]!,
    containerWidth: 960,
    zoomScale: 1,
  });
  const links = computeHiveLinks(snap, layout.bees);
  const dispatch = links.find((l) => l.from === "coordinator" && l.to === "builder");
  const handoff = links.find((l) => l.from === "builder" && l.to === "verifier");
  const done = links.find((l) => l.from === "verifier" && l.to === "coordinator");

  assert.equal(dispatch?.intent, "dispatch");
  assert.equal(dispatch?.label, "brief");
  assert.equal(handoff?.intent, "handoff");
  assert.equal(done?.intent, "done");
  assert.equal(done?.label, "done ✓");
});


test("computeSwarmActiveSummary distinguishes live swarms from finished swarms where only coordinator/monitor remain", () => {
  const activeWithWorker = computeSwarmActiveSummary(
    [
      makeMember("coordinator", { turnEnded: true }),
      makeMember("monitor", { role: "monitor", turnEnded: true }),
      makeMember("researcher-1", { turnEnded: false }),
      makeMember("verifier", { killed: true }),
    ],
    "Live Swarm",
    "2026-12-07T15:00:00Z",
  );
  assert.equal(activeWithWorker.exists, true);
  assert.equal(activeWithWorker.active, true);
  assert.equal(activeWithWorker.workingCount, 1);

  const finishedOnlyObservers = computeSwarmActiveSummary(
    [
      makeMember("coordinator", { turnEnded: true }),
      makeMember("monitor", { role: "monitor", turnEnded: true }),
      makeMember("researcher-1", { killed: true }),
      makeMember("verifier", { killed: true }),
    ],
    "Finished Swarm",
    "2026-12-07T14:00:00Z",
  );
  assert.equal(finishedOnlyObservers.exists, true);
  assert.equal(finishedOnlyObservers.active, false);

  const coordStillWorking = computeSwarmActiveSummary(
    [
      makeMember("coordinator", { turnEnded: false }),
      makeMember("researcher-1", { killed: true }),
    ],
    "Wrapping Up",
    "2026-12-07T15:30:00Z",
  );
  assert.equal(coordStillWorking.active, true);
  assert.equal(coordStillWorking.workingCount, 1);
});


test("resolveBeeState, formatBeeStatusText, beePriorityRank, and cellTone distinguish thinking vs working vs waiting vs stopped", () => {
  const errored = makeMember("err-bee", { turnEnded: false, lastError: "Quota exceeded" });
  const workingTool = makeMember("work-tool", { turnEnded: false, activityKind: "tool" });
  const workingNull = makeMember("work-null", { turnEnded: false, activityKind: null });
  const workingFallback = makeMember("work-fallback", {
    turnEnded: undefined,
    phase: "RUNNING",
    wakeMode: "working",
  });
  const thinking = makeMember("think-bee", { turnEnded: false, activityKind: "thinking" });
  const waiting = makeMember("wait-bee", { turnEnded: true, activityKind: "thinking" });
  const stoppedKilled = makeMember("stop-killed", { killed: true, turnEnded: false, activityKind: "thinking" });
  const stoppedPhase = makeMember("stop-phase", { phase: "KILLED", killed: false, turnEnded: false });

  assert.equal(resolveBeeState(workingTool), "working");
  assert.equal(resolveBeeState(workingNull), "working");
  assert.equal(resolveBeeState(workingFallback), "working");
  assert.equal(resolveBeeState(thinking), "thinking");
  assert.equal(resolveBeeState(waiting), "waiting");
  assert.equal(resolveBeeState(stoppedKilled), "stopped");
  assert.equal(resolveBeeState(stoppedPhase), "stopped");

  assert.equal(formatBeeStatusText(errored), "error");
  assert.equal(formatBeeStatusText(workingTool), "working");
  assert.equal(formatBeeStatusText(thinking), "thinking");
  assert.equal(formatBeeStatusText(waiting), "waiting (@mention)");
  assert.equal(formatBeeStatusText(stoppedKilled), "done");

  assert.equal(beePriorityRank(errored), 0);
  assert.equal(beePriorityRank(workingTool), 1);
  assert.equal(beePriorityRank(thinking), 2);
  assert.equal(beePriorityRank(waiting), 3);
  assert.equal(beePriorityRank(stoppedKilled), 4);

  const thinkingSnap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("39f3d431-154c-4e41-adb9-72f37fe5f737"),
    exists: true,
    members: [makeMember("coordinator"), thinking],
    plan: {
      goalTitle: "Think test",
      goalLine: null,
      tasks: {},
      threads: [{ id: "t1", title: "Analysis", goal: null, tasks: ["think-bee"] }],
    },
  };
  const cells = buildHiveCells(thinkingSnap);
  assert.equal(cells[0]?.tone, "busy");

  // Planless solo thinking bee must not be dropped from status buckets
  const soloThinkingSnap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("39f3d431-154c-4e41-adb9-72f37fe5f737"),
    exists: true,
    members: [makeMember("coordinator"), thinking],
    plan: null,
  };
  const soloCells = buildHiveCells(soloThinkingSnap);
  assert.equal(soloCells.length, 1);
  assert.equal(soloCells[0]?.id, "_working");
  assert.equal(soloCells[0]?.tone, "busy");
});

test("semantic cell colors classify queen, verify, research, build, design, watch, and general fallback deterministically", () => {
  assert.deepEqual(classifyCellRole("Queen", [makeMember("coordinator")]), {
    category: "queen",
    accent: "#F5B83D",
  });

  const members = [
    makeMember("coordinator", { turnEnded: false }),
    makeMember("verifier", { turnEnded: true }),
    makeMember("researcher-1", { turnEnded: false }),
    makeMember("researcher-2", { turnEnded: true }),
    makeMember("builder", { turnEnded: false }),
    makeMember("honey-artist", { turnEnded: false }),
    makeMember("writer", { turnEnded: true }),
    makeMember("monitor", { role: "monitor", turnEnded: true }),
    makeMember("alpha", { turnEnded: true }),
  ];

  const snap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("39f3d431-154c-4e41-adb9-72f37fe5f737"),
    exists: true,
    members,
    plan: {
      goalTitle: "Semantic colors",
      goalLine: null,
      tasks: {},
      threads: [
        { id: "t-ver", title: "Verify Suite", goal: null, tasks: ["verifier"] },
        { id: "t-res", title: "Deep Research", goal: null, tasks: ["researcher"] },
        { id: "t-bld", title: "Build Backend", goal: null, tasks: ["builder"] },
        { id: "t-des", title: "UI Polish", goal: null, tasks: ["honey-artist"] },
        { id: "t-cnt", title: "Telegram Content", goal: null, tasks: ["writer"] },
        { id: "t-gen", title: "Alpha Slice", goal: null, tasks: ["alpha"] },
      ],
    },
  };

  const cells = buildHiveCells(snap);
  const byId = new Map(cells.map((c) => [c.id, c]));

  assert.equal(byId.get("t-ver")?.cellCategory, "verify");
  assert.equal(byId.get("t-ver")?.cellAccent, "#34D399");

  assert.equal(byId.get("t-res")?.cellCategory, "research");
  assert.equal(byId.get("t-res")?.cellAccent, "#38BDF8");

  assert.equal(byId.get("t-bld")?.cellCategory, "build");
  assert.equal(byId.get("t-bld")?.cellAccent, "#FB923C");

  assert.equal(byId.get("t-des")?.cellCategory, "design");
  assert.equal(byId.get("t-des")?.cellAccent, "#C084FC");

  assert.equal(byId.get("t-cnt")?.cellCategory, "design");
  assert.equal(byId.get("t-cnt")?.cellAccent, "#C084FC");

  const monitorCell = cells.find((c) => c.bees.some((b) => b.name === "monitor"));
  assert.equal(monitorCell?.cellCategory, "watch");
  assert.equal(monitorCell?.cellAccent, "#94A3B8");

  const generalCell = byId.get("t-gen");
  assert.equal(generalCell?.cellCategory, "general");
  assert.ok(
    ["#FB7185", "#2DD4BF", "#818CF8", "#A3E635"].includes(generalCell?.cellAccent ?? ""),
    `Unexpected general fallback accent: ${generalCell?.cellAccent}`,
  );
  assert.equal(
    generalCell?.cellAccent,
    classifyCellRole("Alpha Slice", [makeMember("alpha")], "t-gen").accent,
  );

  // Glued multi-cell groups must inherit cellAccent for groupAccent and bridges
  const bigResearch = Array.from({ length: 7 }, (_, i) => makeMember(`researcher-${i + 1}`));
  const gluedSnap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("39f3d431-154c-4e41-adb9-72f37fe5f737"),
    exists: true,
    members: [makeMember("coordinator"), ...bigResearch],
    plan: null,
  };
  const gluedCells = buildHiveCells(gluedSnap);
  assert.equal(gluedCells.length, 2);
  assert.equal(gluedCells[0]?.cellCategory, "research");
  assert.equal(gluedCells[0]?.cellAccent, "#38BDF8");
  assert.equal(gluedCells[0]?.groupAccent, "#38BDF8");
  assert.equal(gluedCells[1]?.groupAccent, "#38BDF8");
  const gluedLayout = computeHiveLayout({
    cells: gluedCells,
    coordinator: gluedSnap.members[0]!,
    containerWidth: 1100,
    zoomScale: 1,
  });
  assert.equal(gluedLayout.groupBridges[0]?.accent, "#38BDF8");
});

test("computeHiveLinks enforces strict undirected pair dedup, most-recent direction, and sender fromColor", () => {
  const nowMs = Date.parse("2026-12-07T18:30:00Z");
  const members = [
    makeMember("coordinator", { turnEnded: false, activityKind: "thinking" }),
    makeMember("builder", { turnEnded: true }),
    makeMember("verifier", { turnEnded: false, activityKind: "thinking" }),
    makeMember("researcher", { turnEnded: true }),
  ];

  const snap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("39f3d431-154c-4e41-adb9-72f37fe5f737"),
    exists: true,
    generatedAtMs: nowMs,
    members,
    plan: {
      goalTitle: "Directional links",
      goalLine: null,
      tasks: {},
      threads: [
        { id: "t-bld", title: "Build", goal: null, tasks: ["builder"] },
        { id: "t-ver", title: "Verify", goal: null, tasks: ["verifier"] },
        { id: "t-res", title: "Research", goal: null, tasks: ["researcher"] },
      ],
    },
    messages: [
      { seq: 1, agent: "coordinator", text: "@builder implement feature", time: null, timeMs: nowMs - 240_000, kind: "brief", channel: null },
      { seq: 2, agent: "coordinator", text: "@verifier audit diff", time: null, timeMs: nowMs - 120_000, kind: "brief", channel: null },
      { seq: 3, agent: "builder", text: "@verifier please check build", time: null, timeMs: nowMs - 110_000, kind: null, channel: null },
      { seq: 4, agent: "verifier", text: "@builder looks good, ship it", time: null, timeMs: nowMs - 40_000, kind: null, channel: null },
      { seq: 5, agent: "builder", text: "@coordinator [done] Feature complete", time: null, timeMs: nowMs - 120_000, kind: null, channel: null },
    ],
  };

  const cells = buildHiveCells(snap);
  const layout = computeHiveLayout({
    cells,
    coordinator: members[0]!,
    containerWidth: 960,
    zoomScale: 1,
  });
  const links = computeHiveLinks(snap, layout.bees, nowMs);

  // Strictly at most 1 link per undirected pair across all links
  const seenPairs = new Set<string>();
  for (const lnk of links) {
    const key = [lnk.from, lnk.to].sort().join("<->");
    assert.equal(seenPairs.has(key), false, `Duplicate undirected link pair detected: ${key}`);
    seenPairs.add(key);
  }

  // builder replied @coordinator [done] -> ONLY builder -> coordinator exists, NEVER coordinator -> builder
  const bldCoord = links.filter((l) => [l.from, l.to].sort().join("<->") === "builder<->coordinator");
  assert.equal(bldCoord.length, 1);
  assert.equal(bldCoord[0]?.from, "builder");
  assert.equal(bldCoord[0]?.to, "coordinator");
  assert.equal(bldCoord[0]?.intent, "done");
  assert.equal(bldCoord[0]?.fromColor, "#FB923C");
  // Coordinator is actively thinking on this done report within 180s
  assert.equal(bldCoord[0]?.active, true);

  // verifier replied after builder -> ONLY verifier -> builder exists, colored Emerald
  const bldVer = links.filter((l) => [l.from, l.to].sort().join("<->") === "builder<->verifier");
  assert.equal(bldVer.length, 1);
  assert.equal(bldVer[0]?.from, "verifier");
  assert.equal(bldVer[0]?.to, "builder");
  assert.equal(bldVer[0]?.fromColor, "#34D399");
  assert.equal(bldVer[0]?.active, true);

  // coordinator -> verifier brief is active while verifier is thinking, colored Coordinator Royal Gold
  const coordVer = links.find((l) => l.from === "coordinator" && l.to === "verifier");
  assert.ok(coordVer);
  assert.equal(coordVer.fromColor, "#FCD34D");
  assert.equal(coordVer.active, true);
});

test("computeHiveLayout keeps all ambientHexes empty open raw wax (honeyFill === 0) and casts spill light onto adjacent neighbors", () => {
  const members = [
    makeMember("coordinator", { turnEnded: false }),
    makeMember("builder", { turnEnded: false, steps: 120, toolCalls: 80 }),
    makeMember("verifier", { turnEnded: true, steps: 90, toolCalls: 50 }),
  ];
  const snap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("39f3d431-154c-4e41-adb9-72f37fe5f737"),
    exists: true,
    members,
    plan: {
      goalTitle: "Ambient wax test",
      goalLine: null,
      tasks: {},
      threads: [
        { id: "t1", title: "Build", goal: null, tasks: ["builder"] },
        { id: "t2", title: "Verify", goal: null, tasks: ["verifier"] },
      ],
    },
  };
  const cells = buildHiveCells(snap);
  for (const width of [360, 720, 1280]) {
    const layout = computeHiveLayout({
      cells,
      coordinator: members[0]!,
      containerWidth: width,
      zoomScale: 1,
    });
    assert.ok(layout.ambientHexes.length > 0);
    let maxAdjacentGlow = 0;
    let minDistantGlow = 1;
    let litEdgeCount = 0;
    for (const hex of layout.ambientHexes) {
      assert.equal(hex.honeyFill, 0, `Ambient hex ${hex.key} must have honeyFill === 0`);
      if (hex.litEdges.length > 0) {
        litEdgeCount += hex.litEdges.length;
        if (hex.litGlow > maxAdjacentGlow) maxAdjacentGlow = hex.litGlow;
      } else if (hex.litGlow < minDistantGlow) {
        minDistantGlow = hex.litGlow;
      }
    }
    assert.ok(litEdgeCount > 0, `Expected adjacent ambient hexes to receive facing lit edges at width=${width}`);
    assert.ok(
      maxAdjacentGlow > minDistantGlow,
      `Expected adjacent ambient glow (${maxAdjacentGlow}) > distant glow (${minDistantGlow})`,
    );
  }
});

test("hive prioritizes horizontal growth over vertical stacking and scales down cleanly for narrow panels", () => {
  for (const count of [6, 8, 12]) {
    const members: SwarmMember[] = [makeMember("coordinator", { turnEnded: false })];
    const threads = [];
    for (let i = 1; i <= count; i += 1) {
      const name = `agent-${i}`;
      members.push(makeMember(name, { turnEnded: i % 2 === 0 }));
      threads.push({ id: `t-${i}`, title: `Slice ${i}`, goal: null, tasks: [name] });
    }
    const snap: SwarmBoardSnapshot = {
      ...emptySwarmBoardSnapshot("39f3d431-154c-4e41-adb9-72f37fe5f737"),
      exists: true,
      members,
      plan: { goalTitle: "Horizontal Hive", goalLine: null, tasks: {}, threads },
    };
    const cells = buildHiveCells(snap);
    const wide = computeHiveLayout({ cells, coordinator: members[0]!, containerWidth: 900, zoomScale: 1 });
    const xs = [wide.ox, ...wide.cells.map((c) => c.cx)];
    const ys = [wide.oy, ...wide.cells.map((c) => c.cy)];
    const widthSpan = Math.max(...xs) - Math.min(...xs);
    const heightSpan = Math.max(...ys) - Math.min(...ys);
    assert.ok(
      widthSpan > heightSpan,
      `Expected horizontal spread (${widthSpan.toFixed(1)}) > vertical spread (${heightSpan.toFixed(1)}) for ${count} cells`,
    );

    const narrow = computeHiveLayout({ cells, coordinator: members[0]!, containerWidth: 260, zoomScale: 1 });
    assert.ok(narrow.stageW <= 260 + 40, `Expected narrow stageW (${narrow.stageW}) to adapt cleanly to 260px panel`);
  }
});

test("buildBoardTickets pairs briefs/tasks with worker replies into unified tickets and leaves broadcasts standalone", () => {
  const members = [
    makeMember("coordinator", { turnEnded: false }),
    makeMember("rate-fixer", { turnEnded: true }),
    makeMember("verifier", { turnEnded: false }),
  ];
  const messages = [
    { seq: 1, agent: "coordinator", text: "@rate-fixer Fix the 429 retry backoff and cap concurrency.", time: "2026-12-07 18:00:00", kind: "brief", channel: null },
    { seq: 2, agent: "coordinator", text: "@verifier Audit the rate limiter diff once ready.", time: "2026-12-07 18:00:10", kind: "brief", channel: null },
    { seq: 3, agent: "rate-fixer", text: "@coordinator [done] Fixed retry backoff and tested 429 paths.", time: "2026-12-07 18:02:00", kind: null, channel: null },
    { seq: 4, agent: "coordinator", text: "@rate-fixer One more tweak: add jitter to backoff.", time: "2026-12-07 18:03:00", kind: null, channel: null },
    { seq: 5, agent: "rate-fixer", text: "@coordinator [done] Added jitter.", time: "2026-12-07 18:04:00", kind: null, channel: null },
    { seq: 6, agent: "coordinator", text: "[done] Swarm complete, all fixes landed.", time: "2026-12-07 18:05:00", kind: null, channel: null },
  ];

  const tickets = buildBoardTickets(messages, members);
  // Strict issuance order (firstSeq): #1 -> #2 -> #4 -> #6
  assert.deepEqual(
    tickets.map((t) => t.firstSeq),
    [1, 2, 4, 6],
  );

  const membersByName = new Map(members.map((m) => [m.name, m]));
  assert.equal(classifyBoardTicketStatus(tickets[0]!, membersByName), "done"); // #1 -> #3 [done]
  assert.equal(classifyBoardTicketStatus(tickets[1]!, membersByName), "active"); // #2 verifier still working
  assert.equal(classifyBoardTicketStatus(tickets[2]!, membersByName), "done"); // #4 -> #5 [done]
  assert.equal(classifyBoardTicketStatus(tickets[3]!, membersByName), "done"); // #6 coordinator [done] summary

  const pendingVer = tickets[1]!;
  assert.equal(pendingVer.targetAgent, "verifier");
  assert.equal(pendingVer.replies.length, 0);

  const round1 = tickets[0]!;
  assert.equal(round1.targetAgent, "rate-fixer");
  assert.deepEqual(round1.replies.map((r) => r.seq), [3]);

  const round2 = tickets[2]!;
  assert.equal(round2.targetAgent, "rate-fixer");
  assert.deepEqual(round2.replies.map((r) => r.seq), [5]);

  const standalone = tickets[3]!;
  assert.equal(standalone.task, null);
  assert.deepEqual(standalone.replies.map((r) => r.seq), [6]);
});

test("5-bee chamber fits all 5 bees comfortably with zero horizontal or vertical overlap across panel widths", () => {
  const fiveBees = Array.from({ length: 5 }, (_, i) =>
    makeMember(`agent-${i + 1}`, { turnEnded: i >= 2 }),
  );
  const snap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("39f3d431-154c-4e41-adb9-72f37fe5f737"),
    exists: true,
    members: [makeMember("coordinator", { turnEnded: false }), ...fiveBees, makeMember("verifier", { turnEnded: true })],
    plan: {
      goalTitle: "Five-bee fit check",
      goalLine: null,
      tasks: {},
      threads: [
        { id: "t-five", title: "Dense Five-Bee Squad", goal: null, tasks: fiveBees.map((b) => b.name) },
        { id: "t-ver", title: "Verify", goal: null, tasks: ["verifier"] },
      ],
    },
  };
  const cells = buildHiveCells(snap);
  assert.equal(cells.length, 2);

  for (const width of [620, 760, 960, 1280]) {
    const layout = computeHiveLayout({ cells, coordinator: snap.members[0]!, containerWidth: width, zoomScale: 1 });
    const pc = layout.cells.find((c) => c.cell.id === "t-five")!;
    assert.equal(pc.overflowPill, null);
    const placed = [...layout.bees.values()].filter((b) => b.cellId === "t-five");
    assert.equal(placed.length, 5);
    for (let i = 0; i < placed.length; i += 1) {
      const a = placed[i]!;
      assert.ok(a.size === "sm" || a.size === "md", `Expected visible sm/md bee size at width=${width}, got ${a.size}`);
      for (let j = i + 1; j < placed.length; j += 1) {
        const b = placed[j]!;
        const sameRow = Math.abs(a.y - b.y) < 12;
        if (sameRow) {
          const aRight = a.x + Math.max(a.maxLabelWidth / 2, 17);
          const bLeft = b.x - Math.max(b.maxLabelWidth / 2, 17);
          const bRight = b.x + Math.max(b.maxLabelWidth / 2, 17);
          const aLeft = a.x - Math.max(a.maxLabelWidth / 2, 17);
          assert.ok(aRight <= bLeft + 2 || bRight <= aLeft + 2, `Horizontal overlap at width=${width}`);
        } else {
          assert.ok(Math.abs(a.y - b.y) >= 34, `Vertical row gap too tight (${Math.abs(a.y - b.y).toFixed(1)}px) at width=${width}`);
        }
      }
    }
  }
});

test("readSwarmBoard detects wake SYSTEM_MESSAGE, RUNNING GENERIC steps, and wakeMode=working", () => {
  const root = mkdtempSync(join(tmpdir(), "swarm-wake-test-"));
  try {
    const convId = "3734f300-5300-44a0-b8ea-61d32cef1369";
    const wakingId = "11111111-2222-4333-8444-555555555551";
    const toolId = "11111111-2222-4333-8444-555555555552";
    const restartedId = "11111111-2222-4333-8444-555555555553";
    const swarmDir = join(root, "brain", convId, ".system_generated", "swarm");
    mkdirSync(swarmDir, { recursive: true });

    const writeTranscript = (id: string, entries: unknown[]) => {
      const logsDir = join(root, "brain", id, ".system_generated", "logs");
      mkdirSync(logsDir, { recursive: true });
      writeFileSync(
        join(logsDir, "transcript.jsonl"),
        entries.map((e) => JSON.stringify(e)).join("\n"),
      );
    };

    writeTranscript(wakingId, [
      { step_index: 0, type: "PLANNER_RESPONSE", status: "DONE", created_at: "2026-12-08T11:46:25Z", tool_calls: [] },
      { step_index: 1, type: "SYSTEM_MESSAGE", status: "DONE", created_at: "2026-12-08T11:47:52Z", content: "[swarm] new board message #43" },
    ]);
    writeTranscript(toolId, [
      { step_index: 0, type: "PLANNER_RESPONSE", status: "DONE", created_at: "2026-12-08T11:48:00Z", tool_calls: [{ name: "run_command" }] },
      { step_index: 1, type: "GENERIC", status: "RUNNING", created_at: "2026-12-08T11:48:01Z" },
    ]);
    writeTranscript(restartedId, [
      { step_index: 0, type: "PLANNER_RESPONSE", status: "DONE", created_at: "2026-12-08T11:46:25Z", tool_calls: [] },
      {
        step_index: 1,
        type: "SYSTEM_MESSAGE",
        status: "DONE",
        created_at: "2026-12-08T11:47:00Z",
        content: "[Notice] All your subagents and background tasks have been stopped due to server restart.",
      },
    ]);

    writeFileSync(join(swarmDir, "swarm.json"), JSON.stringify({ swarm_id: convId }));
    writeFileSync(
      join(swarmDir, "members.json"),
      JSON.stringify({
        title: "Wake test",
        members: {
          coordinator: { role: "coordinator", phase: "RUNNING", wake_mode: "mentions", killed: false, conversation_id: wakingId },
          "tool-worker": { role: "worker", phase: "RUNNING", wake_mode: "working", killed: false, conversation_id: toolId },
          "idle-monitor": { role: "worker", phase: "RUNNING", wake_mode: "mentions", killed: false, conversation_id: restartedId },
        },
      }),
    );

    const snap = readSwarmBoard(convId, { appDataDir: root });
    const coord = snap.members.find((m) => m.name === "coordinator")!;
    const toolWorker = snap.members.find((m) => m.name === "tool-worker")!;
    const idleMonitor = snap.members.find((m) => m.name === "idle-monitor")!;

    assert.equal(coord.turnEnded, false);
    assert.equal(coord.activityKind, "thinking");
    assert.equal(resolveBeeState(coord), "thinking");

    assert.equal(toolWorker.turnEnded, false);
    assert.equal(resolveBeeState(toolWorker), "working");

    assert.equal(idleMonitor.turnEnded, true);
    assert.equal(resolveBeeState(idleMonitor), "waiting");

    // Even with stale turnEnded: true in memory, wakeMode="working" + RUNNING must win
    const summary = computeSwarmActiveSummary(
      [makeMember("worker", { phase: "RUNNING", wakeMode: "working", turnEnded: true })],
      "Wake test",
      null,
    );
    assert.equal(summary.workingCount, 1);
    assert.equal(resolveBeeState(makeMember("worker", { phase: "RUNNING", wakeMode: "working", turnEnded: true })), "working");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("briefs and resume instructions quoting [done] stay active dispatches and waiting monitor briefs classify as note", () => {
  const nowMs = Date.parse("2026-12-08T12:00:00Z");
  const members = [
    makeMember("coordinator", { turnEnded: true }),
    makeMember("media-scout", { phase: "RUNNING", wakeMode: "working", turnEnded: false }),
    makeMember("monitor", { role: "monitor", phase: "RUNNING", wakeMode: "mentions", turnEnded: true }),
  ];
  const messages = [
    {
      seq: 5,
      agent: "coordinator",
      text: "@monitor Load swarm_monitor and watch for stalls.",
      time: "2026-12-07 18:43:01",
      timeMs: Date.parse("2026-12-07T15:43:01Z"),
      kind: "brief",
      channel: null,
    },
    {
      seq: 40,
      agent: "coordinator",
      text: "@media-scout Collect dossier and post `@coordinator [done]` when finished.",
      time: "2026-12-08 14:46:08",
      timeMs: nowMs - 240_000,
      kind: "brief",
      channel: null,
    },
    {
      seq: 45,
      agent: "coordinator",
      text: "@media-scout resume — finish #40 and post `@coordinator [done]` with your summary.",
      time: "2026-12-08 14:50:19",
      timeMs: nowMs - 180_000,
      kind: null,
      channel: null,
    },
  ];

  assert.equal(isDoneStatusMessage(messages[1]!), false);
  assert.equal(isDoneStatusMessage(messages[2]!), false);
  assert.equal(
    isDoneStatusMessage({ kind: null, text: "@coordinator [done] Dossier written to path.md" }),
    true,
  );

  const snap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("3734f300-5300-44a0-b8ea-61d32cef1369"),
    exists: true,
    generatedAtMs: nowMs,
    members,
    plan: {
      goalTitle: "Scout Media Pipeline",
      goalLine: null,
      tasks: {},
      threads: [
        { id: "t-media", title: "Media Pipeline", goal: null, tasks: ["media-scout"] },
        { id: "t-monitor", title: "Monitor", goal: null, tasks: ["monitor"] },
      ],
    },
    messages,
  };
  const layout = computeHiveLayout({
    cells: buildHiveCells(snap),
    coordinator: members[0]!,
    containerWidth: 960,
    zoomScale: 1,
  });
  const links = computeHiveLinks(snap, layout.bees, nowMs);
  const scoutLink = links.find((l) => l.from === "coordinator" && l.to === "media-scout");
  assert.ok(scoutLink);
  assert.equal(scoutLink.intent, "dispatch");
  assert.equal(scoutLink.active, true);

  const tickets = buildBoardTickets(messages, members);
  const membersByName = new Map(members.map((m) => [m.name, m]));
  assert.equal(classifyBoardTicketStatus(tickets[0]!, membersByName), "note");
  assert.equal(classifyBoardTicketStatus(tickets[1]!, membersByName), "active");
});

test("archived unplanned workers from earlier sprints can be hidden while preserving current sprint and legacy defaults", () => {
  const members = [
    makeMember("coordinator", { turnEnded: true }),
    makeMember("release-launcher", { killed: true }),
    makeMember("media-scout", { phase: "RUNNING", wakeMode: "working", turnEnded: false }),
    makeMember("system-auditor", { phase: "RUNNING", wakeMode: "working", turnEnded: false }),
    makeMember("monitor", { role: "monitor", turnEnded: true }),
    ...Array.from({ length: 8 }, (_, idx) => makeMember(`old-worker-${idx + 1}`, { killed: true })),
  ];
  const snap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("3734f300-5300-44a0-b8ea-61d32cef1369"),
    exists: true,
    members,
    plan: {
      goalTitle: "Current Sprint",
      goalLine: null,
      tasks: {
        "release-launcher": "Publish release",
        "media-scout": "Scout media pipeline",
        "system-auditor": "Audit rules",
        monitor: "Watch stalls",
      },
      threads: [
        { id: "t-release", title: "Release Rollout", goal: null, tasks: ["release-launcher"] },
        { id: "t-media", title: "Media Pipeline", goal: null, tasks: ["media-scout"] },
        { id: "t-audit", title: "Rules Audit", goal: null, tasks: ["system-auditor"] },
        { id: "t-monitor", title: "Monitor", goal: null, tasks: ["monitor"] },
      ],
    },
  };

  assert.equal(countArchivedUnplannedWorkers(snap), 8);
  const filtered = buildHiveCells(snap, { hideArchivedUnplanned: true });
  assert.equal(filtered.length, 4);
  assert.equal(
    filtered.some((c) => c.bees.some((b) => b.name.startsWith("old-worker-"))),
    false,
  );
  const fullDefault = buildHiveCells(snap);
  assert.equal(fullDefault.length, 6);
  assert.equal(
    fullDefault.some((c) => c.bees.some((b) => b.name.startsWith("old-worker-"))),
    true,
  );

  // Planless swarm: 2 live workers + 3 killed workers -> hideArchivedUnplanned hides only killed ones
  const planlessLive: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("3734f300-5300-44a0-b8ea-61d32cef1369"),
    exists: true,
    plan: null,
    members: [
      makeMember("coordinator", { turnEnded: false }),
      makeMember("writer-live", { phase: "RUNNING", wakeMode: "working", turnEnded: false }),
      makeMember("qa-live", { turnEnded: true }),
      makeMember("stale-1", { killed: true }),
      makeMember("stale-2", { killed: true }),
      makeMember("stale-3", { killed: true }),
    ],
  };
  assert.equal(countArchivedUnplannedWorkers(planlessLive), 3);
  const planlessFiltered = buildHiveCells(planlessLive, { hideArchivedUnplanned: true });
  const planlessBeeNames = planlessFiltered.flatMap((c) => c.bees.map((b) => b.name)).sort();
  assert.deepEqual(planlessBeeNames, ["qa-live", "writer-live"]);
  const planlessDefault = buildHiveCells(planlessLive);
  assert.ok(planlessDefault.flatMap((c) => c.bees).length === 5);

  // Stale plan.json (every planned worker killed) + 2 new live unplanned workers + monitor
  const stalePlan: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("3734f300-5300-44a0-b8ea-61d32cef1369"),
    exists: true,
    members: [
      makeMember("coordinator", { turnEnded: true }),
      makeMember("old-plan-a", { killed: true }),
      makeMember("old-plan-b", { killed: true }),
      makeMember("new-live-a", { phase: "RUNNING", wakeMode: "working", turnEnded: false }),
      makeMember("new-live-b", { phase: "RUNNING", wakeMode: "working", turnEnded: false }),
      makeMember("monitor", { role: "monitor", turnEnded: true }),
    ],
    plan: {
      goalTitle: "Yesterday Sprint",
      goalLine: null,
      tasks: { "old-plan-a": "Done A", "old-plan-b": "Done B" },
      threads: [
        { id: "t-old-a", title: "Old A", goal: null, tasks: ["old-plan-a"] },
        { id: "t-old-b", title: "Old B", goal: null, tasks: ["old-plan-b"] },
      ],
    },
  };
  assert.equal(countArchivedUnplannedWorkers(stalePlan), 2);
  const staleFiltered = buildHiveCells(stalePlan, { hideArchivedUnplanned: true });
  assert.equal(staleFiltered.some((c) => c.id === "t-old-a" || c.id === "t-old-b"), false);
  assert.deepEqual(
    staleFiltered.flatMap((c) => c.bees.map((b) => b.name)).sort(),
    ["monitor", "new-live-a", "new-live-b"],
  );
});

test("observer-only Monitor cells (planned and planless) exclude observer from task counters", () => {
  const plannedSnap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("3734f300-5300-44a0-b8ea-61d32cef1369"),
    exists: true,
    members: [
      makeMember("coordinator", { turnEnded: true }),
      makeMember("task-1", { killed: true }),
      makeMember("task-2", { killed: true }),
      makeMember("task-3", { killed: true }),
      makeMember("task-4", { killed: true }),
      makeMember("monitor", { role: "worker", phase: "RUNNING", wakeMode: "anything", turnEnded: true }),
    ],
    plan: {
      goalTitle: "4 tasks + waiting monitor",
      goalLine: null,
      tasks: {},
      threads: [
        { id: "t-1", title: "One", goal: null, tasks: ["task-1"] },
        { id: "t-2", title: "Two", goal: null, tasks: ["task-2"] },
        { id: "t-3", title: "Three", goal: null, tasks: ["task-3"] },
        { id: "t-4", title: "Four", goal: null, tasks: ["task-4"] },
        { id: "t-monitor", title: "Monitor", goal: null, tasks: ["monitor"] },
      ],
    },
  };

  const plannedCells = buildHiveCells(plannedSnap);
  const monPlanned = plannedCells.find((c) => c.id === "t-monitor");
  assert.ok(monPlanned);
  assert.equal(monPlanned.isObserverOnly, true);
  assert.equal(monPlanned.total, 0);
  assert.equal(monPlanned.done, 0);
  assert.equal(plannedCells.reduce((a, c) => a + c.total, 0), 4);
  assert.equal(plannedCells.reduce((a, c) => a + c.done, 0), 4);

  const planlessSnap: SwarmBoardSnapshot = {
    ...plannedSnap,
    plan: null,
  };
  const planlessCells = buildHiveCells(planlessSnap);
  const monObs = planlessCells.find((c) => c.id === "_observers");
  assert.ok(monObs);
  assert.equal(monObs.isObserverOnly, true);
  assert.equal(monObs.total, 0);
  assert.equal(monObs.done, 0);
});

test("bb-threads normalizes names, maps telemetry, merges hybrid swarms, and separates pub-* groups cleanly", () => {
  const used = new Set<string>(["coordinator"]);
  assert.equal(
    normalizeSubthreadName("pub-dzen (gemini-4-neon)", null, "thr_abc123", used),
    "pub-dzen",
  );
  assert.equal(
    normalizeSubthreadName("pub-dzen (codex)", null, "thr_def456", used),
    "pub-dzen-2",
  );
  assert.equal(normalizeSubthreadName("Coordinator", null, "thr_xyz999", used), "thread-xyz999");

  const activeSub = mapBbThreadToMember(
    {
      id: "thr_sub1",
      providerId: "acp-antigravity",
      status: "active",
      title: "pub-dzen (gemini-4-neon)",
      updatedAt: 1_796_736_000_000,
    },
    [
      {
        seq: 1,
        type: "client/turn/requested",
        createdAt: 1_796_735_900_000,
        data: {
          senderThreadId: "thr_root",
          input: [{ type: "text", text: "Опубликуй кейс в Дзен" }],
          execution: { model: "gemini-4-neon" },
        },
      },
      {
        seq: 2,
        type: "item/started",
        createdAt: 1_796_735_910_000,
        data: { item: { id: "i1", type: "fileRead", path: "platforms/dzen/publish.md" } },
      },
      {
        seq: 3,
        type: "thread/tokenUsage/updated",
        createdAt: 1_796_735_920_000,
        data: { tokenUsage: { total: { inputTokens: 12_000, outputTokens: 900 } } },
      },
    ],
    "pub-dzen",
    false,
  );
  assert.equal(activeSub.kind, "bb-thread");
  assert.equal(activeSub.bbThreadId, "thr_sub1");
  assert.equal(activeSub.providerId, "acp-antigravity");
  assert.equal(activeSub.model, "gemini-4-neon");
  assert.equal(resolveBeeState(activeSub), "working");
  assert.equal(activeSub.activity, "Read publish.md");
  assert.equal(activeSub.inputTokens, 12_000);
  assert.equal(activeSub.outputTokens, 900);

  const doneIdleSub = mapBbThreadToMember(
    {
      id: "thr_sub2",
      providerId: "codex",
      status: "idle",
      title: "pub-telegram",
      updatedAt: 1_796_736_050_000,
    },
    [
      {
        seq: 1,
        type: "client/turn/requested",
        createdAt: 1_796_736_010_000,
        data: {
          senderThreadId: "thr_root",
          input: [{ type: "text", text: "Запости в Telegram" }],
          execution: { model: "gpt-6.2-astra" },
        },
      },
      {
        seq: 2,
        type: "item/completed",
        createdAt: 1_796_736_040_000,
        data: { item: { id: "m1", type: "agentMessage", text: "Готово, опубликовано." } },
      },
      { seq: 3, type: "turn/completed", createdAt: 1_796_736_041_000, data: { status: "completed" } },
    ],
    "pub-telegram",
    false,
  );
  assert.equal(doneIdleSub.kind, "bb-thread");
  assert.equal(resolveBeeState(doneIdleSub), "waiting");
  assert.equal(formatBeeStatusText(doneIdleSub), "ready");

  const bbMsgs = extractBbThreadBoardMessages(
    "coordinator",
    [
      {
        memberName: "pub-telegram",
        threadId: "thr_sub2",
        events: [
          {
            seq: 1,
            type: "client/turn/requested",
            createdAt: 1_796_736_010_000,
            data: { senderThreadId: "thr_root", input: [{ type: "text", text: "Запости" }] },
          },
          {
            seq: 2,
            type: "item/completed",
            createdAt: 1_796_736_040_000,
            data: { item: { id: "m1", type: "agentMessage", text: "Готово" } },
          },
          { seq: 3, type: "turn/completed", createdAt: 1_796_736_041_000, data: { status: "completed" } },
        ],
      },
    ],
    new Map([["thr_root", "coordinator"]]),
  );
  assert.equal(bbMsgs.length, 2);
  const tickets = buildBoardTickets(bbMsgs, [makeMember("coordinator"), doneIdleSub]);
  assert.equal(tickets.length, 1);
  assert.equal(
    classifyBoardTicketStatus(tickets[0]!, new Map([["pub-telegram", doneIdleSub]])),
    "done",
  );

  // Merge native /swarm + BB subthreads (hybrid Content Factory scenario)
  const nativeSnap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("3734f300-5300-44a0-b8ea-61d32cef1369"),
    exists: true,
    members: [
      makeMember("coordinator", { turnEnded: true }),
      makeMember("pub-legacy", { killed: true }),
    ],
    messages: [
      { seq: 1, agent: "coordinator", text: "@pub-legacy check", time: "2026-12-08 10:00:00", timeMs: 1_796_730_000_000, kind: "brief", channel: null },
    ],
    totalMessages: 1,
  };
  const bbSnap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot(null),
    exists: true,
    rootThreadId: "thr_root",
    members: [
      mapBbThreadToMember({ id: "thr_root", providerId: "acp-antigravity-acp", status: "idle" }, [], "coordinator", true),
      activeSub,
      doneIdleSub,
    ],
    messages: bbMsgs,
    totalMessages: bbMsgs.length,
  };
  // Pure BB-only mode keeps coordinator as kind: "bb-thread", role: "coordinator"
  const pureBbMerged = mergeSwarmAndBbSubthreads(
    emptySwarmBoardSnapshot(null),
    bbSnap,
  );
  assert.equal(pureBbMerged.hasNativeSwarm, false);
  assert.equal(pureBbMerged.hasSubthreads, true);
  assert.equal(pureBbMerged.members.find((m) => m.name === "coordinator")?.kind, "bb-thread");
  assert.equal(pureBbMerged.members.find((m) => m.name === "coordinator")?.role, "coordinator");
  assert.equal(pureBbMerged.members.some((m) => m.role === "hub"), false);

  const merged = mergeSwarmAndBbSubthreads(nativeSnap, bbSnap);
  assert.equal(merged.hasNativeSwarm, true);
  assert.equal(merged.hasSubthreads, true);
  assert.equal(merged.rootThreadId, "thr_root");
  // Hybrid mode NEVER overwrites native Queen Bee coordinator's kind to "bb-thread"
  const nativeCoord = merged.members.find((m) => m.name === "coordinator");
  assert.equal(nativeCoord?.kind, "swarm");
  assert.equal(nativeCoord?.role, "coordinator");

  // Adds a separate BB Hub orchestrator (`thread-hub`, role: "hub", kind: "bb-thread")
  const bbHub = merged.members.find((m) => m.role === "hub");
  assert.ok(bbHub, "Expected separate BB Hub orchestrator member in hybrid mode");
  assert.equal(bbHub.name, "thread-hub");
  assert.equal(bbHub.kind, "bb-thread");
  assert.equal(bbHub.bbThreadId, "thr_root");
  assert.equal(bbHub.providerId, "acp-antigravity-acp");

  // Rewrites BB messages & @coordinator mentions to @thread-hub while preserving native messages
  const rewrittenDispatch = merged.messages.find((m) => m.channel === "subthread" && m.kind === "brief");
  const rewrittenReply = merged.messages.find((m) => m.channel === "subthread" && m.kind === null);
  assert.equal(rewrittenDispatch?.agent, "thread-hub");
  assert.match(rewrittenDispatch?.text ?? "", /^@pub-telegram /);
  assert.equal(rewrittenReply?.agent, "pub-telegram");
  assert.match(rewrittenReply?.text ?? "", /@thread-hub/);
  assert.equal(/@coordinator\b/.test(rewrittenReply?.text ?? ""), false);

  const nativeBrief = merged.messages.find((m) => m.channel === null);
  assert.equal(nativeBrief?.agent, "coordinator");

  // Collision-safe hub name when a native worker is already named "thread-hub"
  const collidingSnap: SwarmBoardSnapshot = {
    ...nativeSnap,
    members: [
      makeMember("coordinator", { turnEnded: true }),
      makeMember("thread-hub", { turnEnded: true }),
    ],
  };
  const collidedMerged = mergeSwarmAndBbSubthreads(collidingSnap, bbSnap);
  const collidedHub = collidedMerged.members.find((m) => m.role === "hub");
  assert.equal(collidedHub?.name, "thread-hub-2");
  assert.equal(
    collidedMerged.messages.some((m) => m.channel === "subthread" && m.agent === "thread-hub-2"),
    true,
  );
  assert.equal(
    collidedMerged.messages.some((m) => m.channel === "subthread" && m.text.includes("@thread-hub-2")),
    true,
  );

  // pub-* subthreads group into `Pub` with cellSource === "bb-thread" and total === 0,
  // completely separated from native `pub-legacy`, AND `bb__hub` sits first as hub orchestrator!
  const mergedCells = buildHiveCells(merged);
  assert.equal(mergedCells[0]?.id, "bb__hub");
  assert.equal(mergedCells[0]?.isHubOrchestrator, true);
  assert.equal(mergedCells[0]?.total, 0);
  assert.equal(mergedCells[0]?.done, 0);
  assert.equal(mergedCells[0]?.tone, "idle");

  const pubSubCell = mergedCells.find((c) => c.id === "bb__domain_pub");
  assert.ok(pubSubCell, "Expected BB pub-* subthreads to group into bb__domain_pub");
  assert.equal(pubSubCell.cellSource, "bb-thread");
  assert.equal(pubSubCell.total, 0);
  assert.deepEqual(
    pubSubCell.bees.map((b) => b.name).sort(),
    ["pub-dzen", "pub-telegram"],
  );
});

test("dual orchestrators in hybrid hive: bb__hub matches Queen Bee scale, keeps independent links/tickets, and excludes hub from subthreadCount", () => {
  const nowMs = Date.parse("2026-12-08T18:00:00Z");
  const nativeSnap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("3734f300-5300-44a0-b8ea-61d32cef1369"),
    exists: true,
    generatedAtMs: nowMs,
    plan: {
      goalTitle: "Hybrid Release",
      goalLine: null,
      tasks: { "swarm-builder": "Ship code", "swarm-verifier": "Run tests" },
      threads: [
        { id: "t-build", title: "Build", goal: null, tasks: ["swarm-builder"] },
        { id: "t-verify", title: "Verify", goal: null, tasks: ["swarm-verifier"] },
      ],
    },
    members: [
      makeMember("coordinator", { turnEnded: false }),
      makeMember("swarm-builder", { turnEnded: false }),
      makeMember("swarm-verifier", { turnEnded: true }),
    ],
    messages: [
      { seq: 1, agent: "coordinator", text: "@swarm-builder build feature", time: null, timeMs: nowMs - 60_000, kind: "brief", channel: null },
      { seq: 2, agent: "swarm-builder", text: "@coordinator [done] feature built", time: null, timeMs: nowMs - 40_000, kind: null, channel: null },
      // Add 18 more native noise posts so a naive single-slice(-16) would starve earlier BB subthread messages
      ...Array.from({ length: 18 }, (_, i) => ({
        seq: 3 + i,
        agent: "coordinator",
        text: `@swarm-verifier check batch ${i + 1}`,
        time: null,
        timeMs: nowMs - (35_000 - i * 1_000),
        kind: null,
        channel: null,
      })),
    ],
    totalMessages: 20,
  };

  const bbRoot = mapBbThreadToMember(
    { id: "thr_root", providerId: "acp-antigravity", status: "active", title: "Main Release Thread" },
    [],
    "coordinator",
    true,
  );
  const subA = mapBbThreadToMember(
    { id: "thr_sub_a", providerId: "codex", status: "active", title: "pub-x" },
    [],
    "pub-x",
    false,
  );
  const subB = mapBbThreadToMember(
    { id: "thr_sub_b", providerId: "codex", status: "idle", title: "pub-tg" },
    [],
    "pub-tg",
    false,
  );
  const bbSnap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot(null),
    exists: true,
    rootThreadId: "thr_root",
    generatedAtMs: nowMs,
    members: [bbRoot, subA, subB],
    messages: [
      { seq: 1, agent: "coordinator", text: "@pub-x publish X thread", time: null, timeMs: nowMs - 55_000, kind: "brief", channel: "subthread" },
      { seq: 2, agent: "coordinator", text: "@pub-tg publish TG post", time: null, timeMs: nowMs - 50_000, kind: "brief", channel: "subthread" },
      { seq: 3, agent: "pub-tg", text: "@coordinator Published TG post", time: null, timeMs: nowMs - 45_000, kind: null, channel: "subthread" },
    ],
    totalMessages: 3,
  };

  const hybrid = mergeSwarmAndBbSubthreads(nativeSnap, bbSnap);

  // Hub chamber is first, ring-1 adjacent to (0,0), never archived, busy when active, and sized identically to Queen Bee
  const cells = buildHiveCells(hybrid, { hideArchivedUnplanned: true });
  assert.equal(cells[0]?.id, "bb__hub");
  assert.equal(cells[0]?.isHubOrchestrator, true);
  assert.equal(cells[0]?.title, "Main Release Thread");
  assert.equal(cells[0]?.total, 0);
  assert.equal(cells[0]?.done, 0);
  assert.equal(cells[0]?.tone, "busy");

  for (const width of [360, 640, 1100]) {
    const layout = computeHiveLayout({
      cells,
      coordinator: hybrid.members.find((m) => m.name === "coordinator")!,
      containerWidth: width,
      zoomScale: 1,
    });
    const hubCell = layout.cells.find((pc) => pc.cell.id === "bb__hub");
    assert.ok(hubCell);
    assert.equal(axialDistance(hubCell.q, hubCell.r, 0, 0), 1, `bb__hub must sit in ring-1 at width=${width}`);

    const queenBee = layout.bees.get("coordinator");
    const hubBee = layout.bees.get("thread-hub");
    assert.ok(queenBee && hubBee);
    assert.equal(hubBee.queen, true);
    assert.equal(hubBee.size, queenBee.size, `Hub size must match Queen Bee at width=${width}`);
  }

  // Independent links in hybrid mode: BOTH Queen <-> swarm workers AND thread-hub <-> BB subthreads appear
  const layout = computeHiveLayout({
    cells,
    coordinator: hybrid.members.find((m) => m.name === "coordinator")!,
    containerWidth: 1100,
    zoomScale: 1,
  });
  const links = computeHiveLinks(hybrid, layout.bees, nowMs);
  const swarmLink = links.find(
    (l) => (l.from === "coordinator" && l.to === "swarm-verifier") || (l.from === "swarm-builder" && l.to === "coordinator"),
  );
  const hubDispatch = links.find((l) => l.from === "thread-hub" && l.to === "pub-x");
  const hubReport = links.find((l) => l.from === "pub-tg" && l.to === "thread-hub");
  assert.ok(swarmLink, "Expected Queen Bee <-> swarm worker link to be visible");
  assert.ok(hubDispatch, "Expected thread-hub -> pub-x link to survive high native volume");
  assert.equal(hubDispatch.fromColor, QUEEN_LINK_COLOR);
  assert.equal(hubDispatch.intent, "dispatch");
  assert.ok(hubReport, "Expected pub-tg -> thread-hub report link");
  assert.equal(hubReport.intent, "done");
  // No cross-wire links between native coordinator and BB subthreads
  assert.equal(
    links.some((l) => (l.from === "coordinator" && l.to.startsWith("pub-")) || (l.from.startsWith("pub-") && l.to === "coordinator")),
    false,
  );

  // Independent tickets in buildBoardTickets: thread-hub <-> pub-tg pairs into one clean ticket
  const tickets = buildBoardTickets(hybrid.messages, hybrid.members);
  const tgTicket = tickets.find((t) => t.targetAgent === "pub-tg");
  assert.ok(tgTicket, "Expected thread-hub -> pub-tg ticket");
  assert.equal(tgTicket.task?.agent, "thread-hub");
  assert.equal(tgTicket.replies.length, 1);
  assert.equal(tgTicket.replies[0]?.agent, "pub-tg");

  const swarmTicket = tickets.find((t) => t.targetAgent === "swarm-builder");
  assert.ok(swarmTicket, "Expected coordinator -> swarm-builder ticket");
  assert.equal(swarmTicket.task?.agent, "coordinator");
  assert.equal(swarmTicket.replies.length, 1);

  // deriveSummaryFromSnapshot excludes role: "hub" from subthreadCount and task workers
  const summary = deriveSummaryFromSnapshot("thr_root", hybrid);
  assert.equal(summary.subthreadCount, 2);
  assert.equal(summary.hasSubthreads, true);

  // Idle hub + archived subthreads + killed swarm workers => active === false (hub is not counted as a live task worker)
  const idleHybrid: SwarmBoardSnapshot = {
    ...hybrid,
    members: [
      makeMember("coordinator", { turnEnded: true }),
      makeMember("swarm-builder", { killed: true }),
      { ...hybrid.members.find((m) => m.role === "hub")!, phase: "WAITING", wakeMode: "idle", turnEnded: true },
      { ...subA, phase: "WAITING", wakeMode: "idle", turnEnded: true },
      { ...subB, phase: "WAITING", wakeMode: "idle", turnEnded: true },
    ],
  };
  const idleSummary = deriveSummaryFromSnapshot("thr_root", idleHybrid);
  assert.equal(idleSummary.subthreadCount, 2);
  assert.equal(idleSummary.active, false);
});

test("swarm-store tracks docked mode, sidebar active highlight, cached snapshots, and thread switching", () => {
  setSwarmDocked(false);
  setSwarmTabShowing("thr_a", false);
  setSwarmTabShowing("thr_b", false);
  assert.equal(isSwarmDocked(), false);
  assert.equal(isSwarmSidebarActive(), false);

  // Activating docked mode highlights sidebar footer immediately
  setSwarmDocked(true);
  assert.equal(isSwarmDocked(), true);
  assert.equal(isSwarmSidebarActive(), true);

  // Caching snapshots allows instant zero-flash thread switching
  const snapA: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("conv-a"),
    exists: true,
    title: "Swarm A",
    members: [makeMember("coordinator", { turnEnded: true })],
  };
  const snapB: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("conv-b"),
    exists: true,
    title: "Swarm B",
    members: [makeMember("coordinator", { turnEnded: false })],
  };
  recordSwarmSnapshot("thr_a", snapA);
  recordSwarmSnapshot("thr_b", snapB);
  assert.equal(getCachedSwarmSnapshot("thr_a")?.title, "Swarm A");
  assert.equal(getCachedSwarmSnapshot("thr_b")?.title, "Swarm B");

  // Switching between swarm threads follows each thread; non-swarm thread retains last active swarm
  notifyHostThreadChanged("thr_a");
  assert.equal(resolveDisplayedSwarmThreadId("thr_a"), "thr_a");
  notifyHostThreadChanged("thr_plain");
  assert.equal(resolveDisplayedSwarmThreadId("thr_plain"), "thr_a");
  notifyHostThreadChanged("thr_b");
  assert.equal(resolveDisplayedSwarmThreadId("thr_b"), "thr_b");

  // Turning off docked mode dims sidebar only once no swarm tab is actively visible
  setSwarmTabShowing("thr_b", true);
  setSwarmDocked(false);
  assert.equal(isSwarmDocked(), false);
  assert.equal(isSwarmSidebarActive(), true);
  setSwarmTabShowing("thr_b", false);
  assert.equal(isSwarmSidebarActive(), false);
});

test("computeHiveLayout fits strictly inside side panel width at Fit zoom across cell counts and widths", () => {
  for (const count of [2, 6, 12, 20]) {
    const members: SwarmMember[] = [makeMember("coordinator", { turnEnded: false })];
    const threads = [];
    for (let i = 1; i <= count; i += 1) {
      const name = `bee-${i}`;
      members.push(makeMember(name, { turnEnded: i % 2 === 0 }));
      threads.push({ id: `t-${i}`, title: `Workstream ${i}`, goal: null, tasks: [name] });
    }
    const snap: SwarmBoardSnapshot = {
      ...emptySwarmBoardSnapshot("39f3d431-154c-4e41-adb9-72f37fe5f737"),
      exists: true,
      members,
      plan: { goalTitle: "Fit Width Check", goalLine: null, tasks: {}, threads },
    };
    const cells = buildHiveCells(snap);
    for (const width of [280, 420, 640, 960, 1280]) {
      const layout = computeHiveLayout({
        cells,
        coordinator: members[0]!,
        containerWidth: width,
        zoomScale: 1,
      });
      assert.equal(
        layout.stageW,
        width,
        `Expected stageW (${layout.stageW}) === panel width (${width}) at Fit zoom for ${count} cells`,
      );
      assert.ok(layout.stageH >= 244, `Expected vertical stageH >= 244, got ${layout.stageH}`);
    }
  }
});

test("computeHiveLinks keeps live active task beams at recency 0..N even after newer historical messages", () => {
  const nowMs = Date.parse("2026-12-08T18:00:00Z");
  const members: SwarmMember[] = [
    makeMember("coordinator", { turnEnded: false }),
    makeMember("live-worker", { turnEnded: false, activity: "Editing file" }),
  ];
  const threads = [{ id: "t-live", title: "Live Task", goal: null, tasks: ["live-worker"] }];
  const messages: SwarmBoardSnapshot["messages"] = [
    {
      seq: 1,
      agent: "coordinator",
      text: "@live-worker Build real-time stream",
      time: null,
      timeMs: nowMs - 400_000,
      kind: "brief",
      channel: null,
    },
  ];
  for (let i = 1; i <= 18; i += 1) {
    const name = `old-worker-${i}`;
    members.push(makeMember(name, { killed: true, phase: "KILLED", turnEnded: true }));
    threads.push({ id: `t-old-${i}`, title: `Old ${i}`, goal: null, tasks: [name] });
    messages.push({
      seq: i + 1,
      agent: name,
      text: "@coordinator [done] finished earlier",
      time: null,
      timeMs: nowMs - 300_000 + i * 1000,
      kind: null,
      channel: null,
    });
  }

  const snap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("39f3d431-154c-4e41-adb9-72f37fe5f737"),
    exists: true,
    generatedAtMs: nowMs,
    members,
    messages,
    plan: { goalTitle: "Live Link Priority", goalLine: null, tasks: {}, threads },
  };
  const cells = buildHiveCells(snap, { hideArchivedUnplanned: false });
  const layout = computeHiveLayout({
    cells,
    coordinator: members[0]!,
    containerWidth: 960,
    zoomScale: 1,
  });
  const links = computeHiveLinks(snap, layout.bees, nowMs);
  const liveLink = links.find((l) => l.from === "coordinator" && l.to === "live-worker");
  assert.ok(liveLink, "Expected active working task beam not to be crowded out by 18 historical posts");
  assert.equal(liveLink.active, true);
  assert.equal(liveLink.recency, 0, "Expected sole active beam to receive recency 0 for badge & ripple");
});

test("unifyOtherThreadsPanelWidthOverrides clears stale overrides on other threads without touching the active thread or fighting user resize", () => {
  const backing = new Map<string, string>([
    ["bb.thread.secondaryPanel.widthPercent", "50"],
    ["bb.thread.secondaryPanel.widthPercent-thr_active", "36"],
    ["bb.thread.secondaryPanel.widthPercent-thr_other_a", "64"],
    ["bb.thread.secondaryPanel.widthPercent-thr_other_b", "42"],
    ["unrelated.key", "keep"],
  ]);
  const mockStorage: Storage = {
    get length() {
      return backing.size;
    },
    clear() {
      backing.clear();
    },
    getItem(key: string) {
      return backing.get(key) ?? null;
    },
    key(index: number) {
      return [...backing.keys()][index] ?? null;
    },
    removeItem(key: string) {
      backing.delete(key);
    },
    setItem(key: string, value: string) {
      backing.set(key, value);
    },
  };

  // Post-drag sync (promoteActiveOverrideToGlobal: false): NEVER touches active thread or global key
  const removedAfterDrag = unifyOtherThreadsPanelWidthOverrides("thr_active", {
    promoteActiveOverrideToGlobal: false,
    storageOverride: mockStorage,
  });
  assert.equal(removedAfterDrag, 2);
  assert.equal(backing.get("bb.thread.secondaryPanel.widthPercent"), "50");
  assert.equal(backing.get("bb.thread.secondaryPanel.widthPercent-thr_active"), "36");
  assert.equal(backing.has("bb.thread.secondaryPanel.widthPercent-thr_other_a"), false);
  assert.equal(backing.has("bb.thread.secondaryPanel.widthPercent-thr_other_b"), false);
  assert.equal(backing.get("unrelated.key"), "keep");

  // Dock activation (promoteActiveOverrideToGlobal: true): promotes active thread's current width to global
  backing.set("bb.thread.secondaryPanel.widthPercent-thr_other_c", "71");
  const promoted = unifyOtherThreadsPanelWidthOverrides("thr_active", {
    promoteActiveOverrideToGlobal: true,
    storageOverride: mockStorage,
  });
  assert.equal(promoted, 2);
  assert.equal(backing.get("bb.thread.secondaryPanel.widthPercent"), "36");
  assert.equal(backing.get("bb.thread.secondaryPanel.widthPercent-thr_active"), "36");
  assert.equal(backing.has("bb.thread.secondaryPanel.widthPercent-thr_other_c"), false);
});

test("CSS hover glow avoids color-mix in drop-shadow, Calm mode pauses without hiding particles or data beams, and harness logos cap at 2", () => {
  const css = readFileSync(new URL("../bee-sprites.css", import.meta.url), "utf8");
  const spritesSrc = readFileSync(new URL("../bee-sprites.tsx", import.meta.url), "utf8");

  assert.equal(
    /drop-shadow\([^)]*color-mix/i.test(css),
    false,
    "drop-shadow() must use pure rgba() CSS vars instead of color-mix() to prevent Chromium black hover flash",
  );
  assert.match(
    css,
    /\.swarm-hive-root\.swarm-hive-calm[\s\S]*?animation-play-state:\s*paused\s*!important;/,
    "Calm mode must pause animations via animation-play-state: paused",
  );
  assert.equal(
    /\.swarm-hive-root\.swarm-hive-calm\s+\.(?:hv-ln-beam|hv-ln-wait|hive-arrival-ripple)\b/.test(css),
    false,
    "Calm mode must leave live data-transfer beams (.hv-ln-beam, .hv-ln-wait, .hive-arrival-ripple) running",
  );
  assert.equal(
    /\.swarm-hive-root\.swarm-hive-calm\s+\.(?:bee-sparks|bee-harness-particles|hive-pollen)\b[\s\S]{0,200}display:\s*none/.test(
      css,
    ),
    false,
    "Calm mode must not hide sparks, harness logos, or ambient pollen particles",
  );
  assert.match(
    spritesSrc,
    /\{\[0,\s*1\]\.map\(\(idx\)\s*=>/,
    "Bumblebees must render 2 staggered harness logo slots (1-2 visible at a time)",
  );
});

test("swarm-store disable mode fully shuts off docked/active state and ignores tab-showing until re-enabled", () => {
  setSwarmDisabled(false);
  setSwarmDocked(true);
  setSwarmTabShowing("thr_live", true);
  assert.equal(isSwarmDisabled(), false);
  assert.equal(isSwarmDocked(), true);
  assert.equal(isAnySwarmTabShowing(), true);
  assert.equal(isSwarmSidebarActive(), true);

  // Turning Swarm Hive OFF immediately clears docked, showing, and footer active flags
  setSwarmDisabled(true);
  assert.equal(isSwarmDisabled(), true);
  assert.equal(isSwarmDocked(), false);
  assert.equal(isAnySwarmTabShowing(), false);
  assert.equal(isSwarmSidebarActive(), false);

  // Stale tab-showing reports while disabled must not re-activate the sidebar indicator
  setSwarmTabShowing("thr_live", true);
  assert.equal(isAnySwarmTabShowing(), false);
  assert.equal(isSwarmSidebarActive(), false);

  // Re-enabling via docked toggle brings Swarm Hive cleanly back online
  setSwarmDocked(true);
  assert.equal(isSwarmDisabled(), false);
  assert.equal(isSwarmDocked(), true);
  assert.equal(isSwarmSidebarActive(), true);

  // Clean up test state
  setSwarmDocked(false);
  setSwarmTabShowing("thr_live", false);
});

test("footer icon uses single outer hexagon matching native stroke weight, link Task pills are removed, and GPU perf guards hold", () => {
  const iconSvg = readFileSync(new URL("../icons/hive.svg", import.meta.url), "utf8");
  const css = readFileSync(new URL("../bee-sprites.css", import.meta.url), "utf8");
  const hiveMapSrc = readFileSync(new URL("../hive-map.tsx", import.meta.url), "utf8");
  const monitorSrc = readFileSync(new URL("../swarm-monitor.tsx", import.meta.url), "utf8");
  const uiSrc = readFileSync(new URL("../ui-swarm-board.tsx", import.meta.url), "utf8");

  // Single outer hexagon (no nested inner hexagon / trapezoids) + native Hugeicons 1.5 stroke weight
  const pathCount = (iconSvg.match(/<path\b/g) ?? []).length;
  assert.equal(pathCount, 1, `icons/hive.svg must contain exactly 1 outer hexagon <path>, found ${pathCount}`);
  assert.match(iconSvg, /stroke-width="1\.5"/, "icons/hive.svg must use stroke-width=1.5 to match Provider limits");

  // Footer button uses native BB accent vars without brightness/drop-shadow blast, and avoids .innerHTML scanning
  assert.equal(/brightness\(1\.18\)/.test(monitorSrc), false, "Footer active style must not blast brightness(1.18)");
  assert.equal(/\.innerHTML\.includes/.test(monitorSrc), false, "MutationObserver paint must not read .innerHTML");

  // No overlapping Task/done/handoff pill text rendered over cells on communication links
  assert.equal(/⚡ task|linkBadgeLabel/.test(hiveMapSrc), false, "Link beams must not draw overlapping Task pill labels");

  // High-CPU rendering regressions prevented: zero <feGaussianBlur>, zero animated box-shadow/pollen shimmer, zero resting bee drop-shadow
  assert.equal(/<feGaussianBlur\b/.test(hiveMapSrc), false, "hive-map.tsx must not use per-frame SVG <feGaussianBlur> filters");
  assert.equal(/swarm-pollen-shimmer/.test(css), false, "bee-sprites.css must not animate box-shadow/filter via swarm-pollen-shimmer");
  assert.match(
    css,
    /\.swarm-hive-root\s+\.hive-bee-btn\s+\.beewrap\s*\{\s*filter:\s*none;/,
    "Resting/flying bees must have filter: none to avoid 60fps drop-shadow blur passes across all bees",
  );
  assert.match(
    uiSrc,
    /if\s*\(disabled\s*\|\|\s*!isVisible\)\s*\{\s*return\s+null;/,
    "SwarmBoardTab must return null when disabled or hidden to unmount all animations and stop polling",
  );
});

test("bumblebee provider logo particles have no circle backdrop or shadow", () => {
  const css = readFileSync(new URL("../bee-sprites.css", import.meta.url), "utf8");
  const match = /\.swarm-hive-root\s+\.bee-harness-particles\s+i\s*\{([^}]*)\}/.exec(css);
  assert.ok(match, "Expected .bee-harness-particles i rule in bee-sprites.css");
  const ruleBody = match[1]!;
  assert.equal(/radial-gradient|border-radius|drop-shadow/i.test(ruleBody), false, "Provider logo particle must render cleanly without backdrop circle or shadow");
  assert.match(ruleBody, /background:\s*none;/);
  assert.match(ruleBody, /filter:\s*none;/);
});

test("beeTileStyle uses seamless periodic staggered honeycomb SVGs with matching backgroundSize", () => {
  const spritesSrc = readFileSync(new URL("../bee-sprites.tsx", import.meta.url), "utf8");
  assert.match(
    spritesSrc,
    /GOLD_HEX_BG_SVG[\s\S]*width='24'\s+height='13\.86'\s+viewBox='0 0 24 13\.86'/,
    "GOLD_HEX_BG_SVG must use seamless periodic flat-top honeycomb dimensions 24x13.86",
  );
  assert.match(
    spritesSrc,
    /SOFT_HEX_BG_SVG[\s\S]*width='21'\s+height='12\.12'\s+viewBox='0 0 21 12\.12'/,
    "SOFT_HEX_BG_SVG must use seamless periodic flat-top honeycomb dimensions 21x12.12",
  );
  assert.match(
    spritesSrc,
    /M0 3\.465L4 10\.395H12L16 3\.465H24M0 3\.465L4 -3\.465M12 -3\.465L16 3\.465M0 17\.325L4 10\.395M12 10\.395L16 17\.325/,
    "GOLD_HEX_BG_SVG must render staggered interlocking honeycomb paths",
  );
  assert.match(
    spritesSrc,
    /backgroundSize:\s*"100% 100%, 24px 13\.86px"/,
    "Coordinator/bumblebee tiles must lock GOLD_HEX_BG_SVG backgroundSize",
  );
  assert.match(
    spritesSrc,
    /backgroundSize:\s*"100% 100%, 21px 12\.12px"/,
    "Worker bee tiles must lock SOFT_HEX_BG_SVG backgroundSize",
  );
});

test("swarm-store keeps stable switcher order on activity flips, resists transient exists:false, and honors snapshot grace", () => {
  const thrOld = "thr_stable_old";
  const thrNew = "thr_stable_new";
  upsertSwarmSummaries([
    {
      threadId: thrOld,
      exists: true,
      active: false,
      workingCount: 0,
      waitingCount: 2,
      totalMembers: 3,
      title: "Content Factory",
      createdAt: "2026-12-08 10:00:00",
    },
    {
      threadId: thrNew,
      exists: true,
      active: false,
      workingCount: 0,
      waitingCount: 1,
      totalMembers: 2,
      title: "Science Analysis",
      createdAt: "2026-12-08 12:00:00",
    },
  ]);

  const initialOrder = getAllKnownSwarms().map((s) => s.threadId);
  assert.ok(initialOrder.indexOf(thrNew) < initialOrder.indexOf(thrOld));

  // Flipping thrOld active=true & workingCount=2 must NOT make thrOld jump left past thrNew
  upsertSwarmSummaries([
    {
      threadId: thrOld,
      exists: true,
      active: true,
      workingCount: 2,
      waitingCount: 0,
      totalMembers: 3,
      title: "Content Factory",
      createdAt: null,
    },
  ]);

  const afterFlipOrder = getAllKnownSwarms().map((s) => s.threadId);
  assert.deepEqual(
    afterFlipOrder.filter((id) => id === thrOld || id === thrNew),
    [thrNew, thrOld],
  );
  assert.equal(
    getAllKnownSwarms().find((s) => s.threadId === thrOld)?.createdAt,
    "2026-12-08 10:00:00",
    "Must preserve non-null createdAt when partial summary sends null",
  );

  // Transient background summary exists:false must NOT erase already-known thrNew
  upsertSwarmSummaries([
    {
      threadId: thrNew,
      exists: false,
      active: false,
      workingCount: 0,
      waitingCount: 0,
      totalMembers: 0,
      title: null,
      createdAt: null,
    },
  ]);
  assert.ok(getAllKnownSwarms().some((s) => s.threadId === thrNew));

  // Detailed snapshot recorded via live poll must not be clobbered within SNAPSHOT_SUMMARY_GRACE_MS
  recordSwarmSnapshot(thrNew, {
    ...emptySwarmBoardSnapshot("conv-grace"),
    exists: true,
    title: "Science Detailed",
    members: [
      makeMember("coordinator", { turnEnded: false }),
      makeMember("worker-a", { turnEnded: false }),
      makeMember("worker-b", { turnEnded: true }),
    ],
  });
  upsertSwarmSummaries([
    {
      threadId: thrNew,
      exists: true,
      active: false,
      workingCount: 0,
      waitingCount: 1,
      totalMembers: 1,
      title: "Coarse Stale",
      createdAt: null,
    },
  ]);
  const preserved = getAllKnownSwarms().find((s) => s.threadId === thrNew);
  assert.equal(preserved?.title, "Science Detailed");
  assert.equal(preserved?.totalMembers, 3);
  assert.equal(preserved?.workingCount, 2);
});

test("computeHiveLayout keeps exact hex slots stable when bees/subthreads transition between working and waiting", () => {
  const buildSnap = (alphaWorking: boolean, betaWorking: boolean): SwarmBoardSnapshot => {
    const bbRoot = mapBbThreadToMember(
      { id: "thr_root_stable", status: "active", title: "Hybrid Root" },
      [],
      "coordinator",
      true,
    );
    const subBeta = mapBbThreadToMember(
      { id: "thr_sub_beta", status: betaWorking ? "active" : "idle", title: "beta-sub" },
      [],
      "beta-sub",
      false,
    );
    const subAlpha = mapBbThreadToMember(
      { id: "thr_sub_alpha", status: alphaWorking ? "active" : "idle", title: "alpha-sub" },
      [],
      "alpha-sub",
      false,
    );
    return {
      ...emptySwarmBoardSnapshot(null),
      exists: true,
      rootThreadId: "thr_root_stable",
      hasNativeSwarm: false,
      hasSubthreads: true,
      members: [bbRoot, subBeta, subAlpha],
    };
  };

  const snapA = buildSnap(false, true);
  const cellsA = buildHiveCells(snapA);
  const layoutA = computeHiveLayout({
    cells: cellsA,
    coordinator: snapA.members.find((m) => m.role === "coordinator")!,
    containerWidth: 720,
    zoomScale: 1,
  });

  const snapB = buildSnap(true, false);
  const cellsB = buildHiveCells(snapB);
  const layoutB = computeHiveLayout({
    cells: cellsB,
    coordinator: snapB.members.find((m) => m.role === "coordinator")!,
    containerWidth: 720,
    zoomScale: 1,
  });

  const coordsA = new Map(layoutA.cells.map((pc) => [pc.cell.id, `${pc.q},${pc.r}`]));
  const coordsB = new Map(layoutB.cells.map((pc) => [pc.cell.id, `${pc.q},${pc.r}`]));
  assert.deepEqual(coordsB, coordsA, "All cells must retain identical (q, r) coordinates on state flips");
});

test("calibrateRelativeHiveHoney isolates bb__hub from worker normalization and avoids double-counting into queenHoney", () => {
  const nowMs = Date.parse("2026-12-08T19:00:00Z");
  const nativeSnap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot("39f3d431-154c-4e41-adb9-72f37fe5f737"),
    exists: true,
    members: [
      makeMember("coordinator", { turnEnded: false, steps: 20, toolCalls: 10 }),
      makeMember("swarm-builder", {
        turnEnded: true,
        killed: true,
        steps: 90,
        toolCalls: 65,
        inputTokens: 180_000,
        outputTokens: 32_000,
      }),
    ],
    plan: {
      goalTitle: "Hybrid Honey Audit",
      goalLine: null,
      tasks: {},
      threads: [{ id: "swarm-build", title: "Build Swarm", goal: null, tasks: ["swarm-builder"] }],
    },
    messages: [{ seq: 1, agent: "swarm-builder", text: "@coordinator [done] Done", time: null, timeMs: nowMs, kind: null, channel: null }],
  };

  const bbRoot = mapBbThreadToMember(
    { id: "thr_root_honey", status: "active", title: "Subthread Hub" },
    [],
    "coordinator",
    true,
  );
  const heavySub = mapBbThreadToMember(
    { id: "thr_sub_heavy", providerId: "codex", status: "active", title: "heavy-sub" },
    [
      { seq: 1, type: "client/turn/requested", createdAt: nowMs - 20_000, data: { input: [{ type: "text", text: "work" }] } },
      ...Array.from({ length: 45 }, (_, idx) => ({
        seq: idx + 2,
        type: "item/started",
        createdAt: nowMs - 15_000 + idx * 100,
        data: { item: { id: `it-${idx}`, type: "fileRead", path: "a.ts" } },
      })),
      {
        seq: 60,
        type: "thread/tokenUsage/updated",
        createdAt: nowMs - 1_000,
        data: { tokenUsage: { total: { inputTokens: 120_000, outputTokens: 24_000 } } },
      },
    ],
    "heavy-sub",
    false,
  );

  // Give thread-hub many brief messages that previously could distort worker maxWork
  const briefMsgs = Array.from({ length: 10 }, (_, i) => ({
    seq: i + 1,
    agent: "coordinator",
    text: `@heavy-sub step ${i + 1}`,
    time: null,
    timeMs: nowMs - 19_000 + i * 100,
    kind: "brief",
    channel: "subthread",
  }));

  const bbSnap: SwarmBoardSnapshot = {
    ...emptySwarmBoardSnapshot(null),
    exists: true,
    rootThreadId: "thr_root_honey",
    members: [bbRoot, heavySub],
    messages: briefMsgs,
    totalMessages: briefMsgs.length,
  };

  const hybrid = mergeSwarmAndBbSubthreads(nativeSnap, bbSnap);
  const cells = buildHiveCells(hybrid);
  const hubCell = cells.find((c) => c.id === "bb__hub");
  const swarmCell = cells.find((c) => c.id === "swarm-build");
  const subCell = cells.find((c) => c.cellSource === "bb-thread" && !c.isHubOrchestrator);
  assert.ok(hubCell && swarmCell && subCell);

  // Worker sharePct must sum cleanly across worker cells only (excluding hub)
  assert.equal(swarmCell.honey.sharePct + subCell.honey.sharePct, 100);
  // Hub reflects its subthread's work instead of staying dry or hijacking worker shares
  assert.ok(hubCell.honey.workUnits >= subCell.honey.workUnits);
  assert.ok(hubCell.honey.level >= 2);

  // Queen honey sums only worker cells (no double-counting bb__hub's copy of subthread work)
  const layout = computeHiveLayout({
    cells,
    coordinator: hybrid.members.find((m) => m.role === "coordinator")!,
    containerWidth: 900,
    zoomScale: 1,
  });
  assert.equal(layout.queenHoney.steps, swarmCell.honey.steps + subCell.honey.steps);
  assert.equal(layout.queenHoney.tokens, swarmCell.honey.tokens + subCell.honey.tokens);
});

test("HexSurfaceTexture renders strictly on empty ambient cells and server readSubthreadEvents stays within safe BB API limits", () => {
  const mapSrc = readFileSync(join(process.cwd(), "hive-map.tsx"), "utf8");
  const textureCalls = mapSrc.match(/<HexSurfaceTexture\b/g) ?? [];
  assert.equal(
    textureCalls.length,
    1,
    "HexSurfaceTexture must render only once inside empty ambientHexes (never inside Queen or active chambers)",
  );
  assert.doesNotMatch(mapSrc, /mode="chamber"/, "Active bee chambers must not draw ambient circuit/crater/crystal textures");

  const serverSrc = readFileSync(join(process.cwd(), "server.ts"), "utf8");
  const limitMatches = [...serverSrc.matchAll(/limit:\s*"(\d+)"/g)].map((m) => Number(m[1]));
  assert.ok(limitMatches.length > 0, "Expected explicit event page limits in server.ts");
  for (const lim of limitMatches) {
    assert.ok(lim <= 100, `BB threads.events.list limit must stay <= 100, found ${lim}`);
  }
  assert.match(serverSrc, /bb\.sdk\.threads\.context\(/, "Expected threads.context fallback for subthread token usage");
  assert.match(
    serverSrc,
    /typeof thread\.archivedAt === "number"/,
    "Expected readSubthreadEvents to skip archived subthreads",
  );
});
