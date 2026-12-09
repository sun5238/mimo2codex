import { describe, expect, it } from "vitest";
import { createResponsesUsageTracker } from "../src/upstream/responsesUsage.js";

function feedInPieces(text: string, splits: number[]): ReturnType<ReturnType<typeof createResponsesUsageTracker>["finish"]> {
  const tracker = createResponsesUsageTracker();
  const bytes = new TextEncoder().encode(text);
  let start = 0;
  for (const end of [...splits, bytes.length]) {
    tracker.feed(bytes.slice(start, end));
    start = end;
  }
  return tracker.finish();
}

describe("Responses usage from SSE", () => {
  it("uses the last final response with usage even without an event header", () => {
    const stream =
      'data: {"type":"response.completed","response":{"usage":{' +
      '"input_tokens":12,"output_tokens":3,"total_tokens":15}}}\n\n' +
      'data: {"type":"response.completed","response":{"usage":{' +
      '"input_tokens":22,"output_tokens":4,"total_tokens":26}}}\n\n';
    expect(feedInPieces(stream, [1, 17, 105, 155])).toEqual({
      input_tokens: 22, output_tokens: 4, total_tokens: 26, cached_tokens: null,
    });
  });

  it("ignores nonfinal and malformed events, preserving known usage", () => {
    const stream =
      'event: response.output_text.delta\ndata: {"response":{"usage":{' +
      '"total_tokens":999}}}\n\n' +
      'event: response.incomplete\ndata: {"response":{"usage":{' +
      '"input_tokens":5,"output_tokens":2,"total_tokens":7}}}\n\n' +
      'event: response.completed\ndata: not-json\n\n';
    expect(feedInPieces(stream, [20, 91, 164])).toEqual({
      input_tokens: 5, output_tokens: 2, total_tokens: 7, cached_tokens: null,
    });
  });

  it("does not accept invalid usage values as counted tokens", () => {
    const stream =
      'event: response.completed\ndata: {"response":{"usage":{' +
      '"input_tokens":"10","output_tokens":-1,"total_tokens":null}}}\n\n';
    expect(feedInPieces(stream, [70])).toBeNull();
  });
});
