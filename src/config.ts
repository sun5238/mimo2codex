import { byShortcut, isProviderId, PROVIDER_LIST, PROVIDERS } from "./providers/registry.js";
import { isLoopbackUpstream } from "./providers/generic.js";
import type { Provider, ProviderId, ProviderRuntime } from "./providers/types.js";
import { resolveDataDir } from "./db/dataDir.js";
import type { ContextOverflowMode } from "./upstream/openaiCompatClient.js";
import { parseLogBodyMode, parseLogRetentionDays, type LogBodyMode } from "./logging/settings.js";

// Documentation URLs surfaced in "missing API key" errors. Built-ins are
// hardcoded here so error messages stay user-friendly; generic providers
// supply their own via Provider.docsUrl.
const BUILTIN_DOCS_URL: Record<string, string> = {
  mimo: "https://platform.xiaomimimo.com/#/console/api-keys",
  deepseek: "https://platform.deepseek.com/api_keys",
};

export interface Config {
  host: string;
  port: number;
  baseUrl: string;            // resolved base url for the default provider
  apiKey: string;             // resolved api key for the default provider
  exposeReasoning: boolean;
  verbose: boolean;
  userAgent: string;
  defaultProviderId: ProviderId;
  providers: Record<ProviderId, ProviderRuntime | null>;
  // Convenience: same as providers[defaultProviderId]!.flags.isTokenPlan
  // when default is mimo. Kept on Config for log-banner ergonomics.
  isTokenPlan: boolean;
  dataDir: string;
  adminEnabled: boolean;
  // Set ONLY when admin was force-disabled at startup because the SQLite
  // native module failed to load (openDb threw) — NOT when the user opted out
  // via --no-admin / MIMO2CODEX_NO_ADMIN (those leave this undefined). Lets
  // server.ts tell "admin crashed" apart from "admin intentionally off" and
  // serve a clear diagnostic on /admin/ instead of a confusing `no route` 404.
  // See cli.ts openDb catch + server.ts admin routing.
  adminDisabledReason?: { message: string; likelyBinding: boolean; dataDir: string };
  // How to render upstream 400s identified as "context window exceeded".
  // "friendly" (default): rewrite to a bilingual hint that points users at
  // codex's /compact command. "passthrough": forward the raw upstream error.
  // Controlled via MIMO2CODEX_CONTEXT_OVERFLOW_MODE.
  contextOverflowMode: ContextOverflowMode;
  // --disable-thinking CLI flag (or MIMO2CODEX_DISABLE_THINKING env)。三态：
  //   true  → CLI/env 显式开启了"关思考"
  //   false → CLI/env 显式 --reasoning（等同 --no-disable-thinking）/未来留口
  //   undefined → 未显式设置，让运行时读 settings DB（admin UI 控制）
  // server.ts 的 resolveDisableThinking() 实现 CLI > settings > false 的优先级。
  disableThinkingFromCli?: boolean;
  // --web-search CLI flag (or MIMO2CODEX_WEB_SEARCH env)。三态，同 disableThinking：
  //   true → 显式打开"向上游转发 web_search"  /  false → 显式关闭  /  undefined → 读 settings DB。
  // 默认关闭（MiMo 联网插件单独计费、默认不开通）。server.ts 的 resolveWebSearchEnabled()
  // 实现 CLI/env > settings(mimo.webSearchEnabled) > false 的优先级。
  webSearchFromCli?: boolean;
  // Authentication mode. "off" (default for the native CLI binary) keeps the
  // historic local-only behavior: /admin/* and /v1/* are fully open, no users,
  // no sessions, no per-request key checks. "on" (default in the Docker image
  // via ENV MIMO2CODEX_AUTH=on) enforces session cookies on /admin/* and
  // bearer tokens on /v1/*, and exposes the bootstrap/login/users/BYOK
  // surfaces. The new tables exist in both modes; "off" simply doesn't
  // populate or consult them.
  authMode: "off" | "on";
  // When true the session cookie is marked Secure (HTTPS-only). Defaults
  // to false; deployers behind nginx/caddy set MIMO2CODEX_COOKIE_SECURE=1.
  cookieSecure: boolean;
  // Suppress the "model fallback applied" info log when Codex sends a model id
  // that differs from the provider's catalog (e.g. "gpt-5.4" → "mimo-v2.5-pro").
  //   true/false → env MIMO2CODEX_SILENT_REWRITE explicitly set, forces it
  //   undefined  → runtime reads settings DB (admin UI toggle), default silent
  // server.ts resolveSilentRewrite() implements env > settings > true.
  silentRewriteFromCli?: boolean;
  logBodyModeFromCli?: LogBodyMode;
  logRetentionDaysFromCli?: number | null;
}

