import { describe, expect, it } from "vitest";
import {
  formValuesToSpec,
  specToFormValues,
} from "../web/src/pages/providers/formValues.js";

describe("provider editor serialization", () => {
  it("preserves the local no-auth mode and distinct upstream id without adding envKey", () => {
    const spec = {
      id: "theta",
      baseUrl: "http://localhost:3030/v1",
      authMode: "none" as const,
      defaultModel: "glm-5.3",
      wireApi: "responses" as const,
      models: [{ id: "glm-5.3", upstreamId: "GLM-5.3" }],
    };
    const roundTrip = formValuesToSpec(specToFormValues(spec));
    expect(roundTrip.authMode).toBe("none");
    expect(roundTrip).not.toHaveProperty("envKey");
    expect(roundTrip.models).toEqual(spec.models);
    expect(roundTrip.wireApi).toBe("responses");
  });
});
