import { getStore } from "@netlify/blobs";

export const config = {
  path: "/api/views",
};

const STORE_NAME = "suat-views";
const BLOB_KEY = "counters-v1";

// Seamlessly continue from verified Busuanzi historical totals (2026-12-18).
export const BASE_SITE_UV = 4562;
export const BASE_SITE_PV = 15500;

const MAX_RETRIES = 5;
const MAX_PATH_LENGTH = 240;
export const MAX_TRACKED_PAGES = 1000;
const DEFAULT_POPULAR_LIMIT = 5;
const MAX_POPULAR_LIMIT = 20;
const ALLOWED_PROD_ORIGINS = new Set(["https://suat-handbook.netlify.app"]);
const POPULAR_EXCLUDED_PATHS = new Set(["/docs", "/docs/深理工手册"]);
const STATIC_ASSET_RE =
  /\.(?:png|jpe?g|gif|webp|avif|svg|ico|css|js|mjs|cjs|json|xml|txt|map|woff2?|ttf|eot|pdf|zip)$/i;
const BOT_UA_RE =
  /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|lighthouse|headlesschrome|bytespider|petalbot/i;

export type CountersBlob = {
  siteUv: number;
  sitePv: number;
  pages: Record<string, number>;
  updatedAt: string;
};

export type ViewsSnapshot = {
  siteUv: number;
  sitePv: number;
  pagePv: number;
  path: string;
  updatedAt: string;
};

export type PopularPage = {
  path: string;
  views: number;
};

function emptyCounters(): CountersBlob {
  return {
    siteUv: 0,
    sitePv: 0,
    pages: {},
    updatedAt: new Date().toISOString(),
  };
}

function sanitizeBlob(raw: unknown): CountersBlob {
  if (!raw || typeof raw !== "object") return emptyCounters();
  const obj = raw as Record<string, unknown>;
  const pages: Record<string, number> = {};
  if (obj.pages && typeof obj.pages === "object" && !Array.isArray(obj.pages)) {
    for (const [k, v] of Object.entries(obj.pages as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
        pages[k] = Math.floor(v);
      }
    }
  }
  return {
    siteUv:
      typeof obj.siteUv === "number" && Number.isFinite(obj.siteUv) && obj.siteUv >= 0
        ? Math.floor(obj.siteUv)
        : 0,
    sitePv:
      typeof obj.sitePv === "number" && Number.isFinite(obj.sitePv) && obj.sitePv >= 0
        ? Math.floor(obj.sitePv)
        : 0,
    pages,
    updatedAt:
      typeof obj.updatedAt === "string" && obj.updatedAt
        ? obj.updatedAt
        : new Date().toISOString(),
  };
}

export function isAllowedWriteOrigin(req: Request): boolean {
  const originHeader = req.headers.get("origin")?.trim() || "";
  const refererHeader = req.headers.get("referer")?.trim() || "";
  const candidate = originHeader || refererHeader;
  if (!candidate) return false;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return false;
  }

  if (ALLOWED_PROD_ORIGINS.has(parsed.origin)) {
    return true;
  }

  if (
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
  ) {
    return true;
  }

  return false;
}

function isAllowedTrackedPath(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/docs" ||
    pathname.startsWith("/docs/") ||
    pathname === "/briefing" ||
    pathname.startsWith("/briefing/")
  );
}

