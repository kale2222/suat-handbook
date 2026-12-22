#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const BRIEFINGS_DIR = path.join(REPO_ROOT, "briefings");
const DOCS_DIR = path.join(REPO_ROOT, "docs");
const SOURCES_PATH = path.join(__dirname, "sources.json");

const ALLOWED_TAGS = new Set([
  "校园通知",
  "活动讲座",
  "截止提醒",
  "科研动态",
  "书院生活",
  "规则变动",
]);

const SECTION_META = {
  notice: { heading: "## 📢 校园通知", shortTag: "通知" },
  activity: { heading: "## 🎯 活动与讲座", shortTag: "活动" },
  deadline: { heading: "## ⏰ 截止提醒", shortTag: "截止" },
  campus: { heading: "## 🏫 校园与书院动态", shortTag: "校园" },
  research: { heading: "## 🔬 科研进展", shortTag: "科研" },
};

const SECTION_ORDER = ["notice", "activity", "deadline", "campus", "research"];

const EMPTY_FIELD_RE = /^(原文未注明|未注明|暂无|无|不适用|不详|待定|none|null|n\/a|-)$/i;

function cleanOptionalField(value) {
  if (value === null || value === undefined) return "";
  const trimmed = String(value).replace(/\r?\n/g, " ").trim();
  if (!trimmed || EMPTY_FIELD_RE.test(trimmed)) return "";
  return trimmed;
}

function escapeHtmlAttr(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function parseArgs(argv) {
  const args = {
    date: getBeijingDateString(new Date()),
    lookbackDays: 0,
    urls: [],
    feedFiles: [],
    poolFile: "",
    poolDir: "",
    collectOnly: false,
    dryRun: false,
    force: false,
    noLlm: false,
    outputMeta: "",
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--date" && argv[i + 1]) {
      args.date = argv[++i];
    } else if (arg === "--lookback-days" && argv[i + 1]) {
      const n = Number.parseInt(argv[++i], 10);
      if (!Number.isNaN(n) && n >= 0 && n <= 14) {
        args.lookbackDays = n;
      }
    } else if (arg === "--urls" && argv[i + 1]) {
      args.urls.push(
        ...argv[++i]
          .split(/[,\n]/)
          .map((s) => s.trim())
          .filter(Boolean)
      );
    } else if (arg === "--feed-file" && argv[i + 1]) {
      args.feedFiles.push(argv[++i]);
    } else if (arg === "--pool-file" && argv[i + 1]) {
      args.poolFile = argv[++i];
    } else if (arg === "--pool-dir" && argv[i + 1]) {
      args.poolDir = argv[++i];
    } else if (arg === "--collect-only") {
      args.collectOnly = true;
    } else if (arg === "--dry-run") {
      args.dryRun = true;
    } else if (arg === "--force") {
      args.force = true;
    } else if (arg === "--no-llm") {
      args.noLlm = true;
    } else if (arg === "--output-meta" && argv[i + 1]) {
      args.outputMeta = argv[++i];
    }
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date)) {
    throw new Error(`Invalid --date "${args.date}". Expected YYYY-MM-DD.`);
  }
  return args;
}