const DEFAULTS = {
  host: "127.0.0.1",
  port: 8788,
};

export interface ParsedArgs {
  host?: string;
  port?: number;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  exposeReasoning?: boolean;
  verbose?: boolean;
  envKey?: boolean;
  dataDir?: string;
  noAdmin?: boolean;
  noLoadEnv?: boolean;
  noUpdateCheck?: boolean;
  disableThinking?: boolean;
  webSearch?: boolean;
  authMode?: "off" | "on";
  logBodyMode?: LogBodyMode;
  logRetentionDays?: number | null;
  positional: string[];
  showHelp: boolean;
  showVersion: boolean;
}

export function parseArgv(argv: string[]): ParsedArgs {
  const out: ParsedArgs = { positional: [], showHelp: false, showVersion: false };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = (): string => {
      const v = argv[i + 1];
      if (v === undefined) throw new Error(`flag ${a} requires a value`);
      i++;
      return v;
    };
    switch (a) {
      case "--port":
      case "-p":
        out.port = Number(next());
        if (Number.isNaN(out.port)) throw new Error("--port must be a number");
        break;
      case "--host":
        out.host = next();
        break;
      case "--base-url":
      case "--baseurl":
        out.baseUrl = next();
        break;
      case "--api-key":
        out.apiKey = next();
        break;
      case "--model":
        out.model = next();
        break;
      case "--no-reasoning":
        out.exposeReasoning = false;
        break;
      case "--reasoning":
        out.exposeReasoning = true;
        break;
      case "--verbose":
      case "-v":
        out.verbose = true;
        break;
      case "--env-key":
        out.envKey = true;
        break;
      case "--data-dir":
        out.dataDir = next();
        break;
      case "--no-admin":
        out.noAdmin = true;
        break;
      case "--no-load-env":
        out.noLoadEnv = true;
        break;
      case "--no-update-check":
        out.noUpdateCheck = true;
        break;
      case "--disable-thinking":
        out.disableThinking = true;
        break;
      case "--web-search":
        out.webSearch = true;
        break;
      case "--no-web-search":
        out.webSearch = false;
        break;
      case "--auth": {
        const v = next().toLowerCase();
        if (v !== "on" && v !== "off") {
          throw new Error("--auth must be 'on' or 'off'");
        }
        out.authMode = v;
        break;
      }
      case "--log-body-mode": {
        const mode = parseLogBodyMode(next());
        if (!mode) throw new Error("--log-body-mode must be one of: full, errors-only, off");
        out.logBodyMode = mode;
        break;
      }
      case "--log-retention-days": {
        const parsed = parseLogRetentionDays(next());
        if (parsed === undefined) {
          throw new Error("--log-retention-days must be a positive integer or 0 to disable");
        }
        out.logRetentionDays = parsed;
        break;
      }
      case "--help":
      case "-h":
        out.showHelp = true;
        break;
      case "--version":
      case "-V":
        out.showVersion = true;
        break;
      default:
        if (a.startsWith("--")) {
          throw new Error(`unknown flag: ${a}`);
        }
        out.positional.push(a);
    }
  }
  return out;
}

// An empty / whitespace-only base-url override (from env or CLI) means "use the
// default", not "use an empty host". The desktop Settings intentionally writes
// MIMO_BASE_URL= (empty) when the field is left blank (App.tsx clears fields by
// writing them back empty), so without this the empty string wins the `??` chain
// below and pins the upstream to "" — leaving the banner's `upstream:` blank and
// every request hostless. Collapse blanks to undefined so the fallback chain
// (key-based inference → defaultBaseUrl) runs.
function blankToUndefined(v: string | undefined): string | undefined {
  const t = v?.trim();
  return t ? t : undefined;
}

