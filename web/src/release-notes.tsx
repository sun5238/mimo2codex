// Release notes shown in the "What's New" modal on admin first-load after a
// version bump. Maintained as a hand-rolled data file (TSX, not JSON, so we
// can drop in icons and the occasional ReactNode without losing TS safety).
//
// How to add an entry when you ship a new version:
//   1. Bump package.json `version` (via `npm run release:patch` etc.).
//   2. Update doc/tag-log{,.zh}.md as before (the WhatsNew modal complements
//      tag-log, it does not replace it).
//   3. Prepend a new `ReleaseNote` to RELEASE_NOTES below. Most recent first.
//      The modal auto-shows it to users whose lastSeenVersion is below it.
//
// Keep entries user-facing and SHORT — one line per change. The full prose
// lives in doc/tag-log.{md,zh.md}; here we mirror every tag-log change briefly
// so the modal stays scannable. We keep ONLY the latest version's entry.

import type { ReactNode } from "react";

export interface BilingualText {
  en: string;
  zh: string;
}

export interface ReleaseHighlight {
  icon?: ReactNode;
  /** Section badge: "new" | "improved" | "fixed" | "doc" */
  kind?: "new" | "improved" | "fixed" | "doc";
  title: BilingualText;
  description: BilingualText;
  /** Plain-text breadcrumb so users can find the new feature themselves. */
  location?: BilingualText;
  /** Optional CTA. ctaPath wins → react-router navigate; else ctaHref opens new tab. */
  ctaLabel?: BilingualText;
  ctaPath?: string;
  ctaHref?: string;
}

export interface ReleaseNote {
  version: string; // semver "0.4.2"
  date: string;    // "2026-05-21" ISO
  title: BilingualText;
  summary?: BilingualText;
  /** Optional hero image for the release (shown under the summary). */
  image?: { src: string; alt: BilingualText };
  highlights: ReleaseHighlight[];
}

