import type { Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Config } from "../src/config.js";
import { createGenericProvider } from "../src/providers/generic.js";
import { deriveLaneAliases } from "../src/providers/laneAliases.js";
import { initRegistry } from "../src/providers/registry.js";
import { startServer } from "../src/server.js";
import { resetBreaker } from "../src/upstream/throttle.js";

let server: Server | undefined;

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server!.close(() => resolve()));
  }
  server = undefined;
  initRegistry([]);
  resetBreaker();
});

describe("Responses gateway GLM primary/backup", () => {
  it.each([false, true])("fails preferred GLM over after two 429s (stream=%s)", async (stream) => {
    const providers = [
      createGenericProvider({
        id: "anoe", baseUrl: "https://primary.example/v1", envKey: "ANOE_API_KEY",
        defaultModel: "glm-5.3", wireApi: "responses", models: [{ id: "glm-5.3" }],
      }),
      createGenericProvider({
        id: "theta", baseUrl: "http://localhost:3030/v1", authMode: "none",
        defaultModel: "glm-5.3", wireApi: "responses",
        models: [{ id: "glm-5.3", upstreamId: "GLM-5.3" }],
      }),
    ];
    deriveLaneAliases(providers);
    initRegistry(providers);
    resetBreaker();
    vi.stubEnv("MIMO2CODEX_UPSTREAM_MAX_RETRIES", "0");
    const cfg = {
      host: "127.0.0.1", port: 0, adminEnabled: false, authMode: "off", dataDir: "",
      defaultProviderId: "anoe", userAgent: "mimo2codex/test",
      contextOverflowMode: "passthrough",
      providers: {
        anoe: { baseUrl: providers[0].defaultBaseUrl, apiKey: "test-key", flags: {} },
        theta: { baseUrl: providers[1].defaultBaseUrl, apiKey: "", flags: {} },
      },
    } as unknown as Config;
    const realFetch = globalThis.fetch;
    const calls: { url: string; model: string; headers: RequestInit["headers"] }[] = [];
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("http://127.0.0.1:")) return realFetch(input, init);
      calls.push({ url, model: JSON.parse(init!.body as string).model, headers: init!.headers });
      if (url.startsWith("https://primary.example")) {
        return new Response("rate limited", { status: 429 });
      }
      return stream
        ? new Response('event: response.completed\ndata: {"type":"response.completed"}\n\n', {
          headers: { "Content-Type": "text/event-stream" },
        })
        : Response.json({ id: "resp_backup", model: "GLM-5.3", output: [] });
    });
    server = startServer(cfg);
    await new Promise<void>((resolve, reject) => {
      server!.once("error", reject);
      server!.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("missing server port");
    const request = (model: string) => fetch(`http://127.0.0.1:${address.port}/v1/responses`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, input: "hello", stream }),
    });
    for (let i = 0; i < 2; i++) {
      const response = await request("glm-5.3@anoe");
      expect(response.status).toBe(429);
      expect(response.headers.get("Retry-After")).toBe("20");
      await response.text();
    }
    const backup = await request("glm-5.3@anoe");
    expect(backup.status).toBe(200);
    expect(await backup.text()).toContain(stream ? "response.completed" : "resp_backup");
    expect(calls.map((call) => call.model)).toEqual(["glm-5.3", "glm-5.3", "GLM-5.3"]);
    expect(calls[2].url).toBe("http://localhost:3030/v1/responses");
    expect(calls[2].headers).not.toHaveProperty("Authorization");
    const preferredBackup = await request("glm-5.3@theta");
    expect(preferredBackup.status).toBe(200);
    await preferredBackup.text();
    expect(calls[3].url).toBe("http://localhost:3030/v1/responses");
  });
});