function resolveProviderRuntime(
  provider: Provider,
  isDefault: boolean,
  parsed: ParsedArgs,
  env: NodeJS.ProcessEnv
): ProviderRuntime | null {
  // CLI --api-key / --base-url apply only to the default provider.
  const apiKeyFromCli = isDefault ? parsed.apiKey : undefined;
  const baseUrlFromCli = isDefault ? parsed.baseUrl : undefined;

  const noAuth = provider.envKeys.length === 0;
  let apiKey = noAuth ? "" : apiKeyFromCli;
  if (!apiKey) {
    for (const k of provider.envKeys) {
      const v = env[k];
      if (v) {
        apiKey = v;
        break;
      }
    }
  }
  if (!apiKey && !noAuth) return null;
  const resolvedKey = apiKey ?? "";

  // Priority: CLI --base-url > env > key-based inference > defaultBaseUrl.
  // Key-based inference handles MiMo's tp-* / sk-* tiers — using the wrong
  // host with a tp-* key 401s, so this auto-switches to the right one when
  // the user hasn't overridden it explicitly.
  const baseUrl =
    blankToUndefined(baseUrlFromCli) ??
    blankToUndefined(env[provider.baseUrlEnv]) ??
    provider.inferBaseUrlFromKey?.(resolvedKey) ??
    provider.defaultBaseUrl;
  if (noAuth && !isLoopbackUpstream(baseUrl)) {
    throw new Error(`provider "${provider.id}" with authMode none requires a loopback base URL`);
  }
  return {
    apiKey: resolvedKey,
    baseUrl,
    flags: provider.detectFlags(resolvedKey, baseUrl),
  };
}