// ── Entries ──────────────────────────────────────────────────────────────
// Most recent first. We keep ONLY the latest version here so the in-app
// "What's new" modal stays tight — older release detail lives in
// doc/tag-log.{md,zh.md} for users who want the full history.
export const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: "0.5.29",
    date: "2026-07-04",
    title: {
      en: "MiMo v2 models retired — old names now auto-upgrade to v2.5",
      zh: "MiMo v2 模型下线——旧模型名自动升级到 v2.5",
    },
    summary: {
      en: "MiMo took its v2 models offline (2026-06-30). mimo2codex transparently maps the old names to their v2.5 replacements, so your existing config keeps working — no edits needed.",
      zh: "MiMo 已下线 v2 代模型(2026-06-30)。mimo2codex 会把旧模型名透明映射到对应的 v2.5 替代模型,你现有的配置无需修改即可继续使用。",
    },
    highlights: [
      {
        kind: "fixed",
        title: { en: "Stopped local backups no longer trap retries", zh: "本机备用网关关闭后自动避开故障通道" },
        description: {
          en: "A refused local gateway fails fast and cools its model lane. Later requests try another provider; the lane is probed again after cooldown.",
          zh: "本机网关拒绝连接时立即进入模型通道冷却；后续请求尝试其他提供方，冷却结束后自动探测恢复。",
        },
        location: { en: "Gateway terminal logs", zh: "网关终端日志" },
      },
      {
        kind: "fixed",
        title: { en: "Streaming Responses now count tokens", zh: "Responses 流式请求现在会统计 Token" },
        description: {
          en: "Usage reported by the upstream is recorded for streamed Responses without changing what Codex receives. Older unrecorded streams cannot be reconstructed.",
          zh: "流式 Responses 会记录上游返回的用量，发给 Codex 的内容保持不变；此前未记录的流式请求无法补算。",
        },
        location: { en: "Overview / Token usage", zh: "概览 / Token 消耗" },
        ctaLabel: { en: "Open Overview", zh: "打开概览" },
        ctaPath: "/",
      },
      {
        kind: "fixed",
        title: { en: "VERBOSE=0 keeps request bodies out of debug logs", zh: "VERBOSE=0 正确关闭请求正文日志" },
        description: {
          en: "Only VERBOSE=1 or true enables DEBUG logging. Default failover INFO/WARN events remain visible without full request bodies.",
          zh: "仅 VERBOSE=1 或 true 开启 DEBUG；主备 INFO/WARN 仍默认可见，无需输出完整请求正文。",
        },
        location: { en: "MIMO2CODEX_VERBOSE", zh: "MIMO2CODEX_VERBOSE" },
      },
      {
        kind: "improved",
        title: { en: "Failover events are visible by default", zh: "主备切换日志默认可见" },
        description: {
          en: "Terminal logs show breaker opening, backup route selection, recovery on successful response headers and all-candidate cooldowns, without DEBUG or admin storage. Error and retry policies are unchanged.",
          zh: "终端默认记录熔断开启、选中备用路由、成功响应头到达后的恢复和全部候选冷却，无需 DEBUG 或管理台存储；错误与重试策略不变。",
        },
        location: { en: "Gateway terminal logs", zh: "网关终端日志" },
      },
      {
        kind: "fixed",
        title: { en: "Preferred providers support model failover", zh: "首选提供方支持同模型主备切换" },
        description: {
          en: "glm-5.3@anoe prefers anoe and switches subsequent requests to a same-model backup after two consecutive 429 failures. Catalog names remain model@provider.id.",
          zh: "glm-5.3@anoe 优先走 anoe，连续两次 429 后将后续请求切到同模型备用站；目录命名仍为 model@provider.id。",
        },
        location: { en: "Codex model catalog", zh: "Codex 模型目录" },
      },
      {
        kind: "new",
        title: {
          en: "Route shared model names to local providers",
          zh: "同名模型可路由到本机上游",
        },
        description: {
          en: "Optional upstreamId maps each catalog model to its provider's wire name. Local loopback proxies can explicitly use no authentication without sending a Bearer header.",
          zh: "可选 upstreamId 将目录模型映射为各上游的实际名称；本机回环代理可显式配置不鉴权，不再发送 Bearer 头。",
        },
        location: { en: "Providers / Models", zh: "提供方 / 模型" },
      },
      {
        kind: "improved",
        title: {
          en: "One catalog file for Codex and the gateway",
          zh: "Codex 与网关共用一份模型目录",
        },
        description: {
          en: "codex-catalog.json stores complete bare-name models usable as model_catalog_json. The gateway only adds provider suffixes to slug and display name for remote discovery.",
          zh: "codex-catalog.json 用完整裸名模型供 model_catalog_json 直接读取；网关只在远端目录中给 slug 和展示名加上 provider 后缀。",
        },
        location: { en: "codex-catalog.json", zh: "codex-catalog.json" },
      },
      {
        kind: "improved",
        title: {
          en: "Copy model names directly into Codex config",
          zh: "目录模型名可直接写入 Codex 配置",
        },
        description: {
          en: "Every remote catalog entry uses model@provider-id for both slug and display name, including models with just one upstream.",
          zh: "远端目录中的每条模型记录（含单泳道模型）都以 模型@provider.id 同时作为 slug 和展示名。",
        },
        location: { en: "Codex model catalog", zh: "Codex 模型目录" },
      },
      {
        kind: "fixed",
        title: {
          en: "Catalog schema identifies required fields",
          zh: "目录 schema 标明必填字段",
        },
        description: {
          en: "The complete editor schema is generated from Codex's Rust ModelInfo type, including required fields and optional metadata.",
          zh: "完整编辑器 schema 由 Codex Rust ModelInfo 类型生成，覆盖必填项及可选元数据。",
        },
        location: { en: "codex-catalog.json", zh: "codex-catalog.json" },
      },
      {
        kind: "fixed",
        title: {
          en: "Invalid Codex catalogs fail early",
          zh: "Codex 目录配置错误在启动时提示",
        },
        description: {
          en: "Missing required model metadata or entries not matching enabled providers now show clear startup errors.",
          zh: "缺少必填模型元数据或目录与已启用 provider 清单不符时，启动即明确报错。",
        },
        location: { en: "codex-catalog.json", zh: "codex-catalog.json" },
      },
      {
        kind: "fixed",
        title: {
          en: "JSON Schema references survive provider edits",
          zh: "编辑提供方后仍保留 JSON Schema 引用",
        },
        description: {
          en: "The provider editor keeps the schema reference and custom codex catalog path when saving. Both config schemas now ship with the package; model notes and pay-as-you-go flags are preserved on load.",
          zh: "管理台保存时保留 schema 引用和自定义 Codex 目录路径，两份配置 schema 随包发布，模型备注和按量付费标记在读取时也不再丢失。",
        },
        location: { en: "providers.json / codex-catalog.json", zh: "providers.json / codex-catalog.json" },
      },
      {
        kind: "improved",
        title: {
          en: "Retired MiMo v2 names transparently upgrade to v2.5",
          zh: "退役的 MiMo v2 模型名透明升级到 v2.5",
        },
        description: {
          en: "MiMo retired mimo-v2-pro / mimo-v2-omni / mimo-v2-flash on 2026-06-30 — requests with those names now error upstream. mimo2codex maps them to their official replacements automatically: mimo-v2-pro → mimo-v2.5-pro, and mimo-v2-omni / mimo-v2-flash → mimo-v2.5. If your Codex config still uses an old name it keeps working and hits the right model, and the model list now shows only the current v2.5 models. Note: mimo-v2-flash's replacement (mimo-v2.5) thinks by default and supports images.",
          zh: "MiMo 已于 2026-06-30 下线 mimo-v2-pro / mimo-v2-omni / mimo-v2-flash——用这些名字请求会在上游报错。mimo2codex 会自动映射到官方替代模型:mimo-v2-pro → mimo-v2.5-pro,mimo-v2-omni / mimo-v2-flash → mimo-v2.5。如果你的 Codex 配置还在用旧名,也能继续用并命中正确模型,模型列表现在只显示在线的 v2.5 模型。注意:mimo-v2-flash 的替代模型(mimo-v2.5)默认开启思考且支持图片。",
        },
        location: {
          en: "Models page (catalog) & Codex Enable page → model selection",
          zh: "「模型」页(目录)与「Codex 启用」页 → 模型选择",
        },
        ctaLabel: { en: "Open Models", zh: "打开模型页" },
        ctaPath: "/models",
      },
      {
        kind: "fixed",
        title: {
          en: "Thinking mode now drops top_p too (matches MiMo v2.5)",
          zh: "思考模式现在也会去掉 top_p(与 MiMo v2.5 一致)",
        },
        description: {
          en: "In thinking mode the MiMo v2.5 models ignore custom temperature and top_p (the server forces 1.0 / 0.95). mimo2codex previously only stripped temperature; it now strips top_p as well, so your request matches what the model actually runs.",
          zh: "在思考模式下,MiMo v2.5 系列会忽略自定义的 temperature 和 top_p(服务端强制为 1.0 / 0.95)。mimo2codex 此前只去掉了 temperature,现在也会去掉 top_p,让请求与模型实际运行保持一致。",
        },
      },
    ],
  },
];

// ── Semver compare ────────────────────────────────────────────────────────
export function compareVersion(a: string, b: string): number {
  const parse = (v: string): number[] =>
    v.replace(/^v/, "").split(".").map((n) => {
      const m = /^(\d+)/.exec(n);
      return m ? parseInt(m[1], 10) : 0;
    });
  const aa = parse(a);
  const bb = parse(b);
  const len = Math.max(aa.length, bb.length);
  for (let i = 0; i < len; i++) {
    const ai = aa[i] ?? 0;
    const bi = bb[i] ?? 0;
    if (ai !== bi) return ai - bi;
  }
  return 0;
}

// Releases the user has not yet acknowledged, capped at the running version
// (so a release-notes.tsx entry for a *future* version doesn't leak through).
export function unseenReleases(
  lastSeen: string | null,
  current: string,
): ReleaseNote[] {
  const baseline = lastSeen ?? "0.0.0";
  return RELEASE_NOTES.filter(
    (n) =>
      compareVersion(n.version, baseline) > 0 &&
      compareVersion(n.version, current) <= 0,
  );
}
