import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const SCANNED_DIRS = ["app", "components", "context", "hooks", "lib", "modules"];

/**
 * Signing out must only ever end the session on this device.
 *
 * Supabase's default `signOut()` scope is "global", which revokes every session
 * on the account — the same account signed in on another phone, or on another
 * Afu product sharing this project. A session may only end when the user signs
 * out here or revokes that device from the signed-in devices list.
 *
 * There is no exception: no flow in AfuChat, password change included, may end
 * a session other than the one AfuChat itself is signed in with.
 */

function sourceFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (/\.(ts|tsx)$/.test(entry)) out.push(path);
  }
  return out;
}

/**
 * The arguments of every `signOut(` call, so the guard sees what the call
 * actually passes instead of one exact spelling of it. The pattern tolerates
 * `.auth` and `.signOut` split across lines; 200 characters is more than the
 * option object of a sign-out call can take.
 */
function signOutCalls() {
  const calls = [];
  for (const dir of SCANNED_DIRS) {
    for (const file of sourceFiles(join(root, dir))) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/\.auth\s*\.\s*signOut\s*\(/g)) {
        calls.push({
          file: relative(root, file),
          args: source.slice(match.index + match[0].length, match.index + match[0].length + 200),
        });
      }
    }
  }
  return calls;
}

test("no flow signs out globally", () => {
  // A bare `signOut()`, `signOut({})` or `signOut(options)` all take the
  // "global" default, so every call has to name its scope explicitly.
  const withoutScope = {};
  for (const call of signOutCalls()) {
    if (!/^\s*\{\s*scope\s*:/.test(call.args)) {
      withoutScope[call.file] = (withoutScope[call.file] ?? 0) + 1;
    }
  }
  assert.deepEqual(withoutScope, {});
});

test("signing out never targets another product's session", () => {
  // Every Afu product signs in against this same Supabase project, but each
  // sign-in is its own session: AfuChat's sign-out may only end the session
  // AfuChat itself holds, so AfuCloud, AfuMovies and the rest stay signed in.
  // "others" or "global" here would end their sessions too.
  const scopes = new Set();
  for (const call of signOutCalls()) {
    const match = call.args.match(/^\s*\{\s*scope\s*:\s*["']([a-z]+)["']/);
    if (match) scopes.add(match[1]);
  }
  assert.deepEqual([...scopes].sort(), ["local"]);
});
