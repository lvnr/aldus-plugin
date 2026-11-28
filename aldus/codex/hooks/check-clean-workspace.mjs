#!/usr/bin/env node
// Aldus's clean-book Stop hook for Claude Code and Codex.
// Acts only inside a local Aldus book folder: the working directory or the nearest
// folder above it that holds `.aldus/lock.json` (written by `aldus init`). The home
// folder's `~/.aldus/` (the CLI's sign-in) is never taken for a book. Anywhere else it
// exits silently and never blocks. In a book folder it runs `aldus status --check-clean
// --json` (or, without the CLI on PATH, scans the lock itself) and asks the assistant to
// push when changes or referenced files have not reached Aldus.
// Caps consecutive blocks at 2 per session via `stop_hook_active` so sessions never loop.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const MAX_BLOCKS = 2;
const LOCK_REL_PATH = path.join(".aldus", "lock.json");

const IGNORED_ROOT_DIRS = new Set([".aldus", "build", "proofs", "release", ".git", "node_modules"]);
const IGNORED_ANY_SEGMENT = new Set([".aldus", ".git", "node_modules"]);
const IGNORED_EXACT_PATHS = new Set(["design/interior-pages.zip", "design/book.matenadar.json"]);
const IGNORED_BASENAMES = new Set([".DS_Store", "Thumbs.db"]);
const REMOTE_OR_SPECIAL_URL = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;

const KNOWN_ASSET_EXTENSIONS = new Set([
  "png", "jpg", "jpeg", "webp", "gif", "svg", "tif", "tiff", "bmp", "avif",
  "pdf", "eps", "ttf", "otf", "woff", "woff2", "ttc",
  "md", "markdown", "txt", "json", "html", "css", "xml", "csv", "yaml", "yml",
  "mp3", "wav", "mp4",
]);
const FONT_EXTENSIONS = new Set(["ttf", "otf", "woff", "woff2", "ttc"]);
const EXPLICIT_ASSET_KEYS = new Set([
  "src", "image", "imagepath", "imagesrc", "coverimage", "frontcover", "backcover",
  "spineimage", "backgroundimage", "assetpath", "filepath", "manuscriptpath",
  "fontfile", "fontpath", "svg", "thumbnail", "artwork", "illustration",
]);
const GENERIC_ASSET_KEYS = new Set([
  "file", "path", "href", "source", "cover", "picture", "icon", "logo",
  "watermark", "background", "asset", "manuscript", "document",
]);

function compareLex(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function readInput() {
  try {
    return JSON.parse(readFileSync(0, "utf8") || "{}");
  } catch {
    return {};
  }
}

function normalizeRelPath(raw) {
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+/g, "/").replace(/\/$/, "");
  if (!cleaned || cleaned.length > 1000 || cleaned.startsWith("/") || cleaned.includes("\0")) return null;
  if (cleaned.split("/").some((seg) => seg === ".." || seg === "." || seg === "")) return null;
  return cleaned;
}

function isIgnoredPath(rawPath) {
  const cleaned = rawPath.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+/g, "/").replace(/\/$/, "");
  if (!cleaned) return true;
  if (IGNORED_EXACT_PATHS.has(cleaned)) return true;
  const segments = cleaned.split("/");
  if (IGNORED_ROOT_DIRS.has(segments[0] ?? "")) return true;
  if (IGNORED_BASENAMES.has(segments[segments.length - 1] ?? "")) return true;
  if (segments.some((seg) => IGNORED_ANY_SEGMENT.has(seg))) return true;
  return false;
}