function getBeijingDateString(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function buildDateWindow(endDate, lookbackDays) {
  const dates = [];
  const baseMs = Date.parse(`${endDate}T12:00:00+08:00`);
  for (let offset = lookbackDays; offset >= 0; offset -= 1) {
    dates.push(getBeijingDateString(new Date(baseMs - offset * 86400_000)));
  }
  return dates;
}

function decodeEntities(input) {
  if (!input) return "";
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function htmlToPlainText(html) {
  if (!html) return "";
  const cleaned = decodeEntities(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<img[^>]*>/gi, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  return cleaned
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, 6000);
}

function extractXmlTag(block, tagNames) {
  for (const tag of tagNames) {
    const escaped = tag.replace(":", "\\:");
    const regex = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i");
    const match = block.match(regex);
    if (match && match[1]) {
      return decodeEntities(match[1]).trim();
    }
  }
  return "";
}

function extractAtomLink(block) {
  const alt = block.match(
    /<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i
  );
  if (alt?.[1]) return decodeEntities(alt[1]).trim();

  const anyHref = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (anyHref?.[1]) return decodeEntities(anyHref[1]).trim();

  return extractXmlTag(block, ["link", "guid"]);
}

function parseFeedText(rawText, fallbackSourceName) {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  // 1) JSON Feed 1.x (supported natively by wewe-rss *.json)
  if (trimmed.startsWith("{")) {
    const json = JSON.parse(trimmed);
    const feedTitle = json.title || fallbackSourceName || "校园公众号";
    const items = Array.isArray(json.items) ? json.items : [];
    return items.map((item) => {
      const authorName =
        item.author?.name ||
        (Array.isArray(item.authors) && item.authors[0]?.name) ||
        feedTitle;
      const content = htmlToPlainText(
        item.content_text || item.content_html || item.summary || ""
      );
      return {
        title: String(item.title || "").trim(),
        url: String(item.url || item.external_url || item.id || "").trim(),
        sourceName: String(authorName || feedTitle).trim(),
        publishedDate: getBeijingDateString(
          item.date_published || item.date_modified || ""
        ),
        content,
      };
    });
  }

  // 2) Atom 1.0 (<entry>, wewe-rss default *.atom)
  if (/<entry[\s>]/i.test(trimmed)) {
    const feedTitle =
      extractXmlTag(trimmed.split(/<entry[\s>]/i)[0], ["title"]) ||
      fallbackSourceName ||
      "校园公众号";
    const entries = [...trimmed.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)];
    return entries.map((match) => {
      const block = match[1];
      const authorBlock = extractXmlTag(block, ["author"]);
      const authorName =
        extractXmlTag(authorBlock, ["name"]) ||
        extractXmlTag(block, ["dc:creator"]) ||
        feedTitle;
      const rawContent =
        extractXmlTag(block, ["content", "summary"]) || "";
      const rawDate = extractXmlTag(block, ["published", "updated"]);
      return {
        title: htmlToPlainText(extractXmlTag(block, ["title"])),
        url: extractAtomLink(block),
        sourceName: htmlToPlainText(authorName) || fallbackSourceName || "校园公众号",
        publishedDate: getBeijingDateString(rawDate),
        content: htmlToPlainText(rawContent),
      };
    });
  }

  // 3) RSS 2.0 (<item>)
  const channelHeader = trimmed.split(/<item[\s>]/i)[0];
  const channelTitle =
    extractXmlTag(channelHeader, ["title"]) || fallbackSourceName || "校园公众号";
  const items = [...trimmed.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)];
  return items.map((match) => {
    const block = match[1];
    const sourceName =
      extractXmlTag(block, ["dc:creator", "author", "source"]) || channelTitle;
    const rawContent =
      extractXmlTag(block, ["content:encoded", "description"]) || "";
    const rawDate = extractXmlTag(block, ["pubDate", "dc:date", "published"]);
    return {
      title: htmlToPlainText(extractXmlTag(block, ["title"])),
      url: extractXmlTag(block, ["link", "guid"]),
      sourceName: htmlToPlainText(sourceName) || fallbackSourceName || "校园公众号",
      publishedDate: getBeijingDateString(rawDate),
      content: htmlToPlainText(rawContent),
    };
  });
}

function loadFeedConfigs() {
  const feeds = [];

  // Optional env override/addition: BRIEFING_FEED_URLS (newline or comma separated; supports "名称|https://...")
  const envFeeds = process.env.BRIEFING_FEED_URLS || "";
  if (envFeeds.trim()) {
    for (const line of envFeeds.split(/[\n,]/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const pipeIdx = trimmed.indexOf("|");
      if (pipeIdx > 0) {
        feeds.push({
          name: trimmed.slice(0, pipeIdx).trim(),
          url: trimmed.slice(pipeIdx + 1).trim(),
        });
      } else {
        feeds.push({ name: "校园公众号订阅源", url: trimmed });
      }
    }
  }

  if (fs.existsSync(SOURCES_PATH)) {
    const config = JSON.parse(fs.readFileSync(SOURCES_PATH, "utf8"));
    for (const entry of config.feeds || []) {
      if (entry.enabled && entry.url && !feeds.some((f) => f.url === entry.url)) {
        feeds.push({ name: entry.name || "校园公众号", url: entry.url.trim() });
      }
    }
  }

  return feeds;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function extractJsSingleQuoted(html, marker) {
  const start = html.indexOf(marker);
  if (start < 0) return "";
  let i = start + marker.length;
  let out = "";
  while (i < html.length) {
    const ch = html[i];
    if (ch === "\\" && i + 1 < html.length) {
      out += html.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (ch === "'") break;
    out += ch;
    i += 1;
  }
  return out;
}

function unescapeJsString(raw) {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] === "\\" && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === "x" && i + 3 < raw.length) {
        const code = parseInt(raw.slice(i + 2, i + 4), 16);
        if (!Number.isNaN(code)) {
          out += String.fromCharCode(code);
          i += 3;
          continue;
        }
      }
      const map = { n: "\n", t: "\t", r: "\r", "'": "'", '"': '"', "\\": "\\" };
      out += map[next] ?? next;
      i += 1;
    } else {
      out += raw[i];
    }
  }
  return out;
}

function extractContentNoencode(html) {
  if (!html) return "";
  const raw =
    extractJsSingleQuoted(html, "content_noencode: '") ||
    extractJsSingleQuoted(html, "content_noencode:'");
  if (!raw) return "";
  return unescapeJsString(raw)
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, 6000);
}

