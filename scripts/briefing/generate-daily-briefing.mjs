#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildDateWindow,
  decodeEntities,
  extractJsonObject,
  fetchWithTimeout,
  getBeijingDateString,
  htmlToPlainText,
  sleep,
} from "./lib/utils.mjs";
import {
  enrichShortArticleWithVision,
  extractArticleBodyFromHtml,
  extractPosterImageUrls,
} from "./lib/extract.mjs";
import { renderDailyBriefingMarkdown } from "./lib/render.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const DEFAULT_BRIEFINGS_DIR = path.join(REPO_ROOT, "briefings");
const DEFAULT_DATA_DIR = path.join(REPO_ROOT, "data", "briefings");
const DOCS_DIR = path.join(REPO_ROOT, "docs");
const SOURCES_PATH = path.join(__dirname, "sources.json");

export function parseArgs(argv) {
  const args = {
    date: getBeijingDateString(new Date()),
    lookbackDays: 0,
    urls: [],
    feedFiles: [],
    poolFile: "",
    poolDir: "",
    briefingsDir: DEFAULT_BRIEFINGS_DIR,
    dataDir: DEFAULT_DATA_DIR,
    collectOnly: false,
    dryRun: false,
    force: false,
    noLlm: false,
    outputMeta: "",
    outputShare: "",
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
    } else if (arg === "--briefings-dir" && argv[i + 1]) {
      args.briefingsDir = path.resolve(REPO_ROOT, argv[++i]);
    } else if (arg === "--data-dir" && argv[i + 1]) {
      args.dataDir = path.resolve(REPO_ROOT, argv[++i]);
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
    } else if (arg === "--output-share" && argv[i + 1]) {
      args.outputShare = argv[++i];
    }
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date)) {
    throw new Error(`Invalid --date "${args.date}". Expected YYYY-MM-DD.`);
  }
  return args;
}

