import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../lib/networkFailure.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText;
const networkFailure = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`
);
const { isRecoverableRequestFailure, shouldMarkNetworkUnavailable } = networkFailure;

test("classifies common transport failures as recoverable", () => {
  assert.equal(isRecoverableRequestFailure(new TypeError("Network request failed")), true);
  assert.equal(isRecoverableRequestFailure(new TypeError("Failed to fetch")), true);
  assert.equal(
    isRecoverableRequestFailure(new Error("Possible Unhandled Promise Rejection: fetch failed")),
    true,
  );
  assert.equal(
    isRecoverableRequestFailure({ cause: new TypeError("Load failed") }),
    true,
  );
});

test("classifies canceled requests and transient gateway responses as recoverable", () => {
  assert.equal(isRecoverableRequestFailure({ name: "AbortError" }), true);
  assert.equal(isRecoverableRequestFailure({ status: 503 }), true);
  assert.equal(isRecoverableRequestFailure({ status: 500 }), true);
  assert.equal(isRecoverableRequestFailure({ status: 0 }), true);
  assert.equal(isRecoverableRequestFailure({ response: { status: 429 } }), true);
});

test("does not mistake application and validation errors for network failures", () => {
  assert.equal(isRecoverableRequestFailure(new Error("Invalid verification code")), false);
  assert.equal(isRecoverableRequestFailure(new TypeError("Cannot read properties of undefined")), false);
  assert.equal(isRecoverableRequestFailure({ status: 403, message: "Not authorized" }), false);
});

test("only transport and gateway failures mark the app connection unavailable", () => {
  assert.equal(shouldMarkNetworkUnavailable(new TypeError("Network request failed")), true);
  assert.equal(shouldMarkNetworkUnavailable({ status: 503 }), true);
  assert.equal(shouldMarkNetworkUnavailable({ status: 0 }), true);
  assert.equal(shouldMarkNetworkUnavailable({ status: 429 }), false);
  assert.equal(shouldMarkNetworkUnavailable({ name: "AbortError" }), false);
  assert.equal(shouldMarkNetworkUnavailable(new Error("Invalid verification code")), false);
});
