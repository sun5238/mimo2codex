import { type Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Config } from "../src/config.js";
import { closeDb, getDb, openDb } from "../src/db/index.js";
import { createGenericProvider } from "../src/providers/generic.js";
import { initRegistry } from "../src/providers/registry.js";
import { startServer } from "../src/server.js";

let server: Server | undefined;
let dataDir: string | undefined;

afterEach(async () => {
  vi.unstubAllGlobals();
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server!.close(() => resolve()));
  }
  server = undefined;
  closeDb();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
  dataDir = undefined;
  initRegistry([]);
});

async function requestWithUpstream(body: string, splits: number[]): Promise<string> {
  const provider = createGenericProvider({
    id: "usage-test", baseUrl: "https://upstream.example/v1", envKey: "TEST_API_KEY",
    defaultModel: "test-model", wireApi: "responses", models: [{ id: "test-model" }],
  });
  initRegistry([provider]);
  dataDir = mkdtempSync(join(tmpdir(), "m2c-responses-usage-"));
  openDb(dataDir);
  const cfg = {
    host: "127.0.0.1", port: 0, adminEnabled: true, authMode: "off", dataDir,
    defaultProviderId: "usage-test", userAgent: "mimo2codex/test",
    contextOverflowMode: "passthrough",
    providers: { "usage-test": { baseUrl: provider.defaultBaseUrl, apiKey: "test-key", flags: {} } },
  } as unknown as Config;

  const encoded = new TextEncoder().encode(body);
  const parts = [...splits, encoded.length];
  let offset = 0;
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    if (String(input).startsWith("http://127.0.0.1:")) return realFetch(input, init);
    const upstreamBody = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const end of parts) {
          controller.enqueue(encoded.slice(offset, end));
          offset = end;
        }
        controller.close();
      },
    });
    return new Response(upstreamBody, { headers: { "Content-Type": "text/event-stream" } });
  });

  server = startServer(cfg);
  await new Promise<void>((resolve, reject) => {
    server!.once("error", reject);
    server!.once("listening", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing server port");
  const response = await fetch(`http://127.0.0.1:${address.port}/v1/responses`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: "test-model", input: "hello", stream: true }),
  });
  expect(response.status).toBe(200);
  return response.text();
}

async function loggedTokens(): Promise<{
  prompt_tokens: number | null;
  completion_tokens: number | null;
  total_tokens: number | null;
  cached_tokens: number | null;
}> {
  await vi.waitFor(() => {
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM chat_logs").get()).toEqual({ n: 1 });
  });
  return getDb().prepare(
    "SELECT prompt_tokens, completion_tokens, total_tokens, cached_tokens FROM chat_logs",
  ).get() as Awaited<ReturnType<typeof loggedTokens>>;
}

describe("Responses streaming passthrough usage", () => {
  it("preserves the SSE bytes and records final usage in logs and the 7d rollup", async () => {
    const body =
      'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"hello"}\n\n' +
      'event: response.completed\r\ndata: {"type":"response.completed","response":{"usage":' +
      '{"input_tokens":120,"output_tokens":35,"total_tokens":155,' +
      '"input_tokens_details":{"cached_tokens":80}}}}\r\n\r\n';
    expect(await requestWithUpstream(body, [9, 88, 109, 137, 173])).toBe(body);
    expect(await loggedTokens()).toEqual({
      prompt_tokens: 120, completion_tokens: 35, total_tokens: 155, cached_tokens: 80,
    });
    const stats = getDb().prepare("SELECT SUM(total_tokens) AS total FROM chat_stats_hourly").get();
    expect(stats).toEqual({ total: 155 });
  });

  it("keeps usage unknown when the stream has no final usage", async () => {
    const body = 'event: response.completed\ndata: {"type":"response.completed","response":{}}\n\n';
    expect(await requestWithUpstream(body, [4, 44])).toBe(body);
    expect(await loggedTokens()).toEqual({
      prompt_tokens: null, completion_tokens: null, total_tokens: null, cached_tokens: null,
    });
  });
});