export function normalizePath(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  let pathname = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      pathname = new URL(trimmed).pathname;
    } catch {
      return null;
    }
  } else {
    pathname = trimmed.split(/[?#]/, 1)[0] || "";
  }

  if (!pathname.startsWith("/")) return null;
  try {
    pathname = decodeURI(pathname);
  } catch {
    // keep raw pathname if malformed percent-encoding
  }
  pathname = pathname.replace(/\/{2,}/g, "/").replace(/\/$/, "") || "/";

  if (pathname.length > MAX_PATH_LENGTH) return null;
  if (pathname.startsWith("/api/") || pathname === "/api") return null;
  if (pathname.startsWith("/.netlify/")) return null;
  if (STATIC_ASSET_RE.test(pathname)) return null;
  if (/[\x00-\x1f\x7f<>]/.test(pathname)) return null;
  if (pathname.split("/").includes("..")) return null;
  if (!isAllowedTrackedPath(pathname)) return null;

  return pathname;
}

function getPopularPages(
  data: CountersBlob,
  limitParam: string | null
): PopularPage[] {
  const parsed = Number.parseInt(limitParam || "", 10);
  const limit =
    Number.isFinite(parsed) && parsed > 0
      ? Math.min(parsed, MAX_POPULAR_LIMIT)
      : DEFAULT_POPULAR_LIMIT;

  return Object.entries(data.pages)
    .filter(
      ([path, views]) =>
        views > 0 &&
        path.startsWith("/docs/") &&
        !POPULAR_EXCLUDED_PATHS.has(path)
    )
    .map(([path, views]) => ({ path, views }))
    .sort((a, b) => b.views - a.views || a.path.localeCompare(b.path, "zh-Hans"))
    .slice(0, limit);
}

function isBotRequest(req: Request): boolean {
  const ua = req.headers.get("user-agent") || "";
  if (!ua) return true;
  return BOT_UA_RE.test(ua);
}

function toPublicSnapshot(data: CountersBlob, path: string): ViewsSnapshot {
  return {
    siteUv: BASE_SITE_UV + data.siteUv,
    sitePv: BASE_SITE_PV + data.sitePv,
    pagePv: data.pages[path] ?? 0,
    path,
    updatedAt: data.updatedAt,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderHtmlReport(data: CountersBlob): string {
  const siteUv = BASE_SITE_UV + data.siteUv;
  const sitePv = BASE_SITE_PV + data.sitePv;
  const rows = Object.entries(data.pages)
    .map(([path, views]) => ({ path, views }))
    .sort((a, b) => b.views - a.views || a.path.localeCompare(b.path, "zh-Hans"));

  const rowsHtml =
    rows.length === 0
      ? `<tr><td colspan="4" style="text-align:center;color:#6b7280;padding:24px;">暂无页面浏览记录（上线产生访问后自动出现）</td></tr>`
      : rows
          .map((row, index) => {
            const category = row.path.startsWith("/docs/")
              ? "常青手册"
              : row.path.startsWith("/briefing")
              ? "深理工简报"
              : row.path === "/"
              ? "首页"
              : "其他";
            const safePath = escapeHtml(row.path);
            const href = row.path.startsWith("/")
              ? escapeHtml(encodeURI(row.path))
              : "#";
            return `<tr>
              <td class="num">${index + 1}</td>
              <td><span class="tag">${category}</span></td>
              <td><a href="${href}" target="_blank" rel="noopener noreferrer">${safePath}</a></td>
              <td class="num strong">${row.views.toLocaleString("zh-CN")}</td>
            </tr>`;
          })
          .join("\n");

  const updatedBeijing = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(new Date(data.updatedAt));

  return `<!doctype html>
<html lang="zh-Hans">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="robots" content="noindex,nofollow" />
  <title>SUAT 手册 · 浏览量统计</title>
  <style>
    :root { color-scheme: light dark; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      max-width: 960px; margin: 0 auto; padding: 28px 18px 48px;
      background: #ffffff; color: #1f2328; line-height: 1.5;
    }
    @media (prefers-color-scheme: dark) {
      body { background: #0d1117; color: #e6edf3; }
      .card, table { background: #161b22; border-color: #30363d; }
      th, td { border-color: #30363d; }
      .muted { color: #8b949e; }
      .tag { background: #21262d; color: #c9d1d9; }
      a { color: #58a6ff; }
    }
    h1 { font-size: 1.4rem; margin: 0 0 6px; }
    .muted { color: #57606a; font-size: 0.875rem; margin: 0 0 20px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-bottom: 24px; }
    .card { border: 1px solid #d0d7de; border-radius: 10px; padding: 14px 16px; background: #f6f8fa; }
    .card-label { font-size: 0.8rem; color: #57606a; margin-bottom: 4px; }
    .card-val { font-size: 1.5rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    table { width: 100%; border-collapse: collapse; border: 1px solid #d0d7de; border-radius: 10px; overflow: hidden; font-size: 0.9rem; }
    th, td { padding: 10px 12px; border-bottom: 1px solid #d0d7de; text-align: left; }
    th { background: rgba(127, 127, 127, 0.08); font-weight: 600; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .strong { font-weight: 600; }
    .tag { display: inline-block; font-size: 0.75rem; padding: 2px 8px; border-radius: 999px; background: #eaeef2; color: #24292f; white-space: nowrap; }
    a { color: #0969da; text-decoration: none; word-break: break-all; }
    a:hover { text-decoration: underline; }
  </style>
</head>
<body>
  <h1>SUAT 手册 · 全站与文章浏览量</h1>
  <p class="muted">更新时间：${escapeHtml(updatedBeijing)}（北京时间） · 全站总数已衔接历史不蒜子基数（${BASE_SITE_UV.toLocaleString("zh-CN")} 访客 / ${BASE_SITE_PV.toLocaleString("zh-CN")} 浏览） · <a href="/api/views?all=1">JSON 数据</a></p>
  <div class="grid">
    <div class="card"><div class="card-label">全站累计访客</div><div class="card-val">${siteUv.toLocaleString("zh-CN")}</div></div>
    <div class="card"><div class="card-label">全站累计浏览</div><div class="card-val">${sitePv.toLocaleString("zh-CN")}</div></div>
    <div class="card"><div class="card-label">有记录页面数</div><div class="card-val">${rows.length.toLocaleString("zh-CN")}</div></div>
  </div>
  <table>
    <thead>
      <tr><th class="num" style="width:48px;">#</th><th style="width:92px;">分类</th><th>页面路径</th><th class="num" style="width:96px;">浏览数</th></tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>
</body>
</html>`;
}

async function readCounters(
  store: ReturnType<typeof getStore>
): Promise<CountersBlob> {
  const entry = await store.getWithMetadata(BLOB_KEY, { type: "json" });
  return sanitizeBlob(entry?.data);
}

async function incrementCounters(
  store: ReturnType<typeof getStore>,
  path: string,
  newVisitor: boolean
): Promise<CountersBlob> {
  let lastData = emptyCounters();

  for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
    const entry = await store.getWithMetadata(BLOB_KEY, { type: "json" });
    const current = sanitizeBlob(entry?.data);
    const hasExistingKey = Object.prototype.hasOwnProperty.call(
      current.pages,
      path
    );
    const canTrackPage =
      hasExistingKey || Object.keys(current.pages).length < MAX_TRACKED_PAGES;
    const nextPages = canTrackPage
      ? {
          ...current.pages,
          [path]: (current.pages[path] ?? 0) + 1,
        }
      : { ...current.pages };
    const next: CountersBlob = {
      siteUv: current.siteUv + (newVisitor ? 1 : 0),
      sitePv: current.sitePv + 1,
      pages: nextPages,
      updatedAt: new Date().toISOString(),
    };
    lastData = next;

    const result = !entry
      ? await store.setJSON(BLOB_KEY, next, { onlyIfNew: true })
      : entry.etag
      ? await store.setJSON(BLOB_KEY, next, { onlyIfMatch: entry.etag })
      : await store.setJSON(BLOB_KEY, next);

    if (result.modified) {
      return next;
    }

    await new Promise((resolve) =>
      setTimeout(resolve, 30 + Math.floor(Math.random() * 60))
    );
  }

  // Fallback read after exhausting optimistic lock retries
  return (await readCounters(store)) || lastData;
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }

  try {
    const store = getStore({ name: STORE_NAME, consistency: "strong" });

    if (req.method === "GET") {
      const url = new URL(req.url);
      const data = await readCounters(store);

      if (url.searchParams.get("all") === "1") {
        if (url.searchParams.get("format") === "html") {
          return new Response(renderHtmlReport(data), {
            status: 200,
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "no-store",
            },
          });
        }

        const pages = Object.entries(data.pages)
          .map(([path, views]) => ({ path, views }))
          .sort((a, b) => b.views - a.views || a.path.localeCompare(b.path, "zh-Hans"));

        return jsonResponse({
          siteUv: BASE_SITE_UV + data.siteUv,
          sitePv: BASE_SITE_PV + data.sitePv,
          totalTrackedPages: pages.length,
          updatedAt: data.updatedAt,
          pages,
        });
      }

      if (url.searchParams.get("popular") === "1") {
        return jsonResponse({
          pages: getPopularPages(data, url.searchParams.get("limit")),
          updatedAt: data.updatedAt,
        });
      }

      const path = normalizePath(url.searchParams.get("path") || "/") || "/";
      return jsonResponse(toPublicSnapshot(data, path));
    }

    if (req.method === "POST") {
      if (!isAllowedWriteOrigin(req)) {
        return jsonResponse({ error: "Forbidden origin" }, 403);
      }

      let body: Record<string, unknown> = {};
      try {
        body = (await req.json()) as Record<string, unknown>;
      } catch {
        return jsonResponse({ error: "Invalid JSON body" }, 400);
      }

      const path = normalizePath(body.path);
      if (!path) {
        return jsonResponse({ error: "Invalid path" }, 400);
      }

      if (isBotRequest(req)) {
        const data = await readCounters(store);
        return jsonResponse(toPublicSnapshot(data, path));
      }

      const newVisitor = body.newVisitor === true;
      const updated = await incrementCounters(store, path, newVisitor);
      return jsonResponse(toPublicSnapshot(updated, path));
    }

    return jsonResponse({ error: "Method not allowed" }, 405);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal error";
    console.error("[api/views] error:", message);
    return jsonResponse({ error: "Views service unavailable" }, 503);
  }
}