function walkTrackedFiles(rootDir, currentRel, out) {
  const currentAbs = currentRel ? path.join(rootDir, currentRel) : rootDir;
  let entries;
  try {
    entries = readdirSync(currentAbs, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => compareLex(a.name, b.name));

  for (const entry of entries) {
    const rel = currentRel ? `${currentRel}/${entry.name}` : entry.name;
    if (isIgnoredPath(rel)) continue;
    if (entry.isDirectory()) {
      walkTrackedFiles(rootDir, rel, out);
    } else if (entry.isFile()) {
      const normalized = normalizeRelPath(rel);
      if (normalized) out.push(normalized);
    }
  }
}

function sha256File(absPath) {
  return createHash("sha256").update(readFileSync(absPath)).digest("hex");
}

function stripQueryAndFragment(raw) {
  return (raw.split("#")[0] ?? "").split("?")[0]?.trim() ?? "";
}

function decodeSafe(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function extensionOf(value) {
  const base = value.split("/").pop() ?? "";
  if (!base.includes(".")) return null;
  return base.split(".").pop().toLowerCase();
}

function looksLikeLocalAssetPath(value, strictExtension) {
  const cleaned = stripQueryAndFragment(value);
  if (!cleaned || REMOTE_OR_SPECIAL_URL.test(cleaned)) return false;
  if (cleaned.includes("\n") || cleaned.includes("\r")) return false;
  const ext = extensionOf(cleaned);
  if (ext && KNOWN_ASSET_EXTENSIONS.has(ext)) return true;
  if (strictExtension) return false;
  return cleaned.includes("/") && !cleaned.includes(" ");
}

function resolveReferencedPath(rawTarget, sourceFile, trackedSet) {
  let target = rawTarget.trim();
  if (target.startsWith("<") && target.endsWith(">")) target = target.slice(1, -1).trim();
  target = decodeSafe(stripQueryAndFragment(target));
  if (!target || REMOTE_OR_SPECIAL_URL.test(target)) return null;

  const normalizedInput = target.replace(/\\/g, "/");
  if (normalizedInput.startsWith("/")) {
    const fromRoot = normalizeRelPath(normalizedInput.replace(/^\/+/, ""));
    return fromRoot && !isIgnoredPath(fromRoot) ? fromRoot : null;
  }

  const sourceDir = path.posix.dirname(sourceFile);
  if (normalizedInput.startsWith("./") || normalizedInput.startsWith("../")) {
    const joined = sourceDir === "." ? normalizedInput : path.posix.join(sourceDir, normalizedInput);
    const resolved = normalizeRelPath(path.posix.normalize(joined));
    return resolved && !isIgnoredPath(resolved) ? resolved : null;
  }

  const rootCandidate = normalizeRelPath(path.posix.normalize(normalizedInput));
  if (sourceDir === ".") {
    return rootCandidate && !isIgnoredPath(rootCandidate) ? rootCandidate : null;
  }

  const fileRelCandidate = normalizeRelPath(path.posix.normalize(path.posix.join(sourceDir, normalizedInput)));
  if (fileRelCandidate && trackedSet.has(fileRelCandidate)) {
    return isIgnoredPath(fileRelCandidate) ? null : fileRelCandidate;
  }
  if (rootCandidate && trackedSet.has(rootCandidate)) {
    return isIgnoredPath(rootCandidate) ? null : rootCandidate;
  }

  const chosen = normalizedInput.includes("/") ? rootCandidate : fileRelCandidate ?? rootCandidate;
  return chosen && !isIgnoredPath(chosen) ? chosen : null;
}

function extractMarkdownAssetTargets(markdown) {
  const cleaned = markdown.replace(/(^|\n)(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\2[ \t]*(?=\n|$)/g, "$1");
  const targets = [];

  const refDefs = new Map();
  const refDefRe = /^[ \t]{0,3}\[([^\]]+)\]:[ \t]*<?([^\s>]+)>?(?:[ \t]+["'(][^\n]*)?$/gm;
  for (const match of cleaned.matchAll(refDefRe)) {
    const id = match[1]?.trim().toLowerCase();
    const target = match[2]?.trim();
    if (id && target) refDefs.set(id, target);
  }

  const mdImageRe = /!\[[^\]]*\]\(\s*(<[^>]+>|[^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g;
  for (const match of cleaned.matchAll(mdImageRe)) {
    if (match[1]) targets.push(match[1]);
  }

  const mdRefImageRe = /!\[([^\]]*)\]\[([^\]]*)\]/g;
  for (const match of cleaned.matchAll(mdRefImageRe)) {
    const key = (match[2] || match[1] || "").trim().toLowerCase();
    const target = refDefs.get(key);
    if (target) targets.push(target);
  }

  const htmlImgRe = /<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>"']+))/gi;
  for (const match of cleaned.matchAll(htmlImgRe)) {
    const target = match[1] ?? match[2] ?? match[3];
    if (target) targets.push(target);
  }

  return targets;
}

function extractJsonAssetTargets(value, parentKey, out) {
  if (typeof value === "string") {
    if (!parentKey) return;
    const key = parentKey.toLowerCase();
    if (key === "font" || key === "fonts" || key === "family" || key === "fontfiles") {
      const ext = extensionOf(stripQueryAndFragment(value));
      if (ext && FONT_EXTENSIONS.has(ext)) out.push(value);
      return;
    }
    if (EXPLICIT_ASSET_KEYS.has(key)) {
      if (looksLikeLocalAssetPath(value, false)) out.push(value);
      return;
    }
    if (GENERIC_ASSET_KEYS.has(key)) {
      if (looksLikeLocalAssetPath(value, true)) out.push(value);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) extractJsonAssetTargets(item, parentKey, out);
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, child] of Object.entries(value)) extractJsonAssetTargets(child, k, out);
  }
}

/** Direct fallback workspace scanner when the `aldus` CLI binary is not on PATH. */
export function scanLocalWorkspace(dir) {
  const lockPath = path.join(dir, LOCK_REL_PATH);
  if (!existsSync(lockPath)) return null;

  let lock;
  try {
    lock = JSON.parse(readFileSync(lockPath, "utf8"));
  } catch {
    return null;
  }
  if (!lock || typeof lock !== "object" || lock.schemaVersion !== 1 || !lock.files || typeof lock.files !== "object") {
    return null;
  }

  const relPaths = [];
  walkTrackedFiles(dir, "", relPaths);
  relPaths.sort(compareLex);

  const trackedSet = new Set(relPaths);
  const lockedFiles = lock.files;
  const added = [];
  const modified = [];
  const deleted = [];

  for (const relPath of relPaths) {
    const absPath = path.join(dir, ...relPath.split("/"));
    const sha = sha256File(absPath);
    const locked = lockedFiles[relPath];
    if (!locked) {
      added.push(relPath);
    } else if (locked.sha256 !== sha) {
      modified.push(relPath);
    }
  }

  for (const lockedPath of Object.keys(lockedFiles).sort(compareLex)) {
    if (isIgnoredPath(lockedPath)) continue;
    if (!trackedSet.has(lockedPath)) deleted.push(lockedPath);
  }

  const requiredSet = new Set();
  for (const relPath of relPaths) {
    const absPath = path.join(dir, ...relPath.split("/"));
    const lower = relPath.toLowerCase();
    const base = lower.split("/").pop() ?? "";

    if (lower.endsWith(".md") || lower.endsWith(".markdown")) {
      let content = "";
      try {
        content = readFileSync(absPath, "utf8");
      } catch {
        continue;
      }
      for (const rawTarget of extractMarkdownAssetTargets(content)) {
        const resolved = resolveReferencedPath(rawTarget, relPath, trackedSet);
        if (resolved) requiredSet.add(resolved);
      }
    } else if (base === "interior.json" || base === "book.json" || base === "cover.json") {
      let parsed;
      try {
        parsed = JSON.parse(readFileSync(absPath, "utf8"));
      } catch {
        continue;
      }
      const targets = [];
      extractJsonAssetTargets(parsed, null, targets);
      for (const rawTarget of targets) {
        const resolved = resolveReferencedPath(rawTarget, relPath, trackedSet);
        if (resolved) requiredSet.add(resolved);
      }
    }
  }

  const missingRefs = [...requiredSet].filter((ref) => !trackedSet.has(ref)).sort(compareLex);
  const dirty = added.length > 0 || modified.length > 0 || deleted.length > 0;
  const clean = !dirty && missingRefs.length === 0;

  return { clean, dirty, added, modified, deleted, missingRefs };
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

/** The book folder at or above `start`: the nearest one holding `.aldus/lock.json`, never the home folder or above it. */
export function findBookRoot(start, home = os.homedir()) {
  const homeDir = path.resolve(home);
  let dir = path.resolve(start);

  for (let depth = 0; depth < 40; depth += 1) {
    if (dir === homeDir) return null;
    if (existsSync(path.join(dir, LOCK_REL_PATH))) return dir;

    const parent = path.dirname(dir);

    if (parent === dir) return null;
    dir = parent;
  }

  return null;
}

function main() {
  const input = readInput();
  const start = typeof input.cwd === "string" && input.cwd.trim() ? path.resolve(input.cwd) : process.cwd();
  const cwd = findBookRoot(start);

  // Not a book folder: never block.
  if (!cwd) {
    return;
  }

  const sessionRaw = String(input.session_id ?? cwd);
  const session = sessionRaw.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 100) || "session";
  const stateDir = process.env.PLUGIN_DATA || process.env.CLAUDE_PLUGIN_DATA || path.join(os.homedir(), ".aldus", "codex");
  const stateFile = path.join(stateDir, "stop-clean-workspace.json");

  let runs = {};
  try {
    runs = JSON.parse(readFileSync(stateFile, "utf8"));
  } catch {
    runs = {};
  }

  const prior = input.stop_hook_active === true ? Number(runs[session] ?? 1) : 0;

  if (prior >= MAX_BLOCKS) {
    runs[session] = 0;
    try {
      mkdirSync(stateDir, { recursive: true });
      writeFileSync(stateFile, JSON.stringify(Object.fromEntries(Object.entries(runs).slice(-50))));
    } catch {
      // Never block on state persistence failures.
    }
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

  process.stdout.write(JSON.stringify({ decision: "block", reason }));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