function extractArticleBodyFromHtml(html) {
  if (!html) return "";
  const contentMatch = html.match(
    /<div[^>]*id=["']js_content["'][^>]*>([\s\S]*?)<\/div>\s*(?:<script|<div[^>]*id=["']js_tags|<div[^>]*class=["']ct_mpda)/i
  );
  if (contentMatch?.[1]) {
    const plain = htmlToPlainText(contentMatch[1]);
    if (plain.length >= 40) return plain;
  }
  const noencode = extractContentNoencode(html);
  if (noencode) return noencode;
  return htmlToPlainText(html);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function deriveBookIdFromSampleUrl(sampleUrl) {
  if (!sampleUrl) return "";
  try {
    const parsed = new URL(sampleUrl);
    const biz = parsed.searchParams.get("__biz");
    if (!biz) return "";
    const decoded = Buffer.from(biz, "base64").toString("utf8").trim();
    if (/^\d+$/.test(decoded)) {
      return `MP_WXS_${decoded}`;
    }
  } catch {
    return "";
  }
  return "";
}

function loadWereadAccounts() {
  const accounts = [];
  if (fs.existsSync(SOURCES_PATH)) {
    const config = JSON.parse(fs.readFileSync(SOURCES_PATH, "utf8"));
    for (const entry of config.wereadAccounts || []) {
      const bookId =
        String(entry.bookId || "").trim() ||
        deriveBookIdFromSampleUrl(entry.sampleUrl);
      if (entry.enabled !== false && bookId) {
        accounts.push({
          name: entry.name || bookId,
          bookId,
        });
      }
    }
  }
  return accounts;
}

function buildMpUrlFromToken(rawToken) {
  const cleaned = String(rawToken || "").trim().replace(/~/g, "_");
  if (!cleaned) return "";
  return `https://mp.weixin.qq.com/s/${encodeURIComponent(cleaned)}`;
}

function buildMpUrlFromReviewId(reviewId, bookId = "") {
  const raw = String(reviewId || "").trim();
  if (!raw) return "";
  let token = raw;
  const prefix = bookId ? `${bookId}_` : "";
  if (prefix && raw.startsWith(prefix)) {
    token = raw.slice(prefix.length);
  } else if (token.includes("_")) {
    token = token.split("_").pop() || "";
  }
  return buildMpUrlFromToken(token);
}

function buildWereadHeaders(cookie) {
  return {
    Cookie: cookie,
    "User-Agent":
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    Origin: "https://weread.qq.com",
    Referer: "https://weread.qq.com/",
  };
}

function isWereadAuthErrorCode(code) {
  return code === -2012 || code === -2041 || code === -2010 || code === -2014;
}

async function fetchWereadMpContent(reviewId, cookie) {
  if (!reviewId || !cookie) return "";
  try {
    const res = await fetchWithTimeout(
      `https://weread.qq.com/web/mp/content?reviewId=${encodeURIComponent(reviewId)}`,
      { headers: buildWereadHeaders(cookie) },
      20000
    );
    if (!res.ok) return "";
    const html = await res.text();
    if (/环境异常|完成验证|wappoc_appmsgcaptcha/i.test(html)) return "";
    return extractArticleBodyFromHtml(html);
  } catch (err) {
    console.warn(`[warn] WeRead content fetch failed for ${reviewId}: ${err.message}`);
    return "";
  }
}

async function fetchWereadAccountArticles(account, cookie, targetDate, state) {
  const headers = buildWereadHeaders(cookie);
  const collected = [];

  // Primary: /api/mp/cover (proven reliable in 2026; /web/mp/articles returns -2041 on web cookies)
  try {
    console.log(`[info] [WeRead] Fetching latest article via /api/mp/cover: ${account.name} (${account.bookId})`);
    const res = await fetchWithTimeout(
      `https://weread.qq.com/api/mp/cover?bookId=${encodeURIComponent(account.bookId)}`,
      { headers },
      20000
    );
    if (res.status === 401 || res.status === 499) {
      state.authExpired = true;
      console.warn(`[warn] [WeRead] Auth/quota HTTP ${res.status} for ${account.name}`);
      return collected;
    }
    if (!res.ok) {
      console.warn(`[warn] [WeRead] /api/mp/cover HTTP ${res.status} for ${account.name}`);
      return collected;
    }

    const cover = await res.json();
    const errCode = Number(cover.errCode ?? cover.errcode ?? cover.data?.errcode ?? 0);
    if (errCode !== 0) {
      if (isWereadAuthErrorCode(errCode)) {
        state.authExpired = true;
      }
      console.warn(
        `[warn] [WeRead] /api/mp/cover errCode=${errCode} (${cover.errMsg || cover.errmsg || cover.data?.errmsg || ""}) for ${account.name}`
      );
      return collected;
    }

    const reviewId = String(cover.reviewId || "").trim();
    const title = String(cover.title || "").trim();
    if (!reviewId || !title) {
      console.warn(`[warn] [WeRead] Empty cover for ${account.name}`);
      return collected;
    }

    const url = buildMpUrlFromReviewId(reviewId, account.bookId);
    // Fetch direct mp.weixin.qq.com page to get accurate publish date (`var ct = ...`) and full text
    const pageInfo = await fetchArticlePageBestEffort(url);
    const resolvedTitle = pageInfo?.title || title;
    const resolvedDate = pageInfo?.publishedDate || "";
    const resolvedSource = cover.name || account.name;
    console.log(
      `[info] [WeRead] ${resolvedSource}: "${resolvedTitle}" (published=${resolvedDate || "unknown"})`
    );
    collected.push({
      title: resolvedTitle,
      url,
      reviewId,
      sourceName: resolvedSource,
      publishedDate: resolvedDate,
      content: pageInfo?.content || htmlToPlainText(cover.digest || ""),
    });
  } catch (err) {
    console.warn(`[warn] [WeRead] /api/mp/cover error for ${account.name}: ${err.message}`);
  }

  return collected;
}

async function fetchArticlePageBestEffort(url) {
  if (!/^https?:\/\//i.test(url)) return null;
  try {
    const res = await fetchWithTimeout(
      url,
      {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.49",
          "Accept-Language": "zh-CN,zh;q=0.9",
        },
      },
      15000
    );
    if (!res.ok) return null;
    const html = await res.text();
    if (/环境异常|完成验证|wappoc_appmsgcaptcha/i.test(html)) {
      console.warn(`[warn] Skipping gated/verification page: ${url}`);
      return null;
    }

    const titleMatch =
      html.match(/id=["']activity-name["'][^>]*>([\s\S]*?)<\/h\d>/i) ||
      html.match(/<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i) ||
      html.match(/<title>([\s\S]*?)<\/title>/i);
    const authorMatch =
      html.match(/id=["']js_name["'][^>]*>([\s\S]*?)<\/a>/i) ||
      html.match(/var\s+nickname\s*=\s*htmlDecode\(["']([^"']+)["']\)/i);
    const dateMatch =
      html.match(/(?:var\s+)?ct\s*=\s*["']?(\d{10})["']?/) ||
      html.match(/create_time\s*[:=]\s*["']?(\d{10})["']?/i);

    return {
      title: htmlToPlainText(titleMatch?.[1] || ""),
      sourceName: htmlToPlainText(authorMatch?.[1] || ""),
      publishedDate: dateMatch?.[1]
        ? getBeijingDateString(Number(dateMatch[1]) * 1000)
        : "",
      content: extractArticleBodyFromHtml(html),
    };
  } catch (err) {
    console.warn(`[warn] Failed fetching article ${url}: ${err.message}`);
    return null;
  }
}

async function collectArticles(args, state = { authExpired: false }, allowedDates = new Set([args.date])) {
  const rawArticles = [];
  const authHeader = process.env.BRIEFING_FEED_AUTH_HEADER || "";
  const wereadCookie = (process.env.BRIEFING_WEREAD_COOKIE || "").trim();

  // 1) Local fixture/feed files (for testing or offline runs)
  for (const feedFile of args.feedFiles) {
    const resolved = path.resolve(REPO_ROOT, feedFile);
    const text = fs.readFileSync(resolved, "utf8");
    rawArticles.push(...parseFeedText(text, path.basename(feedFile)));
  }

  // 2) Free open-source WeRead MP accounts (inspired by rachelos/we-mp-rss)
  const wereadAccounts = loadWereadAccounts();
  if (wereadAccounts.length > 0 && args.feedFiles.length === 0) {
    if (!wereadCookie) {
      console.warn(
        "[warn] BRIEFING_WEREAD_COOKIE is not set; skipping WeRead MP accounts."
      );
    } else {
      for (let idx = 0; idx < wereadAccounts.length; idx += 1) {
        if (idx > 0) await sleep(1500);
        const items = await fetchWereadAccountArticles(
          wereadAccounts[idx],
          wereadCookie,
          args.date,
          state
        );
        rawArticles.push(...items);
        if (state.authExpired) {
          console.warn("[warn] [WeRead] Stopping remaining accounts due to auth/quota error.");
          break;
        }
      }
    }
  }

  // 3) Configured remote RSS / Atom / JSON feeds
  const feeds = loadFeedConfigs();
  for (const feed of feeds) {
    try {
      const headers = {
        Accept:
          "application/atom+xml, application/rss+xml, application/json, application/xml, text/xml;q=0.9, */*;q=0.8",
        "User-Agent": "suat-handbook-daily-briefing/1.0",
      };
      if (authHeader) {
        const colonIdx = authHeader.indexOf(":");
        if (colonIdx > 0) {
          headers[authHeader.slice(0, colonIdx).trim()] = authHeader
            .slice(colonIdx + 1)
            .trim();
        } else {
          headers.Authorization = authHeader;
        }
      }

      console.log(`[info] Fetching feed: ${feed.name} (${feed.url})`);
      const res = await fetchWithTimeout(feed.url, { headers });
      if (!res.ok) {
        console.warn(`[warn] Feed ${feed.name} returned HTTP ${res.status}`);
        continue;
      }
      const text = await res.text();
      rawArticles.push(...parseFeedText(text, feed.name));
    } catch (err) {
      console.warn(`[warn] Failed to fetch feed ${feed.name}: ${err.message}`);
    }
  }

  // 3) Optional direct article URLs (manual/backfill)
  for (const url of args.urls) {
    const fetched = await fetchArticlePageBestEffort(url);
    if (fetched && fetched.title) {
      rawArticles.push({
        title: fetched.title,
        url,
        sourceName: fetched.sourceName || "校园公众号",
        publishedDate: fetched.publishedDate || args.date,
        content: fetched.content,
      });
    }
  }

  // Filter strictly to target Beijing date window & deduplicate by URL/title
  const seen = new Set();
  const filtered = [];
  for (const item of rawArticles) {
    if (!item.title || !item.url) continue;
    if (!allowedDates.has(item.publishedDate)) continue;

    const dedupKey = `${item.url.split("#")[0]}::${item.title}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    // If article only has a short snippet, enrich full text (WeRead content first, then direct mp page)
    if (item.content.length < 120 && /^https?:\/\//i.test(item.url) && args.feedFiles.length === 0) {
      if (item.reviewId && wereadCookie && !state.authExpired) {
        await sleep(1000);
        const wereadText = await fetchWereadMpContent(item.reviewId, wereadCookie);
        if (wereadText && wereadText.length > item.content.length) {
          item.content = wereadText;
        }
      }
      if (item.content.length < 120) {
        const enriched = await fetchArticlePageBestEffort(item.url);
        if (enriched?.content && enriched.content.length > item.content.length) {
          item.content = enriched.content;
        }
      }
    }

    filtered.push(item);
  }

  return filtered;
}

function scanEvergreenDocs() {
  const docs = new Map();

  function walk(dir, relParts) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "images") continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "致谢") continue;
        walk(fullPath, [...relParts, entry.name]);
      } else if (entry.isFile() && /\.(md|mdx)$/i.test(entry.name)) {
        if (entry.name.toLowerCase() === "index.md") continue;
        const base = entry.name.replace(/\.(md|mdx)$/i, "");
        const route = `/docs/${[...relParts, base].join("/")}`;
        const raw = fs.readFileSync(fullPath, "utf8");
        const h1 = raw.match(/^#\s+(.+)$/m)?.[1]?.trim();
        docs.set(route, h1 || base);
      }
    }
  }

  walk(DOCS_DIR, []);
  return docs;
}

function extractJsonObject(text) {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) return JSON.parse(fenced[1].trim());
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error("LLM response did not contain valid JSON.");
  }
}

async function summarizeWithLLM(date, articles, docsMap) {
  const apiKey = (process.env.BRIEFING_LLM_API_KEY || "").trim();
  if (!apiKey) {
    throw new Error(
      "Missing BRIEFING_LLM_API_KEY (GitHub Models was retired on 2026-07-30). Configure an OpenAI-compatible API key such as Zhipu GLM-4-Flash (free), SiliconFlow, Gemini, or DeepSeek."
    );
  }

  const baseUrl = (
    process.env.BRIEFING_LLM_BASE_URL || "https://api.deepseek.com/v1"
  ).replace(/\/+$/, "");
  const model = process.env.BRIEFING_LLM_MODEL || "deepseek-chat";

  const docsList = [...docsMap.entries()]
    .map(([route, title]) => `- ${route}（${title}）`)
    .join("\n");

  const systemPrompt = `你是「深理工简报」的校园编辑助手，负责将深圳理工大学相关微信公众号当天发布的推文，提炼为面向在校生、30 秒可读完的每日清爽简报。

严格分类规则（5 个栏目严格互斥，按学生日常关心程度从高到低排序，严禁乱塞）：
1. "notice"（📢 校园通知）：直接影响日常学习生活的官方通知（图书馆/宿舍/水电/快递/校车调整、教务选课/考试安排、政策变动等）。
2. "activity"（🎯 活动与讲座）：学生可参与的线下或线上活动（学术讲座、工作坊、音乐会、书院活动、心理团辅、社团招新、比赛等）。
3. "deadline"（⏰ 截止提醒）：**仅限原文明确写有截止日期**的报名、奖学金、选课、征集或申请事项；没有明确截止时间的严禁归入此栏！
4. "campus"（🏫 校园与书院动态）：值得了解的书院生活、社团实录、志愿实践、校园服务等非通知类精选动态。
5. "research"（🔬 科研进展，固定展示在日报最底部）：学院/课题组发表的论文成果、科研突破、科研获奖喜报。论文发表与科研成果**必须归入 "research"**，严禁混入 "activity" 或 "campus"！

内容与字段规范：
1. 过滤无实用价值的纯会议通稿、领导视察、套话宣传。如果当天所有文章都没有学生关注价值，返回 {"skip_day": true, "items": []}。
2. 严禁编造，也严禁填写"原文未注明"：原文没有提及时间/截止、地点/方式或面向人群时，对应字段直接填 null（渲染时会自动隐藏，保持版面干净）。论文/科研动态如果没有面向人群或地点，直接填 null。
3. source_url 必须原样使用输入文章的 url，不得改写或编造。
4. tag 只能从 ["校园通知", "活动讲座", "截止提醒", "科研动态", "书院生活", "规则变动"] 中选一个主标签；extra_tags 可选填同列表内的补充标签。
5. 若推文内容涉及校园设施、办事流程、选课、接驳车、快递、电费、社团等变动，可能影响现有常青手册页面，从下面给定的路由列表中选出最匹配的 affects_doc_path（必须是列表中的精确路径，否则填 null），并简述 affects_doc_note：
${docsList}

输出严格 JSON 对象，格式如下：
{
  "skip_day": false,
  "headline_keywords": "用 2-3 个短词概括今日重点，例如：图书馆延时、音乐会预告与科研进展",
  "summary": "一句话概述今日重点（35字以内）",
  "items": [
    {
      "section": "notice",
      "tag": "校园通知",
      "extra_tags": [],
      "title": "简洁明确的标题（去掉冗余前缀和感叹号）",
      "quick_label": "今日速览里的 1 行要点（24字以内）",
      "core_content": "1-2 句话直说核心事实（干脆利落，不抄公文套话）",
      "audience": "适用人群（原文未提或全校通用无需强调时填 null）",
      "time_or_deadline": "具体时间或截止日期（无则填 null）",
      "location_or_method": "具体地点或报名方式（无则填 null）",
      "source_name": "来源公众号名称",
      "published_date": "${date}",
      "source_url": "原样保留输入 URL",
      "affects_doc_path": null,
      "affects_doc_note": null
    }
  ]
}`;

  const userPayload = articles.map((a, idx) => ({
    index: idx + 1,
    source_name: a.sourceName,
    published_date: a.publishedDate,
    title: a.title,
    url: a.url,
    content: a.content,
  }));

  const res = await fetchWithTimeout(
    `${baseUrl}/chat/completions`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `目标日期：${date}\n请处理以下 ${articles.length} 篇公众号推文：\n\n${JSON.stringify(userPayload, null, 2)}`,
          },
        ],
      }),
    },
    60000
  );

  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    throw new Error(`LLM API HTTP ${res.status}: ${errBody.slice(0, 400)}`);
  }

  const data = await res.json();
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error("LLM returned empty content.");

  return extractJsonObject(content);
}

function buildFallbackSummary(date, articles) {
  return {
    skip_day: articles.length === 0,
    headline_keywords: articles
      .slice(0, 2)
      .map((a) => a.title.slice(0, 14))
      .join("、"),
    summary: `今日共收录 ${articles.length} 条校园公众号资讯。`,
    items: articles.map((a) => ({
      section: "campus",
      tag: "科研动态",
      extra_tags: [],
      title: a.title,
      quick_label: a.title.slice(0, 24),
      core_content: a.content.split("\n")[0]?.slice(0, 140) || a.title,
      audience: null,
      time_or_deadline: null,
      location_or_method: null,
      source_name: a.sourceName,
      published_date: a.publishedDate || date,
      source_url: a.url,
      affects_doc_path: null,
      affects_doc_note: null,
    })),
  };
}

function escapeYamlString(str) {
  return String(str || "")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, " ")
    .trim();
}

function renderDailyBriefingMarkdown(date, digest, validUrls, docsMap) {
  const sanitizedItems = (digest.items || [])
    .filter((item) => item && item.title && validUrls.has(item.source_url))
    .map((item) => {
      const timeOrDeadline = cleanOptionalField(item.time_or_deadline);
      const locationOrMethod = cleanOptionalField(item.location_or_method);
      const audience = cleanOptionalField(item.audience);

      let section = SECTION_META[item.section]
        ? item.section
        : item.section === "event"
          ? "activity"
          : "campus";
      // 强制兜底：没有明确时间/截止日期的条目不允许进入「截止提醒」
      if (section === "deadline" && !timeOrDeadline) {
        section = "notice";
      }

      const defaultTagBySection = {
        notice: "校园通知",
        activity: "活动讲座",
        deadline: "截止提醒",
        campus: "书院生活",
        research: "科研动态",
      };
      const mainTag = ALLOWED_TAGS.has(item.tag)
        ? item.tag
        : defaultTagBySection[section];
      const extraTags = Array.isArray(item.extra_tags)
        ? item.extra_tags.filter((t) => ALLOWED_TAGS.has(t))
        : [];
      const docPath =
        item.affects_doc_path && docsMap.has(item.affects_doc_path)
          ? item.affects_doc_path
          : null;
      return {
        section,
        tags: [...new Set([mainTag, ...extraTags, ...(docPath ? ["规则变动"] : [])])],
        title: String(item.title).trim(),
        quickLabel: String(item.quick_label || item.title).trim(),
        coreContent: String(item.core_content || item.title).trim(),
        audience,
        timeOrDeadline,
        locationOrMethod,
        sourceName: String(item.source_name || "校园公众号").trim(),
        publishedDate: String(item.published_date || date).trim(),
        sourceUrl: String(item.source_url).trim(),
        affectsDocPath: docPath,
        affectsDocNote: docPath
          ? String(item.affects_doc_note || "建议核对对应常青手册页面是否需要更新").trim()
          : null,
      };
    });

  if (sanitizedItems.length === 0) return { markdown: "", items: [], affectedDocs: [] };

  const allTags = [
    "日报",
    ...new Set(sanitizedItems.flatMap((i) => i.tags).filter((t) => t !== "日报")),
  ];
  const headlineKeywords = String(
    digest.headline_keywords || sanitizedItems[0].quickLabel
  ).trim();
  const title = `${date} 深理工简报｜${headlineKeywords}`;
  const description = String(
    digest.summary || `今日共收录 ${sanitizedItems.length} 条校园公众号资讯。`
  ).trim();

  const lines = [
    "---",
    `slug: "${date}"`,
    `title: "${escapeYamlString(title)}"`,
    `date: ${date}T22:30:00+08:00`,
    `tags: [${allTags.join(", ")}]`,
    `description: "${escapeYamlString(description)}"`,
    "---",
    "",
    `<div className="briefing-glance">`,
    `<p className="briefing-glance-title">今日速览</p>`,
    `<ul>`,
  ];

  const orderedItems = SECTION_ORDER.flatMap((key) =>
    sanitizedItems.filter((i) => i.section === key)
  );

  for (const item of orderedItems) {
    const shortTag = SECTION_META[item.section].shortTag;
    const timeHint = item.timeOrDeadline ? `（${item.timeOrDeadline}）` : "";
    const shortSource = item.sourceName.replace(/^深圳理工大学(?!$)/, "");
    lines.push(
      `<li><span className="briefing-glance-tag">【${shortTag}】</span>${escapeHtmlAttr(item.quickLabel)}${escapeHtmlAttr(timeHint)} <span className="briefing-glance-source">· ${escapeHtmlAttr(shortSource)}</span></li>`
    );
  }

  lines.push(`</ul>`, `</div>`, "", "<!-- truncate -->", "");

  for (const sectionKey of SECTION_ORDER) {
    const group = sanitizedItems.filter((i) => i.section === sectionKey);
    if (group.length === 0) continue;
    lines.push(SECTION_META[sectionKey].heading, "");
    for (const item of group) {
      lines.push(`### ${item.title}`, "", item.coreContent, "");

      const metaSpans = [];
      if (item.timeOrDeadline) {
        metaSpans.push(`<span>📅 <strong>时间</strong>：${escapeHtmlAttr(item.timeOrDeadline)}</span>`);
      }
      if (item.locationOrMethod) {
        metaSpans.push(`<span>📍 <strong>地点</strong>：${escapeHtmlAttr(item.locationOrMethod)}</span>`);
      }
      if (item.audience) {
        metaSpans.push(`<span>👥 <strong>面向</strong>：${escapeHtmlAttr(item.audience)}</span>`);
      }
      if (metaSpans.length > 0) {
        lines.push(`<div className="briefing-meta">${metaSpans.join("")}</div>`, "");
      }

      lines.push(
        `<p className="briefing-source">来源：${escapeHtmlAttr(item.sourceName)} · ${escapeHtmlAttr(item.publishedDate)} · <a href="${escapeHtmlAttr(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">查看原文 ↗</a></p>`,
        ""
      );
    }
  }

  const affectedDocs = [];
  const seenDocs = new Set();
  for (const item of sanitizedItems) {
    if (item.affectsDocPath && !seenDocs.has(item.affectsDocPath)) {
      seenDocs.add(item.affectsDocPath);
      affectedDocs.push({
        route: item.affectsDocPath,
        docTitle: docsMap.get(item.affectsDocPath),
        note: item.affectsDocNote,
        itemTitle: item.title,
      });
    }
  }

  if (affectedDocs.length > 0) {
    lines.push(":::tip 手册同步提醒");
    for (const ref of affectedDocs) {
      lines.push(
        `- **${ref.itemTitle}**：${ref.note}（相关页面：[${ref.docTitle}](${ref.route})）`
      );
    }
    lines.push(":::", "");
  }

  lines.push(
    `<p className="briefing-footer-note">本日报由自动化流水线根据深理工公开公众号推文提炼生成，仅作信息速览与索引，具体安排与报名入口请以原推文为准。</p>`,
    ""
  );

  return {
    markdown: lines.join("\n"),
    items: sanitizedItems,
    affectedDocs,
  };
}

function loadArticlePool(poolFile, targetDate) {
  if (!poolFile) return [];
  const resolved = path.resolve(REPO_ROOT, poolFile);
  if (!fs.existsSync(resolved)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(resolved, "utf8"));
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed.articles)
        ? parsed.articles
        : [];
    return list.filter(
      (item) => item && item.title && item.url && item.publishedDate === targetDate
    );
  } catch (err) {
    console.warn(`[warn] Failed to read pool file ${poolFile}: ${err.message}`);
    return [];
  }
}

function mergeArticlePools(existingArticles, newArticles) {
  const byKey = new Map();
  for (const item of [...existingArticles, ...newArticles]) {
    if (!item?.title || !item?.url) continue;
    const key = `${item.url.split("#")[0]}::${item.title}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, item);
    } else if ((item.content || "").length > (prev.content || "").length) {
      byKey.set(key, { ...prev, ...item });
    }
  }
  return [...byKey.values()];
}

function saveArticlePool(poolFile, targetDate, articles) {
  if (!poolFile) return;
  const resolved = path.resolve(REPO_ROOT, poolFile);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(
    resolved,
    JSON.stringify(
      {
        date: targetDate,
        updatedAt: new Date().toISOString(),
        articles,
      },
      null,
      2
    ),
    "utf8"
  );
}

function writeMeta(metaPath, meta) {
  if (!metaPath) return;
  fs.mkdirSync(path.dirname(path.resolve(REPO_ROOT, metaPath)), {
    recursive: true,
  });
  fs.writeFileSync(
    path.resolve(REPO_ROOT, metaPath),
    JSON.stringify(meta, null, 2),
    "utf8"
  );
}

function resolvePoolFile(args, day) {
  if (args.poolDir) {
    return path.join(args.poolDir, `${day}.json`);
  }
  if (args.poolFile && day === args.date) {
    return args.poolFile;
  }
  return "";
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dateWindow = buildDateWindow(args.date, args.lookbackDays);
  const allowedDates = new Set(dateWindow);

  // Fast exit only when checking a single date whose briefing already exists
  if (
    !args.collectOnly &&
    args.lookbackDays === 0 &&
    !args.force &&
    !args.dryRun
  ) {
    const singleFile = path.join(BRIEFINGS_DIR, `${args.date}.md`);
    if (fs.existsSync(singleFile)) {
      console.log(
        `[info] ${path.relative(REPO_ROOT, singleFile)} already exists. Pass --force to regenerate.`
      );
      writeMeta(args.outputMeta, {
        date: args.date,
        generated: false,
        reason: "already_exists",
        filePath: path.relative(REPO_ROOT, singleFile),
        generatedFiles: [],
        generatedDates: [],
        itemCount: 0,
        affectedDocs: [],
      });
      return;
    }
  }

  console.log(
    `[info] Date window: ${dateWindow[0]}..${dateWindow[dateWindow.length - 1]} (${dateWindow.length} day(s)), collectOnly=${args.collectOnly}`
  );

  const collectState = { authExpired: false };
  const freshArticles = await collectArticles(args, collectState, allowedDates);

  const docsMap = scanEvergreenDocs();
  const generatedFiles = [];
  const generatedDates = [];
  const allAffectedDocs = [];
  let totalItems = 0;

  for (const day of dateWindow) {
    const poolFileForDay = resolvePoolFile(args, day);
    const existingPool = loadArticlePool(poolFileForDay, day);
    const freshForDay = freshArticles.filter((a) => a.publishedDate === day);
    const articles = mergeArticlePools(existingPool, freshForDay);

    if (poolFileForDay && (articles.length > 0 || day === args.date)) {
      saveArticlePool(poolFileForDay, day, articles);
      console.log(
        `[info] Pool updated (${poolFileForDay}): existing=${existingPool.length}, fresh=${freshForDay.length}, merged=${articles.length}.`
      );
    }

    if (args.collectOnly) {
      totalItems += articles.length;
      continue;
    }

    const targetFile = path.join(BRIEFINGS_DIR, `${day}.md`);
    const allowOverwrite = args.force && day === args.date;
    if (fs.existsSync(targetFile) && !allowOverwrite && !args.dryRun) {
      console.log(
        `[info] ${path.relative(REPO_ROOT, targetFile)} already exists; skipping ${day}.`
      );
      continue;
    }

    if (articles.length === 0) {
      console.log(`[info] No articles published on ${day}. Skipping.`);
      continue;
    }

    console.log(`[info] Summarizing ${articles.length} article(s) for ${day}...`);
    const validUrls = new Set(articles.map((a) => a.url));
    const digest = args.noLlm
      ? buildFallbackSummary(day, articles)
      : await summarizeWithLLM(day, articles, docsMap);

    if (digest.skip_day) {
      console.log(`[info] LLM marked ${day} as skip_day (no student-relevant items).`);
      continue;
    }

    const { markdown, items, affectedDocs } = renderDailyBriefingMarkdown(
      day,
      digest,
      validUrls,
      docsMap
    );

    if (!markdown) {
      console.log(`[info] No valid items remained after validation for ${day}.`);
      continue;
    }

    const relPath = path.relative(REPO_ROOT, targetFile);
    if (args.dryRun) {
      console.log(`\n===== DRY RUN OUTPUT (${day}) =====\n`);
      console.log(markdown);
    } else {
      fs.mkdirSync(BRIEFINGS_DIR, { recursive: true });
      fs.writeFileSync(targetFile, markdown, "utf8");
      console.log(`[success] Generated ${relPath} with ${items.length} item(s).`);
    }

    generatedFiles.push(relPath);
    generatedDates.push(day);
    totalItems += items.length;
    allAffectedDocs.push(...affectedDocs);
  }

  if (args.collectOnly) {
    writeMeta(args.outputMeta, {
      date: args.date,
      generated: false,
      reason: collectState.authExpired ? "auth_expired" : "collected_only",
      authExpired: collectState.authExpired,
      filePath: "",
      generatedFiles: [],
      generatedDates: [],
      itemCount: totalItems,
      affectedDocs: [],
    });
    return;
  }

  const generated = generatedFiles.length > 0;
  writeMeta(args.outputMeta, {
    date: generatedDates[generatedDates.length - 1] || args.date,
    generated,
    reason: generated
      ? "ok"
      : collectState.authExpired
        ? "auth_expired"
        : "no_articles",
    authExpired: collectState.authExpired,
    filePath: generatedFiles[generatedFiles.length - 1] || "",
    generatedFiles,
    generatedDates,
    itemCount: totalItems,
    affectedDocs: allAffectedDocs,
  });
}

main().catch((err) => {
  console.error(`[error] ${err.stack || err.message}`);
  process.exit(1);
});