export function buildConfig(parsed: ParsedArgs, env: NodeJS.ProcessEnv, version: string): Config {
  const exposeReasoningEnv = env.MIMO2CODEX_NO_REASONING ? false : true;
  const verboseValue = env.MIMO2CODEX_VERBOSE?.trim().toLowerCase();
  const verboseEnv = verboseValue === "1" || verboseValue === "true";

  // Resolve default provider. --model accepts either a known shortcut ("ds")
  // or a full provider id ("deepseek"). Default = mimo.
  let defaultProviderId: ProviderId = "mimo";
  if (parsed.model) {
    const p = byShortcut(parsed.model);
    if (!p) {
      const known = PROVIDER_LIST.map((x) => `${x.shortcut} (${x.id})`).join(", ");
      throw new Error(`unknown --model "${parsed.model}". Known providers: ${known}`);
    }
    defaultProviderId = p.id;
  } else if (env.MIMO2CODEX_DEFAULT_PROVIDER) {
    if (!isProviderId(env.MIMO2CODEX_DEFAULT_PROVIDER)) {
      throw new Error(
        `MIMO2CODEX_DEFAULT_PROVIDER must be one of: ${PROVIDER_LIST.map((p) => p.id).join(", ")}`
      );
    }
    defaultProviderId = env.MIMO2CODEX_DEFAULT_PROVIDER;
  }

  // Resolve runtime for every registered provider (built-ins + any generic
  // providers loaded via initRegistry). Runtime is null when no key is
  // available; the registry stays populated so per-request model-based
  // routing can still recognize the provider's catalog.
  const providers: Record<ProviderId, ProviderRuntime | null> = Object.fromEntries(
    PROVIDER_LIST.map((p) => [p.id, null])
  );
  for (const p of PROVIDER_LIST) {
    providers[p.id] = resolveProviderRuntime(p, p.id === defaultProviderId, parsed, env);
  }

  const defaultRuntime = providers[defaultProviderId];
  if (!defaultRuntime) {
    const def = PROVIDERS[defaultProviderId];
    const envHint = def.envKeys.join(" or ");
    const docsUrl = def.docsUrl ?? BUILTIN_DOCS_URL[def.id];
    const docs = docsUrl
      ? `Get one at ${docsUrl}`
      : `Configure baseUrl + envKey in your providers.json entry for "${def.id}".`;
    throw new Error(
      `missing API key for ${def.displayName} — set ${envHint} env var or pass --api-key. ${docs}`
    );
  }

  const portFromEnv = env.MIMO2CODEX_PORT ? Number(env.MIMO2CODEX_PORT) : undefined;
  if (portFromEnv !== undefined && Number.isNaN(portFromEnv)) {
    throw new Error("MIMO2CODEX_PORT must be a number");
  }

  const adminEnabled = parsed.noAdmin
    ? false
    : env.MIMO2CODEX_NO_ADMIN
      ? false
      : true;
  const dataDir = adminEnabled ? resolveDataDir(parsed.dataDir, env) : "";

  const overflowEnv = env.MIMO2CODEX_CONTEXT_OVERFLOW_MODE?.toLowerCase();
  const contextOverflowMode: ContextOverflowMode =
    overflowEnv === "passthrough" ? "passthrough" : "friendly";
  const logBodyModeFromCli =
    parsed.logBodyMode ?? parseLogBodyMode(env.MIMO2CODEX_LOG_BODY_MODE) ?? undefined;
  const logRetentionDaysFromCli =
    parsed.logRetentionDays ?? parseLogRetentionDays(env.MIMO2CODEX_LOG_RETENTION_DAYS);

  // CLI flag 优先，否则看 env (MIMO2CODEX_DISABLE_THINKING=1)，否则留 undefined
  // 让 server 运行时读 settings DB（让 admin UI 改完立刻生效，无需重启）。
  const disableThinkingFromCli: boolean | undefined =
    parsed.disableThinking ??
    (env.MIMO2CODEX_DISABLE_THINKING === "1" || env.MIMO2CODEX_DISABLE_THINKING === "true"
      ? true
      : undefined);

  // --web-search / --no-web-search > MIMO2CODEX_WEB_SEARCH=1|0 > undefined (read
  // settings DB). Default OFF — the MiMo Web Search Plugin is separately billed
  // and off by default, so forwarding web_search unprompted 400s.
  const webSearchFromCli: boolean | undefined =
    parsed.webSearch ??
    (env.MIMO2CODEX_WEB_SEARCH === "1" || env.MIMO2CODEX_WEB_SEARCH === "true"
      ? true
      : env.MIMO2CODEX_WEB_SEARCH === "0" || env.MIMO2CODEX_WEB_SEARCH === "false"
        ? false
        : undefined);

  // --auth on|off > MIMO2CODEX_AUTH=on|1|true|off|0|false > "off" default.
  // Docker images flip this to "on" via ENV in the Dockerfile, so containers
  // are secure by default while npm/local CLI users keep the zero-auth UX.
  const authMode: "off" | "on" = resolveAuthMode(parsed.authMode, env);

  return {
    host: parsed.host ?? env.MIMO2CODEX_HOST ?? DEFAULTS.host,
    port: parsed.port ?? portFromEnv ?? DEFAULTS.port,
    baseUrl: defaultRuntime.baseUrl,
    apiKey: defaultRuntime.apiKey,
    exposeReasoning: parsed.exposeReasoning ?? exposeReasoningEnv,
    verbose: parsed.verbose ?? verboseEnv,
    userAgent: `mimo2codex/${version}`,
    defaultProviderId,
    providers,
    isTokenPlan: !!defaultRuntime.flags.isTokenPlan,
    dataDir,
    adminEnabled,
    contextOverflowMode,
    disableThinkingFromCli,
    webSearchFromCli,
    authMode,
    cookieSecure: env.MIMO2CODEX_COOKIE_SECURE === "1" || env.MIMO2CODEX_COOKIE_SECURE === "true",
    silentRewriteFromCli:
      env.MIMO2CODEX_SILENT_REWRITE === "1" || env.MIMO2CODEX_SILENT_REWRITE === "true"
        ? true
        : env.MIMO2CODEX_SILENT_REWRITE === "0" || env.MIMO2CODEX_SILENT_REWRITE === "false"
          ? false
          : undefined,
    logBodyModeFromCli,
    logRetentionDaysFromCli,
  };
}

function resolveAuthMode(
  fromCli: "off" | "on" | undefined,
  env: NodeJS.ProcessEnv
): "off" | "on" {
  if (fromCli) return fromCli;
  const raw = env.MIMO2CODEX_AUTH?.toLowerCase().trim();
  if (raw === "on" || raw === "1" || raw === "true" || raw === "yes") return "on";
  if (raw === "off" || raw === "0" || raw === "false" || raw === "no") return "off";
  return "off";
}
