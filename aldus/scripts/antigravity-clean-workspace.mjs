#!/usr/bin/env node
// Aldus's clean-book Stop hook for Antigravity.
// Acts only inside a local Aldus book folder (the agent's cwd or workspacePaths,
// walking up to `.aldus/lock.json`, never the home folder). When uncommitted edits
// or missing referenced files remain, returns `{"decision":"continue","reason":"..."}`
// per Antigravity's Stop hook contract; caps blocks at 2 per conversation so sessions
// never loop, and exits 0 with `{}` everywhere else.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { findBookRoot, scanLocalWorkspace } from "../codex/hooks/check-clean-workspace.mjs";

const MAX_BLOCKS = 2;

function readInput() {
  try {
    return JSON.parse(readFileSync(0, "utf8") || "{}");
  } catch {
    return {};
  }
}

function checkViaCli(dir) {
  if (process.env.ALDUS_SKIP_CLI === "1") return null;

  try {
    const result = spawnSync("aldus", ["status", "--check-clean", "--json", "--dir", dir], {
      cwd: dir,
      encoding: "utf8",
      timeout: 5000,
    });
    if (result.error || !result.stdout) return null;

    const parsed = JSON.parse(result.stdout);
    if (parsed && typeof parsed === "object" && typeof parsed.clean === "boolean") {
      return {
        clean: parsed.clean,
        dirty: Boolean(parsed.dirty),
        added: Array.isArray(parsed.added) ? parsed.added : [],
        modified: Array.isArray(parsed.modified) ? parsed.modified : [],
        deleted: Array.isArray(parsed.deleted) ? parsed.deleted : [],
        missingRefs: Array.isArray(parsed.missingRefs) ? parsed.missingRefs : [],
      };
    }
  } catch {
    // Fall back to direct lockfile scan when `aldus` is absent or returned non-JSON.
  }

  return null;
}

function formatSummary(status) {
  const parts = [];
  const preview = (list) => (list.length <= 3 ? list.join(", ") : `${list.slice(0, 3).join(", ")} +${list.length - 3} more`);

  if (status.added.length > 0) parts.push(`${status.added.length} added: ${preview(status.added)}`);
  if (status.modified.length > 0) parts.push(`${status.modified.length} modified: ${preview(status.modified)}`);
  if (status.deleted.length > 0) parts.push(`${status.deleted.length} deleted: ${preview(status.deleted)}`);
  if (status.missingRefs.length > 0) parts.push(`${status.missingRefs.length} missing ref(s): ${preview(status.missingRefs)}`);

  return parts.join("; ") || "uncommitted local edits";
}

function bookRootFrom(input) {
  const candidates = [];

  if (typeof input.cwd === "string" && input.cwd.trim()) {
    candidates.push(input.cwd.trim());
  }

  if (Array.isArray(input.workspacePaths)) {
    for (const p of input.workspacePaths) {
      if (typeof p === "string" && p.trim()) candidates.push(p.trim());
    }
  }

  for (const candidate of candidates) {
    const found = findBookRoot(candidate);
    if (found) return found;
  }

  return null;
}

function allow() {
  process.stdout.write("{}");
}

function main() {
  const input = readInput();

  // Never trap an errored or user-canceled turn.
  if (input.terminationReason === "ERROR" || input.terminationReason === "USER_CANCELED") {
    allow();
    return;
  }

  const cwd = bookRootFrom(input);
  if (!cwd) {
    allow();
    return;
  }

  const sessionRaw = String(input.conversationId ?? input.session_id ?? cwd);
  const session = sessionRaw.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 100) || "session";
  const stateDir = process.env.PLUGIN_DATA || path.join(os.homedir(), ".aldus", "antigravity");
  const stateFile = path.join(stateDir, "stop-clean-workspace.json");

  let runs = {};
  try {
    runs = JSON.parse(readFileSync(stateFile, "utf8"));
  } catch {
    runs = {};
  }

  const prior = input.continuationActive === true ? Number(runs[session] ?? 1) : 0;

  if (prior >= MAX_BLOCKS) {
    runs[session] = 0;
    try {
      mkdirSync(stateDir, { recursive: true });
      writeFileSync(stateFile, JSON.stringify(Object.fromEntries(Object.entries(runs).slice(-50))));
    } catch {
      // Never block on state persistence failures.
    }
    allow();
    return;
  }

  const status = checkViaCli(cwd) ?? scanLocalWorkspace(cwd);

  if (!status || status.clean) {
    runs[session] = 0;
    try {
      mkdirSync(stateDir, { recursive: true });
      writeFileSync(stateFile, JSON.stringify(Object.fromEntries(Object.entries(runs).slice(-50))));
    } catch {
      // Ignore state write failures.
    }
    allow();
    return;
  }

  runs[session] = prior + 1;
  try {
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(stateFile, JSON.stringify(Object.fromEntries(Object.entries(runs).slice(-50))));
  } catch {
    // Ignore state write failures.
  }

  const detail = formatSummary(status);
  const reason = `This book folder has work Aldus doesn't have yet (${detail}). Run \`aldus push\`, then \`aldus status --check-clean\`, before you stop, so the book in Aldus is complete. Tell the author only what changed for their book, in plain words.`;

  process.stdout.write(JSON.stringify({ decision: "continue", reason }));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
