#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  addDays,
  cleanOptionalField,
  decodeEntities,
  extractJsonObject,
  fetchWithTimeout,
  getBeijingDateString,
  getIsoWeekLabel,
  normalizeDateOrNull,
} from "./lib/utils.mjs";
import { renderWeeklyMarkdown } from "./lib/render.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const DEFAULT_BRIEFINGS_DIR = path.join(REPO_ROOT, "briefings");
const DEFAULT_DATA_DIR = path.join(REPO_ROOT, "data", "briefings");

export function parseArgs(argv) {
  const args = {
    date: getBeijingDateString(new Date()),
    days: 7,
    briefingsDir: DEFAULT_BRIEFINGS_DIR,
    dataDir: DEFAULT_DATA_DIR,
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
    } else if (arg === "--days" && argv[i + 1]) {
      args.days = Math.max(1, Math.min(14, Number(argv[++i]) || 7));
    } else if (arg === "--briefings-dir" && argv[i + 1]) {
      args.briefingsDir = path.resolve(REPO_ROOT, argv[++i]);
    } else if (arg === "--data-dir" && argv[i + 1]) {
      args.dataDir = path.resolve(REPO_ROOT, argv[++i]);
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

function inferSectionFromHeading(headingLine) {
  if (!headingLine) return "campus";
  if (/校园通知|📢/.test(headingLine)) return "notice";
  if (/活动与讲座|🎯/.test(headingLine)) return "activity";
  if (/截止提醒|⏰/.test(headingLine)) return "deadline";
  if (/科研进展|🔬/.test(headingLine)) return "research";
  return "campus";
}

function defaultTagForDailySection(section) {
  switch (section) {
    case "notice":
      return "校园通知";
    case "activity":
      return "活动讲座";
    case "deadline":
      return "截止提醒";
    case "research":
      return "科研动态";
    default:
      return "书院生活";
  }
}

function parseLegacyMarkdownItems(date, rawMarkdown) {
  const body = rawMarkdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, "").trim();
  const items = [];
  let currentSection = "campus";

  // Walk h2 / h3 segments in order so each item inherits its parent ## section
  const parts = body.split(/(?=^##\s+|^###\s+)/m);
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (/^##\s+/.test(trimmed)) {
      currentSection = inferSectionFromHeading(trimmed.split(/\r?\n/)[0]);
      continue;
    }
    if (!/^###\s+/.test(trimmed)) continue;

    const title = decodeEntities(
      trimmed.match(/^###\s+(.+)$/m)?.[1]?.trim() || ""
    );
    const url =
      trimmed.match(/https?:\/\/mp\.weixin\.qq\.com\/[^\s)"'<>]+/)?.[0] ||
      trimmed.match(/href=["'](https?:\/\/[^"']+)["']/)?.[1] ||
      "";
    if (!title || !url) continue;

    const paraLine = decodeEntities(
      trimmed
        .split(/\r?\n/)
        .slice(1)
        .map((l) => l.trim())
        .find(
          (l) =>
            l && !l.startsWith("<") && !l.startsWith(":::") && !l.startsWith("#")
        ) || title
    );

    const timeOrDeadline = cleanOptionalField(
      decodeEntities(
        trimmed.match(/<strong>时间<\/strong>：([^<]+)<\/span>/)?.[1] || ""
      )
    );
    const locationOrMethod = cleanOptionalField(
      decodeEntities(
        trimmed.match(/<strong>地点<\/strong>：([^<]+)<\/span>/)?.[1] || ""
      )
    );
    const audience = cleanOptionalField(
      decodeEntities(
        trimmed.match(/<strong>面向<\/strong>：([^<]+)<\/span>/)?.[1] || ""
      )
    );
    const sourceName =
      decodeEntities(trimmed.match(/来源：([^·<]+)/)?.[1]?.trim() || "") ||
      "校园公众号";

    items.push({
      section: currentSection,
      tag: defaultTagForDailySection(currentSection),
      extraTags: [],
      title,
      quickLabel: title.slice(0, 24),
      coreContent: paraLine.slice(0, 240),
      audience,
      timeOrDeadline,
      expiresAt: normalizeDateOrNull(timeOrDeadline),
      locationOrMethod,
      sourceName,
      publishedDate: date,
      sourceUrl: url,
    });
  }

  return items;
}

function normalizeUrlKey(url) {
  return String(url || "").trim().split("#")[0];
}

/**
 * Loads structured briefing items in [startDate, endDate] by reading SSOT
 * `data/briefings/YYYY-MM-DD.json` FIRST (including `publishedDaily: false`
 * research-only days), and falling back to legacy `briefings/YYYY-MM-DD.md`
 * for any dates without JSON. Deduplicates items across days by URL.
 */
export function loadWeeklySources(
  startDate,
  endDate,
  {
    dataDir = DEFAULT_DATA_DIR,
    briefingsDir = DEFAULT_BRIEFINGS_DIR,
  } = {}
) {
  const dayRecords = [];
  const coveredDates = new Set();
  let jsonDayCount = 0;
  let markdownDayCount = 0;

  // 1) Preferred SSOT JSON files (including publishedDaily: false)
  if (dataDir && fs.existsSync(dataDir)) {
    const jsonEntries = fs
      .readdirSync(dataDir, { withFileTypes: true })
      .filter((e) => e.isFile() && /^\d{4}-\d{2}-\d{2}\.json$/.test(e.name))
      .map((e) => ({
        date: e.name.slice(0, 10),
        filePath: path.join(dataDir, e.name),
      }))
      .filter((e) => e.date >= startDate && e.date <= endDate)
      .sort((a, b) => a.date.localeCompare(b.date));

    for (const entry of jsonEntries) {
      try {
        const parsed = JSON.parse(fs.readFileSync(entry.filePath, "utf8"));
        const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
        const normalizedItems = rawItems
          .filter((item) => item && item.title && (item.sourceUrl || item.source_url))
          .map((item) => ({
            section: String(item.section || "campus").trim(),
            tag: String(item.tag || defaultTagForDailySection(item.section)).trim(),
            extraTags: Array.isArray(item.extraTags) ? item.extraTags : [],
            title: String(item.title).trim(),
            quickLabel: String(item.quickLabel || item.quick_label || item.title).trim(),
            coreContent: String(item.coreContent || item.core_content || item.title).trim(),
            audience: cleanOptionalField(item.audience),
            timeOrDeadline: cleanOptionalField(
              item.timeOrDeadline ?? item.time_or_deadline
            ),
            expiresAt: normalizeDateOrNull(item.expiresAt ?? item.expires_at),
            locationOrMethod: cleanOptionalField(
              item.locationOrMethod ?? item.location_or_method
            ),
            sourceName: String(
              item.sourceName || item.source_name || "校园公众号"
            ).trim(),
            publishedDate: String(
              item.publishedDate || item.published_date || entry.date
            ).trim(),
            sourceUrl: String(item.sourceUrl || item.source_url).trim(),
          }));

        coveredDates.add(entry.date);
        jsonDayCount += 1;
        dayRecords.push({
          date: entry.date,
          sourceType: "json",
          publishedDaily: parsed.publishedDaily !== false,
          summary: String(parsed.summary || "").trim(),
          items: normalizedItems,
        });
      } catch (err) {
        console.warn(
          `[warn] Failed to parse SSOT JSON ${entry.filePath}: ${err.message}`
        );
      }
    }
  }

  // 2) Legacy markdown fallback for dates without JSON
  if (briefingsDir && fs.existsSync(briefingsDir)) {
    const mdEntries = fs
      .readdirSync(briefingsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && /^\d{4}-\d{2}-\d{2}\.md$/.test(e.name))
      .map((e) => ({
        date: e.name.slice(0, 10),
        filePath: path.join(briefingsDir, e.name),
      }))
      .filter(
        (e) =>
          e.date >= startDate &&
          e.date <= endDate &&
          !coveredDates.has(e.date)
      )
      .sort((a, b) => a.date.localeCompare(b.date));

    for (const entry of mdEntries) {
      const raw = fs.readFileSync(entry.filePath, "utf8");
      const items = parseLegacyMarkdownItems(entry.date, raw);
      coveredDates.add(entry.date);
      markdownDayCount += 1;
      dayRecords.push({
        date: entry.date,
        sourceType: "markdown",
        publishedDaily: true,
        summary: "",
        items,
      });
    }
  }

  dayRecords.sort((a, b) => a.date.localeCompare(b.date));

  // Deduplicate items by normalized URL across all days
  const byUrl = new Map();
  const validUrls = new Set();
  for (const day of dayRecords) {
    for (const item of day.items) {
      const key = normalizeUrlKey(item.sourceUrl);
      if (!key) continue;
      validUrls.add(item.sourceUrl);

      const prev = byUrl.get(key);
      if (!prev) {
        byUrl.set(key, item);
      } else {
        const preferNew =
          item.publishedDate > prev.publishedDate ||
          (item.publishedDate === prev.publishedDate &&
            item.coreContent.length > prev.coreContent.length);
        if (preferNew) {
          byUrl.set(key, item);
        }
      }
    }
  }

  return {
    days: dayRecords,
    items: [...byUrl.values()],
    validUrls,
    jsonDayCount,
    markdownDayCount,
  };
}

async function summarizeWeeklyWithLLM(
  startDate,
  endDate,
  weekLabel,
  weeklySources
) {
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

  const systemPrompt = `你是「深理工周报」的校园主编，负责在周日晚把过去一周（${startDate} 至 ${endDate}，${weekLabel}）收录的「深理工简报」结构化数据（含部分仅存档未单发日报的科研动态），提炼成一篇 1 分钟可读完的高价值校园周报。

核心主编原则（周报不是日报的复制粘贴）：
1. **自动剔除已过期活动**：今天是 ${endDate}。如果某个活动/讲座/报名截止时间（或 expiresAt）明显早于 ${endDate} 且已经结束，**不要放进下周待办或活动预告**（除非本身是重大通知或值得留档的重大校园事件，否则直接跳过）。
2. **合并去重**：同一事件如果一周内多次出现，只保留最新最全的一条。
3. **4 个严格互斥栏目（按学生下周行动优先级排序）**：
   - "upcoming_deadlines"（⏰ 下周待办与未截止提醒）：**仅限 ${endDate} 之后仍未截止**的报名、申请、选课、提交事项（必须有明确截止日期）。
   - "active_notices"（📢 本周生效中的重要通知）：仍在生效期的图书馆/宿舍/水电/校车/教务等官方通知。
   - "upcoming_activities"（🎯 下周活动与讲座预告）：${endDate} 之后还能参加的讲座、音乐会、工作坊、团辅、书院活动。
   - "campus_research"（🏫 本周校园与科研速览，固定放最底）：本周值得一眼扫过的校园动态与科研进展，每条控制在 1 句话，科研论文排在该栏最后。
4. **零废话与严禁编造**：
   - source_url 必须原样使用输入数据中出现过的真实 URL，严禁编造或改写。
   - 没有时间、地点或人群的字段一律填 null，严禁输出"原文未注明"。
   - 如果汇总去重后本周有效内容不足 2 条，返回 {"skip_week": true, "items": []}。

输出严格 JSON 对象：
{
  "skip_week": false,
  "headline_keywords": "用 2-3 个短词概括本周与下周重点",
  "summary": "一句话概述本周重点与下周最值得关注的事项（40字以内）",
  "items": [
    {
      "section": "active_notices",
      "tag": "校园通知",
      "title": "简洁明确的标题",
      "quick_label": "本周速览里的 1 行要点（24字以内）",
      "core_content": "1-2 句话核心事实（campus_research 栏限 1 句话）",
      "time_or_deadline": "具体时间或截止日期（无则填 null）",
      "location_or_method": "具体地点或方式（无则填 null）",
      "audience": "适用人群（全校通用无需强调时填 null）",
      "source_name": "来源公众号名称",
      "published_date": "YYYY-MM-DD",
      "source_url": "原样保留输入 URL"
    }
  ]
}`;

  const payload = weeklySources.items.map((item) => ({
    section: item.section,
    tag: item.tag,
    title: item.title,
    quickLabel: item.quickLabel,
    coreContent: item.coreContent,
    timeOrDeadline: item.timeOrDeadline || null,
    expiresAt: item.expiresAt || null,
    locationOrMethod: item.locationOrMethod || null,
    audience: item.audience || null,
    sourceName: item.sourceName,
    publishedDate: item.publishedDate,
    sourceUrl: item.sourceUrl,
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
            content: `统计周期：${startDate} 至 ${endDate}（${weekLabel}）\n以下为本周来自 ${weeklySources.days.length} 天记录、去重后共 ${payload.length} 条校园简报条目：\n\n${JSON.stringify(payload, null, 2)}`,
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

export function buildOfflineWeeklyFallback(weeklySources, endDate = "") {
  const items = [];

  for (const item of weeklySources.items || []) {
    const isExpired = Boolean(endDate && item.expiresAt && item.expiresAt < endDate);
    let weeklySection = "campus_research";

    if (item.section === "deadline") {
      if (isExpired) continue;
      weeklySection = item.timeOrDeadline ? "upcoming_deadlines" : "active_notices";
    } else if (item.section === "notice") {
      if (isExpired) continue;
      weeklySection = "active_notices";
    } else if (item.section === "activity") {
      if (isExpired) continue;
      weeklySection = "upcoming_activities";
    } else {
      weeklySection = "campus_research";
    }

    items.push({
      section: weeklySection,
      tag: item.tag || defaultTagForDailySection(item.section),
      title: item.title,
      quick_label: item.quickLabel || item.title.slice(0, 24),
      core_content: item.coreContent || item.title,
      time_or_deadline: item.timeOrDeadline || null,
      location_or_method: item.locationOrMethod || null,
      audience: item.audience || null,
      source_name: item.sourceName || "校园公众号",
      published_date: item.publishedDate || endDate,
      source_url: item.sourceUrl,
    });
  }

  return {
    skip_week: items.length < 2,
    headline_keywords: items
      .slice(0, 2)
      .map((i) => i.title.slice(0, 12))
      .join("、"),
    summary: `汇总本周共 ${items.length} 条深理工重点资讯。`,
    items,
  };
}

function writeMeta(metaPath, meta) {
  if (!metaPath) return;
  const resolved = path.resolve(REPO_ROOT, metaPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, JSON.stringify(meta, null, 2), "utf8");
}

function writeShareFile(sharePath, shareText) {
  if (!sharePath) return;
  const resolved = path.resolve(REPO_ROOT, sharePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, String(shareText || ""), "utf8");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const endDate = args.date;
  const startDate = addDays(endDate, -(args.days - 1));
  const weekLabel = getIsoWeekLabel(endDate);
  const targetFile = path.join(args.briefingsDir, `${endDate}-weekly.md`);

  if (fs.existsSync(targetFile) && !args.force && !args.dryRun) {
    console.log(
      `[info] ${path.relative(REPO_ROOT, targetFile)} already exists. Pass --force to regenerate.`
    );
    writeMeta(args.outputMeta, {
      weekLabel,
      startDate,
      endDate,
      generated: false,
      reason: "already_exists",
      filePath: path.relative(REPO_ROOT, targetFile),
      itemCount: 0,
    });
    writeShareFile(args.outputShare, "");
    return;
  }

  const weeklySources = loadWeeklySources(startDate, endDate, {
    dataDir: args.dataDir,
    briefingsDir: args.briefingsDir,
  });
  const totalRawItems = weeklySources.items.length;
  console.log(
    `[info] Found ${weeklySources.days.length} day record(s) (json=${weeklySources.jsonDayCount}, legacyMd=${weeklySources.markdownDayCount}, deduplicatedItems=${totalRawItems}) for ${startDate}..${endDate} (${weekLabel}).`
  );

  if (weeklySources.days.length === 0 || totalRawItems < 2) {
    console.log(
      `[info] Too few items (${totalRawItems}) in ${weekLabel}. Skipping weekly briefing.`
    );
    writeMeta(args.outputMeta, {
      weekLabel,
      startDate,
      endDate,
      generated: false,
      reason: "too_few_items",
      filePath: "",
      itemCount: 0,
    });
    writeShareFile(args.outputShare, "");
    return;
  }

  const digest = args.noLlm
    ? buildOfflineWeeklyFallback(weeklySources, endDate)
    : await summarizeWeeklyWithLLM(startDate, endDate, weekLabel, weeklySources);

  if (digest.skip_week) {
    console.log(
      `[info] Editor skipped ${weekLabel} (insufficient non-expired items).`
    );
    writeMeta(args.outputMeta, {
      weekLabel,
      startDate,
      endDate,
      generated: false,
      reason: "filtered_out",
      filePath: "",
      itemCount: 0,
    });
    writeShareFile(args.outputShare, "");
    return;
  }

  const { markdown, items, shareText } = renderWeeklyMarkdown(
    startDate,
    endDate,
    weekLabel,
    digest,
    weeklySources.validUrls
  );

  if (!markdown) {
    console.log(
      `[info] No valid items remained after validation for ${weekLabel}.`
    );
    writeMeta(args.outputMeta, {
      weekLabel,
      startDate,
      endDate,
      generated: false,
      reason: "empty_after_validation",
      filePath: "",
      itemCount: 0,
    });
    writeShareFile(args.outputShare, "");
    return;
  }

  if (args.dryRun) {
    console.log("\n===== WEEKLY DRY RUN OUTPUT =====\n");
    console.log(markdown);
    if (shareText) {
      console.log("\n===== WEEKLY SHARE TEXT =====\n");
      console.log(shareText);
    }
  } else {
    fs.mkdirSync(args.briefingsDir, { recursive: true });
    fs.writeFileSync(targetFile, markdown, "utf8");
    console.log(
      `[success] Generated ${path.relative(REPO_ROOT, targetFile)} with ${items.length} item(s).`
    );
  }

  writeMeta(args.outputMeta, {
    weekLabel,
    startDate,
    endDate,
    generated: true,
    reason: "ok",
    filePath: path.relative(REPO_ROOT, targetFile),
    itemCount: items.length,
    sourceJsonCount: weeklySources.jsonDayCount,
    sourceMdCount: weeklySources.markdownDayCount,
  });
  writeShareFile(args.outputShare, shareText);
}

const isMainModule =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  main().catch((err) => {
    console.error("[error]", err);
    process.exit(1);
  });
}
