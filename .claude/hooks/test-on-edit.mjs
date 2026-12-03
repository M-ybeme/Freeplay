#!/usr/bin/env node
// PostToolUse hook (Edit|Write): after a source file changes, runs the tests
// that exercise it and blocks (exit 2) with the failure output if they fail.
// Keeps regressions from sitting unnoticed the way they can when tests are
// only run manually every so often.
//
// Focused, not the full suite (Phase 8a): the full suite takes 35-60 s, and
// the old 30 s limit on it reported a false failure after every edit.
//  - an edited test file: just that file;
//  - any other source file: `vitest related` in the "unit" project (the
//    tests that import it, without the heavy AI simulations in "sim").
// The full suite, sim included, is `npm test` - run it before committing.
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";

let input;
try {
  input = JSON.parse(readFileSync(0, "utf8"));
} catch {
  process.exit(0);
}

const filePath = String(input?.tool_input?.file_path ?? "").replace(/\\/g, "/");

// Only source files feed the test suite; skip CSS/markdown/config edits.
if (!/\/src\/.*\.tsx?$/.test(filePath)) {
  process.exit(0);
}

const isTest = /\.test\.tsx?$/.test(filePath);
const command = isTest
  ? `npx vitest run "${filePath}"`
  : `npx vitest related "${filePath}" --run --project unit --passWithNoTests`;

try {
  // No explicit cwd: rely on this hook process's own inherited working
  // directory (Claude Code launches project hooks from the project root).
  // The JSON payload's `cwd` field isn't used here because its path format
  // isn't guaranteed to match what this platform's Node expects.
  execSync(command, {
    stdio: ["ignore", "pipe", "pipe"],
    // Measured (Ryzen 7 7800X3D, idle): the slowest focused run is ~18 s
    // (an edit to blast-radius/logic.ts or shot.ts: 13-14 files); the slowest
    // single test file ~20 s alone. 90 s leaves room for a busy machine.
    timeout: 90000,
  });
  process.exit(0);
} catch (err) {
  const output = `${err.stdout ?? ""}${err.stderr ?? ""}`;
  const timedOut = err.signal === "SIGTERM" || err.code === "ETIMEDOUT";
  // Use exitCode (not exit()) so the write below is guaranteed to flush
  // before the process terminates - process.exit() can truncate in-flight
  // stdio writes, especially on Windows pipes.
  process.exitCode = 2;
  process.stderr.write(
    (timedOut
      ? `The focused tests for ${filePath} didn't finish within 90 s (\`${command}\`). That's not a test failure; run it by hand or \`npm test\`.\n\n${output}\n`
      : `Tests failed after editing ${filePath} (\`${command}\`):\n\n${output}\n` +
        `Fix the failing test(s) (or the code they're testing) before continuing.\n`),
  );
}
