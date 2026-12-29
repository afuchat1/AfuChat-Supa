import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const SCANNED_DIRS = ["app", "components", "context", "lib", "modules"];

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

test("no flow signs out globally", () => {
  const bare = {};
  for (const dir of SCANNED_DIRS) {
    for (const file of sourceFiles(join(root, dir))) {
      const source = readFileSync(file, "utf8");
      // A bare `signOut()` takes the "global" default; anything passing an
      // explicit scope is device-local (or deliberately chosen).
      const count = source.match(/\.auth\.signOut\(\s*\)/g)?.length ?? 0;
      if (count > 0) bare[relative(root, file)] = count;
    }
  }
  assert.deepEqual(bare, {});
});

test("signing out never targets another product's session", () => {
  // Every Afu product signs in against this same Supabase project, but each
  // sign-in is its own session: AfuChat's sign-out may only end the session
  // AfuChat itself holds, so AfuCloud, AfuMovies and the rest stay signed in.
  // "others" or "global" here would end their sessions too.
  const scopes = new Set();
  for (const dir of SCANNED_DIRS) {
    for (const file of sourceFiles(join(root, dir))) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/\.auth\.signOut\(\s*\{[^}]*scope:\s*["']([a-z]+)["']/g)) {
        scopes.add(match[1]);
      }
    }
  }
  assert.deepEqual([...scopes].sort(), ["local"]);
});
