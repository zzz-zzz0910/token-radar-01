// Token launch radar — entrypoint.
//
// Reads a snapshot of protocol token launches, builds the ranked radar
// board, and writes everything the judges need into the output directory:
// the board itself, the dashboard payload, the static dashboard files,
// the screenshots, and finally the dossier that describes the whole bundle.
//
// Usage:
//   node main.ts --input <snapshot.json | directory> [--output <dir>]
//
// The input defaults to /input and the output defaults to
// $MAKEFUN_OUTPUT_DIR, falling back to /output.

import { copyFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { boardIssue, buildRadar, dataScript, parseSnapshot } from "./lib/model.ts";
import { buildDossier } from "./vendor/makefun-board.ts";

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

/** Print a message to stderr and stop the process with the given code. */
function abort(message: string, code: number): never {
  process.stderr.write(`error: ${message}\n`);
  process.exit(code);
}

/** Read a command-line flag of the form `--name value`; return `fallback` when absent. */
function flagValue(argv: string[], name: string, fallback: string): string {
  const at = argv.indexOf(name);
  if (at === -1 || at + 1 >= argv.length) return fallback;
  return argv[at + 1] as string;
}

/** Is this entry a plain file (not a directory, symlink target, or other)? */
function isRegularFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Copy every non-hidden regular file from one directory into another. Returns how many were copied. */
function copyVisibleFiles(fromDir: string, toDir: string): number {
  mkdirSync(toDir, { recursive: true });
  let copied = 0;
  for (const entry of readdirSync(fromDir)) {
    if (entry.startsWith(".")) continue;
    const source = join(fromDir, entry);
    if (!isRegularFile(source)) continue;
    copyFileSync(source, join(toDir, entry));
    copied += 1;
  }
  return copied;
}

/** Screenshot filenames must be plain, safe names — no paths, no spaces, no surprises. */
const SCREENSHOT_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** Copy the screenshots, rejecting any with an unsafe filename. Returns how many were copied. */
function copyScreenshots(fromDir: string, toDir: string): number {
  mkdirSync(toDir, { recursive: true });
  let copied = 0;
  for (const entry of readdirSync(fromDir)) {
    if (entry.startsWith(".")) continue;
    if (!SCREENSHOT_NAME.test(entry)) {
      abort(`invalid screenshot filename: ${entry}`, 1);
    }
    const source = join(fromDir, entry);
    if (!isRegularFile(source)) continue;
    copyFileSync(source, join(toDir, entry));
    copied += 1;
  }
  return copied;
}

// ---------------------------------------------------------------------------
// Main flow
// ---------------------------------------------------------------------------

function main(): void {
  const argv = process.argv.slice(2);

  const inputArg = flagValue(argv, "--input", "/input");
  const outputArg = flagValue(argv, "--output", process.env.MAKEFUN_OUTPUT_DIR ?? "/output");

  // Resolve the snapshot path: a .json file directly, or a directory holding snapshot.json.
  let snapshotPath = resolve(inputArg);
  if (!isRegularFile(snapshotPath)) {
    const inside = join(snapshotPath, "snapshot.json");
    if (isRegularFile(inside)) {
      snapshotPath = inside;
    } else {
      abort(`input snapshot not found: ${inputArg}`, 2);
    }
  }

  const snapshot = parseSnapshot(readFileSync(snapshotPath, "utf8"));
  const { board, radar } = buildRadar(snapshot);

  const issue = boardIssue(board, snapshot);
  if (issue !== null) {
    abort(`board failed validation: ${issue}`, 1);
  }

  const outDir = resolve(outputArg);
  mkdirSync(outDir, { recursive: true });

  // The board: the ranked rows, nothing else, one JSON object plus newline.
  const boardPath = join(outDir, "board.json");
  writeFileSync(boardPath, JSON.stringify({ rows: board }) + "\n", "utf8");

  // The dashboard payload the browser reads.
  const dataPath = join(outDir, "data.js");
  writeFileSync(dataPath, dataScript(radar), "utf8");

  // Static dashboard files, copied next to the board.
  const here = dirname(resolve(process.argv[1] as string));
  copyVisibleFiles(join(here, "dashboard"), join(outDir, "dashboard"));

  // Screenshots: the entry needs at least three of them.
  const shotCount = copyScreenshots(join(here, "screenshots"), join(outDir, "screenshots"));
  if (shotCount < 3) {
    abort(`expected at least 3 screenshots, found ${shotCount}`, 1);
  }

  // The dossier goes last: it inventories everything written above.
  const dossierPath = join(outDir, "dossier.json");
  writeFileSync(
    dossierPath,
    buildDossier(outDir, {
      text_max_bytes: 65536,
      screenshots: { max: 4, max_bytes: 524288 },
      dashboard: { max_files: 400, max_bytes: 4194304 },
    }),
    "utf8"
  );

  // Human-readable summary of what was produced.
  const lines = [
    `protocols: ${snapshot.protocols.length}`,
    `watchlist: ${snapshot.watchlist.length} (radar watchlist ${radar.watchlist_size})`,
    `board rows: ${board.length} (early ${radar.early_size}, live ${radar.live_size}, board ${radar.board_size})`,
    `wrote: ${boardPath}`,
    `wrote: ${dataPath}`,
    `wrote: ${join(outDir, "dashboard")}`,
    `wrote: ${join(outDir, "screenshots")} (${shotCount} files)`,
    `wrote: ${dossierPath}`,
  ];
  process.stdout.write(lines.join("\n") + "\n");
}

main();