function extractXmlTag(block, tagNames) {
  for (const tag of tagNames) {
    const escaped = tag.replace(":", "\\:");
    const regex = new RegExp(
      `<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`,
      "i"
    );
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

export function parseFeedText(rawText, fallbackSourceName) {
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
      const rawHtml = item.content_html || "";
      const content = htmlToPlainText(
        item.content_text || rawHtml || item.summary || ""
      );
      const posterImageUrls = Array.isArray(item.posterImageUrls)
        ? item.posterImageUrls
        : rawHtml
          ? extractPosterImageUrls(rawHtml)
          : [];
      return {
        title: String(item.title || "").trim(),
        url: String(item.url || item.external_url || item.id || "").trim(),
        sourceName: String(authorName || feedTitle).trim(),
        publishedDate: getBeijingDateString(
          item.date_published || item.date_modified || ""
        ),
        content,
        posterImageUrls,
        ...(item._section ? { _section: item._section } : {}),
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
      const rawContent = extractXmlTag(block, ["content", "summary"]) || "";
      const rawDate = extractXmlTag(block, ["published", "updated"]);
      return {
        title: htmlToPlainText(extractXmlTag(block, ["title"])),
        url: extractAtomLink(block),
        sourceName:
          htmlToPlainText(authorName) || fallbackSourceName || "校园公众号",
        publishedDate: getBeijingDateString(rawDate),
        content: htmlToPlainText(rawContent),
        posterImageUrls: extractPosterImageUrls(rawContent),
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
      sourceName:
        htmlToPlainText(sourceName) || fallbackSourceName || "校园公众号",
      publishedDate: getBeijingDateString(rawDate),
      content: htmlToPlainText(rawContent),
      posterImageUrls: extractPosterImageUrls(rawContent),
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
  if (!reviewId || !cookie) return { content: "", posterImageUrls: [] };
  try {
    const res = await fetchWithTimeout(
      `https://weread.qq.com/web/mp/content?reviewId=${encodeURIComponent(reviewId)}`,
      { headers: buildWereadHeaders(cookie) },
      20000
    );
    if (!res.ok) return { content: "", posterImageUrls: [] };
    const html = await res.text();
    if (/环境异常|完成验证|wappoc_appmsgcaptcha/i.test(html)) {
      return { content: "", posterImageUrls: [] };
    }
    return {
      content: extractArticleBodyFromHtml(html),
      posterImageUrls: extractPosterImageUrls(html),
    };
  } catch (err) {
    console.warn(
      `[warn] WeRead content fetch failed for ${reviewId}: ${err.message}`
    );
    return { content: "", posterImageUrls: [] };
  }
}

async function fetchWereadAccountArticles(account, cookie, targetDate, state) {
  const headers = buildWereadHeaders(cookie);
  const collected = [];

  // Primary: /api/mp/cover (proven reliable in 2026; /web/mp/articles returns -2041 on web cookies)
  try {
    console.log(
      `[info] [WeRead] Fetching latest article via /api/mp/cover: ${account.name} (${account.bookId})`
    );
    const res = await fetchWithTimeout(
      `https://weread.qq.com/api/mp/cover?bookId=${encodeURIComponent(account.bookId)}`,
      { headers },
      20000
    );
    if (res.status === 401 || res.status === 499) {
      state.authExpired = true;
      console.warn(
        `[warn] [WeRead] Auth/quota HTTP ${res.status} for ${account.name}`
      );
      return collected;
    }
    if (!res.ok) {
      console.warn(
        `[warn] [WeRead] /api/mp/cover HTTP ${res.status} for ${account.name}`
      );
      return collected;
    }

    const cover = await res.json();
    const errCode = Number(
      cover.errCode ?? cover.errcode ?? cover.data?.errcode ?? 0
    );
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
    // Fetch direct mp.weixin.qq.com page to get accurate publish date (`var ct = ...`), full text, and poster URLs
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
      posterImageUrls: pageInfo?.posterImageUrls || [],
    });
  } catch (err) {
    console.warn(
      `[warn] [WeRead] /api/mp/cover error for ${account.name}: ${err.message}`
    );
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
      html.match(
        /<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i
      ) ||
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
      posterImageUrls: extractPosterImageUrls(html),
    };
  } catch (err) {
    console.warn(`[warn] Failed fetching article ${url}: ${err.message}`);
    return null;
  }
}

async function collectArticles(
  args,
  state = { authExpired: false },
  allowedDates = new Set([args.date])
) {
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
          console.warn(
            "[warn] [WeRead] Stopping remaining accounts due to auth/quota error."
          );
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

  // 4) Optional direct article URLs (manual/backfill)
  for (const url of args.urls) {
    const fetched = await fetchArticlePageBestEffort(url);
    if (fetched && fetched.title) {
      rawArticles.push({
        title: fetched.title,
        url,
        sourceName: fetched.sourceName || "校园公众号",
        publishedDate: fetched.publishedDate || args.date,
        content: fetched.content,
        posterImageUrls: fetched.posterImageUrls || [],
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
    if (
      item.content.length < 120 &&
      /^https?:\/\//i.test(item.url) &&
      args.feedFiles.length === 0
    ) {
      if (item.reviewId && wereadCookie && !state.authExpired) {
        await sleep(1000);
        const wereadRes = await fetchWereadMpContent(
          item.reviewId,
          wereadCookie
        );
        if (wereadRes.content && wereadRes.content.length > item.content.length) {
          item.content = wereadRes.content;
        }
        if (
          wereadRes.posterImageUrls.length > 0 &&
          (!item.posterImageUrls || item.posterImageUrls.length === 0)
        ) {
          item.posterImageUrls = wereadRes.posterImageUrls;
        }
      }
      if (item.content.length < 120) {
        const enriched = await fetchArticlePageBestEffort(item.url);
        if (enriched?.content && enriched.content.length > item.content.length) {
          item.content = enriched.content;
        }
        if (
          enriched?.posterImageUrls?.length > 0 &&
          (!item.posterImageUrls || item.posterImageUrls.length === 0)
        ) {
          item.posterImageUrls = enriched.posterImageUrls;
        }
      }
    }

    filtered.push(item);
  }

  return filtered;
}

export function scanEvergreenDocs() {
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

  // Best-effort vision enrichment for poster-heavy short articles (<250 chars)
  const enrichedArticles = [];
  for (const article of articles) {
    const enriched = await enrichShortArticleWithVision(article, {
      apiKey,
      baseUrl,
      model,
    });
    enrichedArticles.push(enriched);
  }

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
3. expires_at：提取该通知/活动/截止事项的结束或过期日期，格式严格为 "YYYY-MM-DD"；如果是非时效性事项（如论文发表、回顾报道、长期规则）或原文未给具体结束日期，填 null。
4. source_url 必须原样使用输入文章的 url，不得改写或编造。
5. tag 只能从 ["校园通知", "活动讲座", "截止提醒", "科研动态", "书院生活", "规则变动"] 中选一个主标签；extra_tags 可选填同列表内的补充标签。
6. 若推文内容涉及校园设施、办事流程、选课、接驳车、快递、电费、社团等变动，可能影响现有常青手册页面，从下面给定的路由列表中选出最匹配的 affects_doc_path（必须是列表中的精确路径，否则填 null），并简述 affects_doc_note：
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
      "expires_at": "YYYY-MM-DD 或 null",
      "location_or_method": "具体地点或报名方式（无则填 null）",
      "source_name": "来源公众号名称",
      "published_date": "${date}",
      "source_url": "原样保留输入 URL",
      "affects_doc_path": null,
      "affects_doc_note": null
    }
  ]
}`;

  const userPayload = enrichedArticles.map((a, idx) => ({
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
            content: `目标日期：${date}\n请处理以下 ${enrichedArticles.length} 篇公众号推文：\n\n${JSON.stringify(userPayload, null, 2)}`,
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

export function buildFallbackSummary(date, articles) {
  return {
    skip_day: articles.length === 0,
    headline_keywords: articles
      .slice(0, 2)
      .map((a) => a.title.slice(0, 14))
      .join("、"),
    summary: `今日共收录 ${articles.length} 条校园公众号资讯。`,
    items: articles.map((a) => {
      const inferredSection =
        a._section ||
        (/(?:Nature|Science|Cell|论文|课题组|科研突破|钙钛矿|发表.*成果)/i.test(
          `${a.title} ${a.content.slice(0, 200)}`
        )
          ? "research"
          : "campus");
      const inferredTag =
        inferredSection === "research" ? "科研动态" : "书院生活";
      return {
        section: inferredSection,
        tag: inferredTag,
        extra_tags: [],
        title: a.title,
        quick_label: a.title.slice(0, 24),
        core_content: a.content.split("\n")[0]?.slice(0, 140) || a.title,
        audience: null,
        time_or_deadline: null,
        expires_at: null,
        location_or_method: null,
        source_name: a.sourceName,
        published_date: a.publishedDate || date,
        source_url: a.url,
        affects_doc_path: null,
        affects_doc_note: null,
      };
    }),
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
      byKey.set(key, {
        ...prev,
        ...item,
        posterImageUrls:
          item.posterImageUrls?.length > 0
            ? item.posterImageUrls
            : prev.posterImageUrls || [],
      });
    } else if (
      item.posterImageUrls?.length > 0 &&
      (!prev.posterImageUrls || prev.posterImageUrls.length === 0)
    ) {
      byKey.set(key, { ...prev, posterImageUrls: item.posterImageUrls });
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
  const resolved = path.resolve(REPO_ROOT, metaPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, JSON.stringify(meta, null, 2), "utf8");
}

function writeShareFile(sharePath, shareTexts) {
  if (!sharePath) return;
  const resolved = path.resolve(REPO_ROOT, sharePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const content = shareTexts.filter(Boolean).join("\n\n---\n\n");
  fs.writeFileSync(resolved, content, "utf8");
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

function hasUnprocessedArticles(existingDataFile, articles) {
  if (!fs.existsSync(existingDataFile)) return true;
  try {
    const parsed = JSON.parse(fs.readFileSync(existingDataFile, "utf8"));
    const savedUrls = new Set(
      (parsed.items || [])
        .map((i) => String(i.sourceUrl || "").split("#")[0])
        .filter(Boolean)
    );
    return articles.some(
      (a) => !savedUrls.has(String(a.url || "").split("#")[0])
    );
  } catch {
    return true;
  }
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
    const singleFile = path.join(args.briefingsDir, `${args.date}.md`);
    if (fs.existsSync(singleFile)) {
      console.log(
        `[info] ${path.relative(REPO_ROOT, singleFile)} already exists. Pass --force to regenerate.`
      );
      writeMeta(args.outputMeta, {
        date: args.date,
        generated: false,
        reason: "already_exists",
        authExpired: false,
        filePath: path.relative(REPO_ROOT, singleFile),
        generatedFiles: [],
        dataFiles: [],
        generatedDates: [],
        itemCount: 0,
        affectedDocs: [],
      });
      writeShareFile(args.outputShare, []);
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
  const dataFiles = [];
  const generatedDates = [];
  const shareTexts = [];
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

    const targetFile = path.join(args.briefingsDir, `${day}.md`);
    const dataFile = path.join(args.dataDir, `${day}.json`);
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

    if (
      fs.existsSync(dataFile) &&
      !allowOverwrite &&
      !args.dryRun &&
      !hasUnprocessedArticles(dataFile, articles)
    ) {
      console.log(
        `[info] ${path.relative(REPO_ROOT, dataFile)} already captures all articles for ${day}; skipping.`
      );
      continue;
    }

    console.log(
      `[info] Summarizing ${articles.length} article(s) for ${day}...`
    );
    const validUrls = new Set(articles.map((a) => a.url));
    const digest = args.noLlm
      ? buildFallbackSummary(day, articles)
      : await summarizeWithLLM(day, articles, docsMap);

    if (digest.skip_day) {
      console.log(
        `[info] LLM marked ${day} as skip_day (no student-relevant items).`
      );
      continue;
    }

    const {
      markdown,
      items,
      affectedDocs,
      dataRecord,
      publishedDaily,
      shareText,
    } = renderDailyBriefingMarkdown(day, digest, validUrls, docsMap, {
      force: args.force,
    });

    if (!dataRecord || items.length === 0) {
      console.log(
        `[info] No valid items remained after validation for ${day}.`
      );
      continue;
    }

    const relDataPath = path.relative(REPO_ROOT, dataFile);
    if (args.dryRun) {
      console.log(`\n===== DRY RUN SSOT JSON (${day}) =====\n`);
      console.log(JSON.stringify(dataRecord, null, 2));
    } else {
      fs.mkdirSync(args.dataDir, { recursive: true });
      fs.writeFileSync(
        dataFile,
        `${JSON.stringify(dataRecord, null, 2)}\n`,
        "utf8"
      );
    }
    dataFiles.push(relDataPath);
    totalItems += items.length;

    if (!publishedDaily) {
      console.log(
        `[info] Day ${day} only has research items; saved to data/briefings/${day}.json for weekly digest instead of standalone daily.`
      );
      continue;
    }

    const relPath = path.relative(REPO_ROOT, targetFile);
    if (args.dryRun) {
      console.log(`\n===== DRY RUN OUTPUT (${day}) =====\n`);
      console.log(markdown);
    } else {
      fs.mkdirSync(args.briefingsDir, { recursive: true });
      fs.writeFileSync(targetFile, markdown, "utf8");
      console.log(
        `[success] Generated ${relPath} with ${items.length} item(s).`
      );
    }

    generatedFiles.push(relPath);
    generatedDates.push(day);
    if (shareText) shareTexts.push(shareText);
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
      dataFiles: [],
      generatedDates: [],
      itemCount: totalItems,
      affectedDocs: [],
    });
    writeShareFile(args.outputShare, []);
    return;
  }

  const generated = generatedFiles.length > 0;
  const reason = generated
    ? "ok"
    : dataFiles.length > 0
      ? "research_only_saved"
      : collectState.authExpired
        ? "auth_expired"
        : "no_articles";

  writeMeta(args.outputMeta, {
    date: generatedDates[generatedDates.length - 1] || args.date,
    generated,
    reason,
    authExpired: collectState.authExpired,
    filePath: generatedFiles[generatedFiles.length - 1] || "",
    generatedFiles,
    dataFiles,
    generatedDates,
    itemCount: totalItems,
    affectedDocs: allAffectedDocs,
  });
  writeShareFile(args.outputShare, shareTexts);
}

const isMainModule =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  main().catch((err) => {
    console.error(`[error] ${err.stack || err.message}`);
    process.exit(1);
  });
}
