import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { log } from "../src/util/log.js";

import { selectProvider } from "../src/server.js";
import type { Config } from "../src/config.js";
import { initRegistry } from "../src/providers/registry.js";
import { createGenericProvider } from "../src/providers/generic.js";
import { deriveLaneAliases } from "../src/providers/laneAliases.js";
import { BASE_COOLDOWN_MS, recordLane429, recordLaneSuccess, resetBreaker } from "../src/upstream/throttle.js";

// Cross-lane failover at the routing layer: consecutive 429s on the primary
// (lane, model) must flip traffic to a backup. A `base@provider` slug selects
// the preferred provider, not an exclusive provider.

function fakeProvider(id: string, models: string[]): ReturnType<typeof createGenericProvider> {
  return createGenericProvider({
    id,
    baseUrl: `http://${id}.example/v1`,
    envKey: `${id.toUpperCase()}_API_KEY`,
    defaultModel: models[0],
    wireApi: "responses",
    models: models.map((m) => ({ id: m })),
  });
}

function fakeConfig(ids: string[]): Config {
  const providers: Record<string, unknown> = {};
  for (const id of ids) {
    providers[id] = { baseUrl: `http://${id}.example/v1`, apiKey: "k", flags: {} };
  }
  return { providers, defaultProviderId: ids[0] } as unknown as Config;
}

describe("selectProvider × lane breaker", () => {
  afterEach(() => vi.restoreAllMocks());
  beforeEach(() => {
    const generics = [
      fakeProvider("alpha", ["shared-model", "solo-model"]),
      fakeProvider("beta", ["shared-model"]),
    ];
    deriveLaneAliases(generics);
    initRegistry(generics);
    resetBreaker();
  });

  it("routes bare and @lane slugs to their lanes by default", () => {
    const cfg = fakeConfig(["alpha", "beta"]);
    expect(selectProvider("shared-model", cfg, null).provider.id).toBe("alpha");
    expect(selectProvider("shared-model@beta", cfg, null).provider.id).toBe("beta");
  });

  it("logs actual backup routes and all-blocked routes, without normal route noise", () => {
    const info = vi.spyOn(log, "info").mockImplementation(() => {});
    const warn = vi.spyOn(log, "warn").mockImplementation(() => {});
    const cfg = fakeConfig(["alpha", "beta"]);
    selectProvider("shared-model@beta", cfg);
    expect(info).not.toHaveBeenCalled();
    recordLane429("beta", "shared-model");
    recordLane429("beta", "shared-model");
    selectProvider("shared-model@beta", cfg);
    expect(info).toHaveBeenLastCalledWith("upstream failover route selected", {
      clientModel: "shared-model@beta", preferredProvider: "beta", actualProvider: "alpha",
      upstreamModel: "shared-model", reason: "preferred_provider_in_cooldown",
    });
    recordLane429("alpha", "shared-model");
    recordLane429("alpha", "shared-model");
    selectProvider("shared-model@beta", cfg);
    expect(warn).toHaveBeenCalledWith("upstream route has no available candidate", {
      clientModel: "shared-model@beta", preferredProvider: "beta", actualProvider: "beta",
      upstreamModel: "shared-model", reason: "all_candidates_in_cooldown", candidates: ["beta", "alpha"],
    });
  });

  it("fails a bare name over to the backup lane once the primary (lane, model) is OPEN", () => {
    const cfg = fakeConfig(["alpha", "beta"]);
    recordLane429("alpha", "shared-model");
    recordLane429("alpha", "shared-model");
    const routed = selectProvider("shared-model", cfg, null);
    expect(routed.provider.id).toBe("beta");
    expect(routed.upstreamModel).toBe("shared-model");
  });

  it("a model without backup keeps routing its primary (transparent 429)", () => {
    const cfg = fakeConfig(["alpha", "beta"]);
    recordLane429("alpha", "solo-model");
    recordLane429("alpha", "solo-model");
    expect(selectProvider("solo-model", cfg, null).provider.id).toBe("alpha");
  });

  it("all lanes OPEN → bare name falls back to primary", () => {
    const cfg = fakeConfig(["alpha", "beta"]);
    for (const lane of ["alpha", "beta"]) {
      recordLane429(lane, "shared-model");
      recordLane429(lane, "shared-model");
    }
    expect(selectProvider("shared-model", cfg, null).provider.id).toBe("alpha");
  });

  it("an explicit @lane slug fails over when its preferred lane is OPEN", () => {
    const cfg = fakeConfig(["alpha", "beta"]);
    recordLane429("beta", "shared-model");
    recordLane429("beta", "shared-model");
    expect(selectProvider("shared-model@beta", cfg, null).provider.id).toBe("alpha");
    recordLaneSuccess("beta", "shared-model");
    expect(selectProvider("shared-model@beta", cfg, null).provider.id).toBe("beta");
  });

  it("all lanes OPEN returns the explicitly preferred provider, not registry primary", () => {
    for (const id of ["alpha", "beta"]) {
      recordLane429(id, "shared-model");
      recordLane429(id, "shared-model");
    }
    expect(selectProvider("shared-model@beta", fakeConfig(["alpha", "beta"])).provider.id).toBe("beta");
  });

  it("does not replace a preferred solo model with a different model", () => {
    recordLane429("alpha", "solo-model");
    recordLane429("alpha", "solo-model");
    expect(selectProvider("solo-model@alpha", fakeConfig(["alpha", "beta"])).upstreamModel).toBe("solo-model");
  });

  it("probes the preferred provider again when its cooldown expires", () => {
    const now = Date.now() - BASE_COOLDOWN_MS - 1;
    recordLane429("beta", "shared-model", now);
    recordLane429("beta", "shared-model", now);
    expect(selectProvider("shared-model@beta", fakeConfig(["alpha", "beta"])).provider.id).toBe("beta");
  });

  it("skips a backup without a configured runtime", () => {
    recordLane429("beta", "shared-model");
    recordLane429("beta", "shared-model");
    expect(selectProvider("shared-model@beta", fakeConfig(["beta"])).provider.id).toBe("beta");
  });

  it("does not use a different canonical model merely because its alias matches", () => {
    const alpha = fakeProvider("alpha", ["shared-model"]);
    const beta = fakeProvider("beta", ["other-model"]);
    beta.builtinModels[0].aliases = ["shared-model"];
    deriveLaneAliases([alpha, beta]);
    initRegistry([alpha, beta]);
    recordLane429("alpha", "shared-model");
    recordLane429("alpha", "shared-model");
    expect(selectProvider("shared-model@alpha", fakeConfig(["alpha", "beta"])).provider.id).toBe("alpha");
  });
});
