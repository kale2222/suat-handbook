#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const BRIEFINGS_DIR = path.join(REPO_ROOT, "briefings");

const ALLOWED_TAGS = new Set([
  "周报",
  "校园通知",
  "活动讲座",
  "截止提醒",
  "科研动态",
  "书院生活",
  "规则变动",
]);

const WEEKLY_SECTIONS = {
  upcoming_deadlines: { heading: "## ⏰ 下周待办与未截止提醒", shortTag: "待办" },
  active_notices: { heading: "## 📢 本周生效中的重要通知", shortTag: "通知" },
  upcoming_activities: { heading: "## 🎯 下周活动与讲座预告", shortTag: "活动" },
  campus_research: { heading: "## 🏫 本周校园与科研速览", shortTag: "速览" },
};

const WEEKLY_SECTION_ORDER = [
  "upcoming_deadlines",
  "active_notices",
  "upcoming_activities",
  "campus_research",
];

const EMPTY_FIELD_RE = /^(原文未注明|未注明|暂无|无|不适用|不详|待定|none|null|n\/a|-)$/i;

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

function addDays(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function getIsoWeekLabel(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt - yearStart) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function formatShortRange(startDate, endDate) {
  const [, sm, sd] = startDate.split("-");
  const [, em, ed] = endDate.split("-");
  return `${sm}.${sd}–${em}.${ed}`;
}

function parseArgs(argv) {
  const args = {
    date: getBeijingDateString(new Date()),
    days: 7,
    dryRun: false,
    force: false,
    noLlm: false,
    outputMeta: "",
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--date" && argv[i + 1]) {
      args.date = argv[++i];
    } else if (arg === "--days" && argv[i + 1]) {
      args.days = Math.max(1, Math.min(14, Number(argv[++i]) || 7));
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

function cleanOptionalField(value) {
  if (value === null || value === undefined) return "";
  const trimmed = String(value).replace(/\r?\n/g, " ").trim();
  if (!trimmed || EMPTY_FIELD_RE.test(trimmed)) return "";
  return trimmed;
}

function escapeYamlString(str) {
  return String(str || "")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, " ")
    .trim();
}

function escapeHtmlAttr(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function extractUrlsFromMarkdown(content) {
  const urls = new Set();
  for (const m of content.matchAll(/https?:\/\/mp\.weixin\.qq\.com\/[^\s)"'<>]+/g)) {
    urls.add(m[0]);
  }
  return urls;
}

function loadWeeklyDailyBriefings(startDate, endDate) {
  if (!fs.existsSync(BRIEFINGS_DIR)) return [];
  const entries = fs
    .readdirSync(BRIEFINGS_DIR, { withFileTypes: true })
    .filter((e) => e.isFile() && /^\d{4}-\d{2}-\d{2}\.md$/.test(e.name))
    .map((e) => ({
      date: e.name.slice(0, 10),
      filePath: path.join(BRIEFINGS_DIR, e.name),
    }))
    .filter((e) => e.date >= startDate && e.date <= endDate)
    .sort((a, b) => a.date.localeCompare(b.date));

  return entries.map((entry) => {
    const raw = fs.readFileSync(entry.filePath, "utf8");
    const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, "").trim();
    const itemCount = (body.match(/^###\s+/gm) || []).length;
    return {
      date: entry.date,
      fileName: path.basename(entry.filePath),
      body,
      itemCount,
      urls: extractUrlsFromMarkdown(body),
    };
  });
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 60000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function extractJsonObject(raw) {
  const trimmed = String(raw || "").trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("LLM output did not contain a valid JSON object.");
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

async function summarizeWeeklyWithLLM(startDate, endDate, weekLabel, dailyBriefings) {
  const explicitKey = process.env.BRIEFING_LLM_API_KEY || "";
  const githubToken = process.env.GITHUB_TOKEN || "";
  const apiKey = explicitKey || githubToken;
  if (!apiKey) {
    throw new Error(
      "Missing BRIEFING_LLM_API_KEY (or GITHUB_TOKEN for GitHub Models). Set one or run with --no-llm."
    );
  }

  const useGithubModels = !explicitKey && Boolean(githubToken);
  const baseUrl = (
    process.env.BRIEFING_LLM_BASE_URL ||
    (useGithubModels
      ? "https://models.github.ai/inference"
      : "https://api.deepseek.com/v1")
  ).replace(/\/+$/, "");
  const model =
    process.env.BRIEFING_LLM_MODEL ||
    (useGithubModels ? "openai/gpt-4o-mini" : "deepseek-chat");

  const systemPrompt = `你是「深理工周报」的校园主编，负责在周日晚把过去一周（${startDate} 至 ${endDate}，${weekLabel}）的「深理工简报」日报，提炼成一篇 1 分钟可读完的高价值校园周报。

核心主编原则（周报不是日报的复制粘贴）：
1. **自动剔除已过期活动**：今天是 ${endDate}。如果某个活动/讲座/报名截止时间明显早于 ${endDate} 且已经结束，**不要放进下周待办或活动预告**（除非本身是重大通知或值得留档的重大校园事件，否则直接跳过）。
2. **合并去重**：同一事件如果一周内多次出现，只保留最新最全的一条。
3. **4 个严格互斥栏目（按学生下周行动优先级排序）**：
   - "upcoming_deadlines"（⏰ 下周待办与未截止提醒）：**仅限 ${endDate} 之后仍未截止**的报名、申请、选课、提交事项（必须有明确截止日期）。
   - "active_notices"（📢 本周生效中的重要通知）：仍在生效期的图书馆/宿舍/水电/校车/教务等官方通知。
   - "upcoming_activities"（🎯 下周活动与讲座预告）：${endDate} 之后还能参加的讲座、音乐会、工作坊、团辅、书院活动。
   - "campus_research"（🏫 本周校园与科研速览，固定放最底）：本周值得一眼扫过的校园动态与科研进展，每条控制在 1 句话，科研论文排在该栏最后。
4. **零废话与严禁编造**：
   - source_url 必须原样使用输入日报中出现过的真实 URL，严禁编造或改写。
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

  const payload = dailyBriefings.map((b) => ({
    date: b.date,
    content: b.body.slice(0, 4500),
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
            content: `统计周期：${startDate} 至 ${endDate}（${weekLabel}）\n以下为本周共 ${dailyBriefings.length} 篇日报原文：\n\n${JSON.stringify(payload, null, 2)}`,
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

function buildOfflineWeeklyFallback(dailyBriefings) {
  const items = [];
  const seenUrls = new Set();

  for (const b of dailyBriefings) {
    const blocks = b.body.split(/(?=^###\s+)/m).slice(1);
    for (const block of blocks) {
      const title = block.match(/^###\s+(.+)$/m)?.[1]?.trim() || "";
      const url = block.match(/https?:\/\/mp\.weixin\.qq\.com\/[^\s)"'<>]+/)?.[0] || "";
      if (!title || !url || seenUrls.has(url)) continue;
      seenUrls.add(url);

      const paraLine =
        block
          .split(/\r?\n/)
          .slice(1)
          .map((l) => l.trim())
          .find((l) => l && !l.startsWith("<") && !l.startsWith(":::") && !l.startsWith("#")) || title;
      const sourceName =
        block.match(/来源：([^·<]+)/)?.[1]?.trim() || "校园公众号";

      items.push({
        section: "campus_research",
        tag: "校园通知",
        title,
        quick_label: title.slice(0, 24),
        core_content: paraLine.slice(0, 140),
        time_or_deadline: null,
        location_or_method: null,
        audience: null,
        source_name: sourceName,
        published_date: b.date,
        source_url: url,
      });
    }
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

function renderWeeklyMarkdown(startDate, endDate, weekLabel, digest, validUrls) {
  const sanitized = (digest.items || [])
    .filter((item) => item && item.title && validUrls.has(item.source_url))
    .map((item) => {
      const timeOrDeadline = cleanOptionalField(item.time_or_deadline);
      const locationOrMethod = cleanOptionalField(item.location_or_method);
      const audience = cleanOptionalField(item.audience);

      let section = WEEKLY_SECTIONS[item.section]
        ? item.section
        : "campus_research";
      if (section === "upcoming_deadlines" && !timeOrDeadline) {
        section = "active_notices";
      }

      const tag = ALLOWED_TAGS.has(item.tag) ? item.tag : null;
      return {
        section,
        tag,
        title: String(item.title).trim(),
        quickLabel: String(item.quick_label || item.title).trim(),
        coreContent: String(item.core_content || item.title).trim(),
        timeOrDeadline,
        locationOrMethod,
        audience,
        sourceName: String(item.source_name || "校园公众号").trim(),
        publishedDate: String(item.published_date || endDate).trim(),
        sourceUrl: String(item.source_url).trim(),
      };
    });

  if (sanitized.length === 0) return { markdown: "", items: [] };

  const allTags = [
    "周报",
    ...new Set(sanitized.map((i) => i.tag).filter((t) => t && t !== "周报")),
  ];
  const shortRange = formatShortRange(startDate, endDate);
  const headlineKeywords = String(
    digest.headline_keywords || sanitized[0].quickLabel
  ).trim();
  const title = `${weekLabel} 深理工周报（${shortRange}）｜${headlineKeywords}`;
  const description = String(
    digest.summary || `汇总 ${startDate} 至 ${endDate} 共 ${sanitized.length} 条深理工重点资讯与下周预告。`
  ).trim();

  const orderedItems = WEEKLY_SECTION_ORDER.flatMap((key) =>
    sanitized.filter((i) => i.section === key)
  );

  const lines = [
    "---",
    `slug: "${weekLabel.toLowerCase()}"`,
    `title: "${escapeYamlString(title)}"`,
    `date: ${endDate}T21:00:00+08:00`,
    `tags: [${allTags.join(", ")}]`,
    `description: "${escapeYamlString(description)}"`,
    "---",
    "",
    `<div className="briefing-glance">`,
    `<p className="briefing-glance-title">本周速览（${shortRange}）</p>`,
    `<ul>`,
  ];

  for (const item of orderedItems) {
    const shortTag = WEEKLY_SECTIONS[item.section].shortTag;
    const timeHint = item.timeOrDeadline ? `（${item.timeOrDeadline}）` : "";
    const shortSource = item.sourceName.replace(/^深圳理工大学(?!$)/, "");
    lines.push(
      `<li><span className="briefing-glance-tag">【${shortTag}】</span>${escapeHtmlAttr(item.quickLabel)}${escapeHtmlAttr(timeHint)} <span className="briefing-glance-source">· ${escapeHtmlAttr(shortSource)}</span></li>`
    );
  }

  lines.push(`</ul>`, `</div>`, "", "<!-- truncate -->", "");

  for (const sectionKey of WEEKLY_SECTION_ORDER) {
    const group = sanitized.filter((i) => i.section === sectionKey);
    if (group.length === 0) continue;
    lines.push(WEEKLY_SECTIONS[sectionKey].heading, "");

    if (sectionKey === "campus_research") {
      for (const item of group) {
        const shortSource = item.sourceName.replace(/^深圳理工大学(?!$)/, "");
        lines.push(
          `- **${item.title}**：${item.coreContent}（${shortSource} · [查看原文 ↗](${item.sourceUrl})）`
        );
      }
      lines.push("");
      continue;
    }

    for (const item of group) {
      lines.push(`### ${item.title}`, "", item.coreContent, "");

      const metaSpans = [];
      if (item.timeOrDeadline) {
        metaSpans.push(
          `<span>📅 <strong>时间</strong>：${escapeHtmlAttr(item.timeOrDeadline)}</span>`
        );
      }
      if (item.locationOrMethod) {
        metaSpans.push(
          `<span>📍 <strong>地点</strong>：${escapeHtmlAttr(item.locationOrMethod)}</span>`
        );
      }
      if (item.audience) {
        metaSpans.push(
          `<span>👥 <strong>面向</strong>：${escapeHtmlAttr(item.audience)}</span>`
        );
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

  lines.push(
    `<p className="briefing-footer-note">本周报由自动化流水线根据 ${startDate} 至 ${endDate} 期间发布的「深理工简报」日报去重汇总生成，已自动过滤过期活动，具体安排与报名入口请以原推文为准。</p>`,
    ""
  );

  return {
    markdown: lines.join("\n"),
    items: sanitized,
  };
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const endDate = args.date;
  const startDate = addDays(endDate, -(args.days - 1));
  const weekLabel = getIsoWeekLabel(endDate);
  const targetFile = path.join(BRIEFINGS_DIR, `${endDate}-weekly.md`);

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
    return;
  }

  const dailyBriefings = loadWeeklyDailyBriefings(startDate, endDate);
  const totalRawItems = dailyBriefings.reduce((acc, b) => acc + b.itemCount, 0);
  console.log(
    `[info] Found ${dailyBriefings.length} daily briefing(s) (${totalRawItems} raw items) for ${startDate}..${endDate} (${weekLabel}).`
  );

  if (dailyBriefings.length === 0 || totalRawItems < 2) {
    console.log(`[info] Too few items (${totalRawItems}) in ${weekLabel}. Skipping weekly briefing.`);
    writeMeta(args.outputMeta, {
      weekLabel,
      startDate,
      endDate,
      generated: false,
      reason: "too_few_items",
      filePath: "",
      itemCount: 0,
    });
    return;
  }

  const validUrls = new Set();
  for (const b of dailyBriefings) {
    for (const u of b.urls) validUrls.add(u);
  }

  const digest = args.noLlm
    ? buildOfflineWeeklyFallback(dailyBriefings)
    : await summarizeWeeklyWithLLM(startDate, endDate, weekLabel, dailyBriefings);

  if (digest.skip_week) {
    console.log(`[info] Editor skipped ${weekLabel} (insufficient non-expired items).`);
    writeMeta(args.outputMeta, {
      weekLabel,
      startDate,
      endDate,
      generated: false,
      reason: "filtered_out",
      filePath: "",
      itemCount: 0,
    });
    return;
  }

  const { markdown, items } = renderWeeklyMarkdown(
    startDate,
    endDate,
    weekLabel,
    digest,
    validUrls
  );

  if (!markdown) {
    console.log(`[info] No valid items remained after validation for ${weekLabel}.`);
    writeMeta(args.outputMeta, {
      weekLabel,
      startDate,
      endDate,
      generated: false,
      reason: "empty_after_validation",
      filePath: "",
      itemCount: 0,
    });
    return;
  }

  if (args.dryRun) {
    console.log("\n===== WEEKLY DRY RUN OUTPUT =====\n");
    console.log(markdown);
  } else {
    fs.mkdirSync(BRIEFINGS_DIR, { recursive: true });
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
  });
}

main().catch((err) => {
  console.error("[error]", err);
  process.exit(1);
});
