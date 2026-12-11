import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../lib/chunkLoadRecovery.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText;
const chunkLoadRecovery = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`
);
const { isChunkLoadFailure, isWebRuntime, recoverFromChunkLoadFailure, RELOAD_MIN_INTERVAL_MS } =
  chunkLoadRecovery;

function installBrowser({ sessionStorage } = {}) {
  const store = new Map();
  let reloads = 0;
  globalThis.document = {};
  globalThis.window = {
    sessionStorage:
      sessionStorage ??
      {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => store.set(key, String(value)),
      },
    location: {
      reload: () => {
        reloads += 1;
      },
    },
  };
  return { reloads: () => reloads };
}

function uninstallBrowser() {
  delete globalThis.window;
  delete globalThis.document;
}

test("detects a failed Metro async require", () => {
  const error = new Error(
    "Loading module https://security-audit.afuchat.pages.dev/_expo/static/js/web/__shared-69b2f6f75743469f-27c354fb5f49314b7b60753e865dd2be.js failed.",
  );
  error.name = "AsyncRequireError";
  assert.equal(isChunkLoadFailure(error), true);
  assert.equal(
    isChunkLoadFailure({ message: "Loading module https://example.test/chunk.js failed." }),
    true,
  );
});

test("detects browser dynamic import and webpack chunk failures", () => {
  assert.equal(
    isChunkLoadFailure(new TypeError("Failed to fetch dynamically imported module: /chunk.js")),
    true,
  );
  assert.equal(isChunkLoadFailure(new Error("Importing a module script failed.")), true);
  assert.equal(isChunkLoadFailure(new Error("Loading chunk 42 failed.")), true);
});

test("does not mistake application errors for stale chunks", () => {
  assert.equal(isChunkLoadFailure(new Error("Invalid verification code")), false);
  assert.equal(isChunkLoadFailure(new TypeError("Cannot read properties of undefined")), false);
  assert.equal(isChunkLoadFailure(undefined), false);
});

test("reloads once, then waits before trying again", () => {
  const browser = installBrowser();
  try {
    assert.equal(isWebRuntime(), true);
    const start = 1_000_000;
    assert.equal(recoverFromChunkLoadFailure(start), true);
    assert.equal(browser.reloads(), 1);

    // A second failure right after the reload must not loop.
    assert.equal(recoverFromChunkLoadFailure(start + 1_000), false);
    assert.equal(browser.reloads(), 1);

    // After the guard window a new stale-chunk failure may reload again.
    assert.equal(recoverFromChunkLoadFailure(start + RELOAD_MIN_INTERVAL_MS), true);
    assert.equal(browser.reloads(), 2);
  } finally {
    uninstallBrowser();
  }
});

test("never reloads outside a browser document or without session storage", () => {
  uninstallBrowser();
  assert.equal(isWebRuntime(), false);
  assert.equal(recoverFromChunkLoadFailure(), false);

  const browser = installBrowser({
    sessionStorage: {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    },
  });
  try {
    assert.equal(recoverFromChunkLoadFailure(), false);
    assert.equal(browser.reloads(), 0);
  } finally {
    uninstallBrowser();
  }
});
