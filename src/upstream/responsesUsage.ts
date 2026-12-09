import { createParser } from "eventsource-parser";

export interface ResponsesStreamUsage {
  input_tokens: number | null;
  output_tokens: number | null;
  total_tokens: number | null;
  cached_tokens: number | null;
}

const FINAL_EVENTS = new Set(["response.completed", "response.incomplete", "response.failed"]);

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function tokenCount(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

// Observe the SSE stream as it passes through; the caller owns forwarding the
// original bytes and does not need to buffer the full response body.
export function createResponsesUsageTracker(): {
  feed: (bytes: Uint8Array) => void;
  finish: () => ResponsesStreamUsage | null;
} {
  let usage: ResponsesStreamUsage | null = null;
  let parsingFailed = false;
  const decoder = new TextDecoder();
  const parser = createParser({
    onEvent(event) {
      if (event.event && !FINAL_EVENTS.has(event.event)) return;
      try {
        const payload = object(JSON.parse(event.data));
        if (!FINAL_EVENTS.has(event.event || String(payload?.type))) return;
        const responseUsage = object(object(payload?.response)?.usage);
        if (!responseUsage) return;
        const input = tokenCount(responseUsage.input_tokens);
        const output = tokenCount(responseUsage.output_tokens);
        const total = tokenCount(responseUsage.total_tokens);
        if (input === null && output === null && total === null) return;
        usage = {
          input_tokens: input,
          output_tokens: output,
          total_tokens: total,
          cached_tokens: tokenCount(object(responseUsage.input_tokens_details)?.cached_tokens),
        };
      } catch {
        // A malformed upstream event must not interrupt raw passthrough.
      }
    },
  });
  return {
    feed(bytes) {
      if (parsingFailed) return;
      try {
        parser.feed(decoder.decode(bytes, { stream: true }));
      } catch {
        parsingFailed = true;
      }
    },
    finish() {
      if (!parsingFailed) {
        try {
          parser.feed(decoder.decode());
        } catch {
          // Forwarded bytes are still valid; only the usage is best-effort.
        }
      }
      return usage;
    },
  };
}
