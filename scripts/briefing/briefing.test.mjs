import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  addDays,
  buildDateWindow,
  callChatCompletionsWithRetry,
  cleanOptionalField,
  escapeMdxText,
  formatShortRange,
  getBeijingDateString,
  getIsoWeekLabel,
  normalizeDateOrNull,
} from "./lib/utils.mjs";
import {
  enrichShortArticleWithVision,
  extractArticleBodyFromHtml,
  extractPosterImageUrls,
} from "./lib/extract.mjs";
import {
  isResearchOnlyItems,
  renderDailyBriefingMarkdown,
  renderShareText,
  renderWeeklyMarkdown,
} from "./lib/render.mjs";
import {
  buildOfflineWeeklyFallback,
  loadWeeklySources,
} from "./generate-weekly-briefing.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const DAILY_SCRIPT = path.join(__dirname, "generate-daily-briefing.mjs");
const WEEKLY_SCRIPT = path.join(__dirname, "generate-weekly-briefing.mjs");

test("date helpers: buildDateWindow handles midnight, month, and year rollovers", () => {
  // 2026-12-22 00:05 Beijing time == 2026-12-21T16:05:00Z
  assert.equal(getBeijingDateString("2026-12-21T16:05:00Z"), "2026-12-22");
  // 2026-12-21 23:55 Beijing time == 2026-12-21T15:55:00Z
  assert.equal(getBeijingDateString("2026-12-21T15:55:00Z"), "2026-12-21");

  assert.deepEqual(buildDateWindow("2027-01-02", 3), [
    "2026-12-30",
    "2026-12-31",
    "2027-01-01",
    "2027-01-02",
  ]);
  assert.deepEqual(buildDateWindow("2026-03-01", 2), [
    "2026-02-27",
    "2026-02-28",
    "2026-03-01",
  ]);
  assert.equal(addDays("2026-12-18", -6), "2026-12-12");
  assert.equal(getIsoWeekLabel("2026-12-18"), "2026-W51");
  assert.equal(formatShortRange("2026-12-14", "2026-12-18"), "12.14–12.18");
  assert.equal(normalizeDateOrNull("2026-12-25"), "2026-12-25");
  assert.equal(normalizeDateOrNull("2026-02-31"), null);
  assert.equal(normalizeDateOrNull("原文未注明"), null);
  assert.equal(cleanOptionalField("暂无"), "");
});

test("escapeMdxText escapes bare <, >, {, }, and & while preserving normal CJK", () => {
  assert.equal(escapeMdxText("深理工校园通知与讲座预告"), "深理工校园通知与讲座预告");
  assert.equal(
    escapeMdxText("报名限额 <100 人，模板 {foo} & {bar}"),
    "报名限额 &lt;100 人，模板 &#123;foo&#125; &amp; &#123;bar&#125;"
  );
  assert.equal(
    escapeMdxText("<script>alert(1)</script>"),
    "&lt;script&gt;alert(1)&lt;/script&gt;"
  );

  // Verify MDX output preserves wrapper tags while escaping unsafe item text
  const url = "https://mp.weixin.qq.com/s/mdxSafeTest001";
  const digest = {
    headline_keywords: "安全测试 <100 {foo}",
    summary: "包含 <100 与 {foo} 的摘要",
    items: [
      {
        section: "notice",
        tag: "校园通知",
        extra_tags: [],
        title: "费用 <100 元的 {实验室} 通知",
        quick_label: "费用 <100 {实验室}",
        core_content: "单次费用 <100 元，须填写 {学号} 与 <学院> 信息。",
        audience: "全体本科生 <大一~大四>",
        time_or_deadline: "2026-12-25 {18:00}",
        expires_at: "2026-12-25",
        location_or_method: "教学楼 <A栋>",
        source_name: "深圳理工大学",
        published_date: "2026-12-22",
        source_url: url,
      },
    ],
  };

  const rendered = renderDailyBriefingMarkdown(
    "2026-12-22",
    digest,
    new Set([url]),
    new Map()
  );
  assert.equal(rendered.publishedDaily, true);
  const mdxBody = rendered.markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, "");
  assert.ok(mdxBody.includes('<div className="briefing-glance">'));
  const glanceSection = mdxBody.split("<!-- truncate -->")[0];
  assert.ok(
    glanceSection.includes(
      `<a href="${url}" target="_blank" rel="noopener noreferrer">查看原文 ↗</a>`
    )
  );
  assert.ok(mdxBody.includes("### 费用 &lt;100 元的 &#123;实验室&#125; 通知"));
  assert.ok(
    mdxBody.includes("单次费用 &lt;100 元，须填写 &#123;学号&#125; 与 &lt;学院&gt; 信息。")
  );
  assert.ok(!mdxBody.includes("{实验室}"));
  assert.ok(!mdxBody.includes("{学号}"));
  assert.ok(!mdxBody.includes("{18:00}"));
  assert.ok(!mdxBody.includes("<100"));
  assert.ok(!mdxBody.includes("<A栋>"));
  assert.ok(!mdxBody.includes("<大一~大四>"));
});

test("extractPosterImageUrls filters #js_content images cleanly", () => {
  const html = `
    <html>
      <body>
        <img class="header-banner" src="https://mmbiz.qpic.cn/outside_should_skip.jpg" width="800" height="600" />
        <div id="js_content">
          <p>扫码关注</p>
          <img data-src="https://mmbiz.qpic.cn/mmbiz_png/tiny_icon.png" width="32" height="32" />
          <img data-src="https://mmbiz.qpic.cn/mmbiz_gif/divider.gif?wx_fmt=gif" width="600" height="40" />
          <img data-src="https://mmbiz.qpic.cn/mmbiz_png/avatar_headimg.png" alt="头像" width="300" height="300" />
          <img data-src="https://mmbiz.qpic.cn/mmbiz_png/poster_1.jpg?wx_fmt=jpeg&amp;from=appmsg" data-w="1080" data-h="1920" />
          <img src="//mmbiz.qpic.cn/mmbiz_png/poster_2.png?wx_fmt=png" style="width: 900px; height: 1200px;" />
          <img data-src="https://mmbiz.qpic.cn/mmbiz_png/poster_1.jpg?wx_fmt=jpeg&amp;from=appmsg" />
          <img data-src="https://mmbiz.qpic.cn/mmbiz_png/poster_3.jpg?wx_fmt=jpeg" />
          <img data-src="https://mmbiz.qpic.cn/mmbiz_png/event_qrcode.png" alt="报名二维码" width="400" height="400" />
        </div>
        <script>var ct = "1797500000";</script>
      </body>
    </html>
  `;

  const urls = extractPosterImageUrls(html, 2);
  assert.deepEqual(urls, [
    "https://mmbiz.qpic.cn/mmbiz_png/poster_1.jpg?wx_fmt=jpeg&from=appmsg",
    "https://mmbiz.qpic.cn/mmbiz_png/poster_2.png?wx_fmt=png",
  ]);

  const body = extractArticleBodyFromHtml(html);
  assert.ok(body.includes("扫码关注"));
});

test("enrichShortArticleWithVision enriches short poster articles and swallows vision errors", async () => {
  let calledPayload = null;
  const mockOkFetch = async (_url, opts) => {
    calledPayload = JSON.parse(opts.body);
    return {
      ok: true,
      async json() {
        return {
          choices: [
            {
              message: {
                content: "主题：深理工人工智能前沿讲座\n时间：2026-12-26 19:00\n地点：主楼报告厅",
              },
            },
          ],
        };
      },
    };
  };

  const shortArticle = {
    title: "讲座预告｜海报见正文",
    url: "https://mp.weixin.qq.com/s/posterOnly1",
    content: "点击海报查看详情",
    posterImageUrls: ["https://mmbiz.qpic.cn/poster_lecture.jpg"],
  };

  const enriched = await enrichShortArticleWithVision(
    shortArticle,
    { apiKey: "test-key", baseUrl: "https://api.example.com/v1", model: "gpt-4o-mini" },
    mockOkFetch
  );
  assert.equal(enriched.visionEnriched, true);
  assert.ok(enriched.content.includes("深理工人工智能前沿讲座"));
  assert.equal(calledPayload.messages[0].content[1].type, "image_url");
  assert.equal(
    calledPayload.messages[0].content[1].image_url.url,
    "https://mmbiz.qpic.cn/poster_lecture.jpg"
  );

  // Long article (>=250 chars) should NOT call vision API
  let longFetchCalled = false;
  const longArticle = {
    ...shortArticle,
    content: "这是一篇很长的文字推文。".repeat(30),
  };
  const untouched = await enrichShortArticleWithVision(
    longArticle,
    { apiKey: "test-key" },
    async () => {
      longFetchCalled = true;
      throw new Error("should not be called");
    }
  );
  assert.equal(longFetchCalled, false);
  assert.equal(untouched.content, longArticle.content);

  // Vision error (e.g. non-vision model returns HTTP 400) must be swallowed gracefully
  const fallback = await enrichShortArticleWithVision(
    shortArticle,
    { apiKey: "test-key", model: "deepseek-chat" },
    async () => ({ ok: false, status: 400 })
  );
  assert.equal(fallback.content, shortArticle.content);
  assert.equal(fallback.visionEnriched, undefined);
});

test("Strong vs Weak tiering: research-only day saves JSON only unless --force; actionable day publishes MD + JSON + shareText", () => {
  const researchUrl = "https://mp.weixin.qq.com/s/researchOnly001";
  const researchDigest = {
    headline_keywords: "钙钛矿电池科研进展",
    summary: "材料学院在 Nature Communications 发表最新论文。",
    items: [
      {
        section: "research",
        tag: "科研动态",
        extra_tags: [],
        title: "材料学院发表钙钛矿电池新论文",
        quick_label: "材料学院发表钙钛矿电池新论文",
        core_content: "研究团队在宽带隙钙钛矿领域取得新进展。",
        audience: null,
        time_or_deadline: null,
        expires_at: null,
        location_or_method: null,
        source_name: "深圳理工大学",
        published_date: "2026-12-20",
        source_url: researchUrl,
      },
    ],
  };

  assert.equal(isResearchOnlyItems(researchDigest.items), true);

  const weakRes = renderDailyBriefingMarkdown(
    "2026-12-20",
    researchDigest,
    new Set([researchUrl]),
    new Map()
  );
  assert.equal(weakRes.publishedDaily, false);
  assert.equal(weakRes.markdown, "");
  assert.equal(weakRes.dataRecord.publishedDaily, false);
  assert.equal(weakRes.dataRecord.items.length, 1);
  assert.equal(weakRes.dataRecord.items[0].expiresAt, null);

  // With force=true, standalone markdown IS rendered
  const forcedRes = renderDailyBriefingMarkdown(
    "2026-12-20",
    researchDigest,
    new Set([researchUrl]),
    new Map(),
    { force: true }
  );
  assert.equal(forcedRes.publishedDaily, true);
  assert.ok(forcedRes.markdown.includes("## 🔬 科研进展"));

  // End-to-end CLI verification using temporary isolated directories
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "suat-briefing-test-"));
  try {
    const briefingsDir = path.join(tmpDir, "briefings");
    const dataDir = path.join(tmpDir, "data", "briefings");
    const feedPath = path.join(tmpDir, "feed.json");
    const metaPath = path.join(tmpDir, "meta.json");
    const sharePath = path.join(tmpDir, "share.txt");

    // 1) Research-only day via CLI
    fs.writeFileSync(
      feedPath,
      JSON.stringify({
        title: "深圳理工大学",
        items: [
          {
            title: "材料学院在 Nature 发表钙钛矿科研突破成果",
            url: researchUrl,
            date_published: "2026-12-20T18:00:00+08:00",
            content_text: "研究团队在 Nature 发表论文，提出新型钙钛矿设计原则。",
            author: { name: "深圳理工大学" },
          },
        ],
      }),
      "utf8"
    );

    const outWeak = execFileSync(
      process.execPath,
      [
        DAILY_SCRIPT,
        "--date",
        "2026-12-20",
        "--feed-file",
        feedPath,
        "--briefings-dir",
        briefingsDir,
        "--data-dir",
        dataDir,
        "--no-llm",
        "--output-meta",
        metaPath,
        "--output-share",
        sharePath,
      ],
      { cwd: REPO_ROOT, encoding: "utf8" }
    );

    assert.ok(
      outWeak.includes(
        "only has research items; saved to data/briefings/2026-12-20.json for weekly digest instead of standalone daily."
      )
    );
    assert.equal(fs.existsSync(path.join(briefingsDir, "2026-12-20.md")), false);
    assert.equal(fs.existsSync(path.join(dataDir, "2026-12-20.json")), true);

    const savedWeakJson = JSON.parse(
      fs.readFileSync(path.join(dataDir, "2026-12-20.json"), "utf8")
    );
    assert.equal(savedWeakJson.publishedDaily, false);
    assert.equal(savedWeakJson.items[0].section, "research");

    const weakMeta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    assert.equal(weakMeta.generated, false);
    assert.equal(weakMeta.reason, "research_only_saved");
    assert.equal(weakMeta.dataFiles.length, 1);
    assert.equal(weakMeta.generatedFiles.length, 0);

    // 2) Actionable day via CLI
    const noticeUrl = "https://mp.weixin.qq.com/s/actionableNotice002";
    fs.writeFileSync(
      feedPath,
      JSON.stringify({
        title: "深圳理工大学图书馆",
        items: [
          {
            title: "期末复习周图书馆延时开放至 23:30",
            url: noticeUrl,
            date_published: "2026-12-21T10:00:00+08:00",
            content_text: "即日起至 1 月 15 日，图书馆三楼至五楼自习区延时开放至 23:30。",
            author: { name: "深圳理工大学图书馆" },
            _section: "notice",
          },
        ],
      }),
      "utf8"
    );

    execFileSync(
      process.execPath,
      [
        DAILY_SCRIPT,
        "--date",
        "2026-12-21",
        "--feed-file",
        feedPath,
        "--briefings-dir",
        briefingsDir,
        "--data-dir",
        dataDir,
        "--no-llm",
        "--output-meta",
        metaPath,
        "--output-share",
        sharePath,
      ],
      { cwd: REPO_ROOT, encoding: "utf8" }
    );

    assert.equal(fs.existsSync(path.join(briefingsDir, "2026-12-21.md")), true);
    assert.equal(fs.existsSync(path.join(dataDir, "2026-12-21.json")), true);

    const savedStrongJson = JSON.parse(
      fs.readFileSync(path.join(dataDir, "2026-12-21.json"), "utf8")
    );
    assert.equal(savedStrongJson.publishedDaily, true);
    assert.ok(
      savedStrongJson.shareText.includes(
        "https://suat-handbook.netlify.app/briefing/2026-12-21"
      )
    );

    const strongMeta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    assert.equal(strongMeta.generated, true);
    assert.equal(strongMeta.generatedFiles.length, 1);
    assert.equal(strongMeta.dataFiles.length, 1);

    const shareTxt = fs.readFileSync(sharePath, "utf8");
    assert.ok(shareTxt.includes("📌 深理工简报｜2026-12-21"));
    assert.ok(shareTxt.includes("期末复习周图书馆延时开放"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Weekly reader merges JSON (including publishedDaily: false) + legacy MD fallback and deduplicates by URL", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "suat-weekly-test-"));
  try {
    const briefingsDir = path.join(tmpDir, "briefings");
    const dataDir = path.join(tmpDir, "data", "briefings");
    fs.mkdirSync(briefingsDir, { recursive: true });
    fs.mkdirSync(dataDir, { recursive: true });

    const sharedUrl = "https://mp.weixin.qq.com/s/sharedNotice001";
    const researchUrl = "https://mp.weixin.qq.com/s/unpublishedResearch002";
    const legacyUrl = "https://mp.weixin.qq.com/s/legacyActivity003";

    // Day 1: SSOT JSON with publishedDaily: false (research-only day!)
    fs.writeFileSync(
      path.join(dataDir, "2026-12-16.json"),
      JSON.stringify({
        date: "2026-12-16",
        generatedAt: "2026-12-16T14:30:00.000Z",
        publishedDaily: false,
        headlineKeywords: "科研突破",
        summary: "科研成果速览",
        items: [
          {
            section: "research",
            tag: "科研动态",
            extraTags: [],
            title: "合成生物学院发表 Science 论文",
            quickLabel: "合成生物学院发表 Science 论文",
            coreContent: "团队在合成生物学领域发表重要成果。",
            audience: "",
            timeOrDeadline: "",
            expiresAt: null,
            locationOrMethod: "",
            sourceName: "深圳理工大学",
            publishedDate: "2026-12-16",
            sourceUrl: researchUrl,
            affectsDocPath: null,
            affectsDocNote: null,
          },
          {
            section: "notice",
            tag: "校园通知",
            extraTags: [],
            title: "校车时刻表调整（初版）",
            quickLabel: "校车时刻表调整",
            coreContent: "初版通知。",
            audience: "",
            timeOrDeadline: "2026-12-16 起",
            expiresAt: null,
            locationOrMethod: "",
            sourceName: "SUAT学生工作",
            publishedDate: "2026-12-16",
            sourceUrl: sharedUrl,
            affectsDocPath: null,
            affectsDocNote: null,
          },
        ],
        shareText: "",
      }),
      "utf8"
    );

    // Day 2: SSOT JSON with duplicate URL (newer date + richer content should win)
    fs.writeFileSync(
      path.join(dataDir, "2026-12-18.json"),
      JSON.stringify({
        date: "2026-12-18",
        generatedAt: "2026-12-18T14:30:00.000Z",
        publishedDaily: true,
        headlineKeywords: "校车时刻表更新",
        summary: "校车最新班次通知",
        items: [
          {
            section: "notice",
            tag: "校园通知",
            extraTags: [],
            title: "校车时刻表调整（最新完整版）",
            quickLabel: "校车最新时刻表",
            coreContent: "自下周一起新增早晚高峰往返光明地铁站接驳车班次，每 15 分钟一班。",
            audience: "全体师生",
            timeOrDeadline: "2026-12-21 起",
            expiresAt: null,
            locationOrMethod: "学校南门乘车点",
            sourceName: "SUAT学生工作",
            publishedDate: "2026-12-18",
            sourceUrl: sharedUrl,
            affectsDocPath: null,
            affectsDocNote: null,
          },
        ],
        shareText: "",
      }),
      "utf8"
    );

    // Day 3: Legacy markdown ONLY (no JSON for 2026-12-19)
    fs.writeFileSync(
      path.join(briefingsDir, "2026-12-19.md"),
      [
        "---",
        'slug: "2026-12-19"',
        'title: "2026-12-19 深理工简报｜跨年音乐节"',
        "date: 2026-12-19T22:30:00+08:00",
        "tags: [日报, 活动讲座]",
        "---",
        "",
        "## 🎯 活动与讲座",
        "",
        "### 深理工跨年草坪音乐节",
        "",
        "本周日晚举办校园草坪音乐节，欢迎全校同学报名参与。",
        "",
        '<div className="briefing-meta"><span>📅 <strong>时间</strong>：2026-12-25 19:00</span><span>📍 <strong>地点</strong>：中心草坪</span></div>',
        "",
        `<p className="briefing-source">来源：深圳理工大学曙光书院 · 2026-12-19 · <a href="${legacyUrl}" target="_blank" rel="noopener noreferrer">查看原文 ↗</a></p>`,
        "",
      ].join("\n"),
      "utf8"
    );

    const sources = loadWeeklySources("2026-12-14", "2026-12-20", {
      dataDir,
      briefingsDir,
    });

    assert.equal(sources.jsonDayCount, 2);
    assert.equal(sources.markdownDayCount, 1);
    assert.equal(sources.items.length, 3); // 4 raw items deduplicated to 3 by URL

    const urls = new Set(sources.items.map((i) => i.sourceUrl));
    assert.equal(urls.has(researchUrl), true); // publishedDaily: false included!
    assert.equal(urls.has(sharedUrl), true);
    assert.equal(urls.has(legacyUrl), true);

    const dedupedNotice = sources.items.find((i) => i.sourceUrl === sharedUrl);
    assert.equal(dedupedNotice.title, "校车时刻表调整（最新完整版）");

    const fallbackDigest = buildOfflineWeeklyFallback(sources, "2026-12-20");
    assert.equal(fallbackDigest.skip_week, false);
    const rendered = renderWeeklyMarkdown(
      "2026-12-14",
      "2026-12-20",
      "2026-W51",
      fallbackDigest,
      sources.validUrls
    );
    assert.ok(rendered.markdown.includes("briefing-glance briefing-glance--weekly"));
    const weeklyGlance = rendered.markdown.split("<!-- truncate -->")[0];
    assert.ok(
      weeklyGlance.includes(
        `<a href="${sharedUrl}" target="_blank" rel="noopener noreferrer">查看原文 ↗</a>`
      )
    );
    assert.ok(rendered.markdown.includes("合成生物学院发表 Science 论文"));
    assert.ok(rendered.markdown.includes("深理工跨年草坪音乐节"));
    assert.ok(
      rendered.shareText.includes(
        "https://suat-handbook.netlify.app/briefing/2026-w51"
      )
    );

    // End-to-end weekly CLI with --output-share
    const weeklyMetaPath = path.join(tmpDir, "weekly-meta.json");
    const weeklySharePath = path.join(tmpDir, "weekly-share.txt");
    execFileSync(
      process.execPath,
      [
        WEEKLY_SCRIPT,
        "--date",
        "2026-12-20",
        "--briefings-dir",
        briefingsDir,
        "--data-dir",
        dataDir,
        "--no-llm",
        "--output-meta",
        weeklyMetaPath,
        "--output-share",
        weeklySharePath,
      ],
      { cwd: REPO_ROOT, encoding: "utf8" }
    );

    assert.equal(
      fs.existsSync(path.join(briefingsDir, "2026-12-20-weekly.md")),
      true
    );
    const shareText = fs.readFileSync(weeklySharePath, "utf8");
    assert.ok(shareText.includes("🗞️ 深理工周报｜2026-W51"));
    assert.ok(shareText.includes("https://suat-handbook.netlify.app/briefing/2026-w51"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("callChatCompletionsWithRetry disables thinking for Zhipu glm-4.5+ models", async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody = null;
  globalThis.fetch = async (_url, opts) => {
    capturedBody = JSON.parse(opts.body);
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ ok: true }) } }],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };
  try {
    const result = await callChatCompletionsWithRetry({
      apiKey: "test-key",
      baseUrl: "https://open.bigmodel.cn/api/paas/v4",
      model: "glm-4.5-flash",
      messages: [{ role: "user", content: "hi" }],
      timeoutMs: 5000,
      maxAttempts: 1,
    });
    assert.deepEqual(result, { ok: true });
    assert.deepEqual(capturedBody.thinking, { type: "disabled" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Seed SSOT JSON files match schema and shareText helper", () => {
  for (const date of ["2026-12-11", "2026-12-17"]) {
    const filePath = path.join(REPO_ROOT, "data", "briefings", `${date}.json`);
    assert.equal(fs.existsSync(filePath), true, `Missing seed file ${filePath}`);
    const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
    assert.equal(data.date, date);
    assert.equal(typeof data.generatedAt, "string");
    assert.equal(data.publishedDaily, true);
    assert.equal(typeof data.headlineKeywords, "string");
    assert.equal(typeof data.summary, "string");
    assert.ok(Array.isArray(data.items) && data.items.length >= 1);
    for (const item of data.items) {
      assert.ok(
        ["notice", "activity", "deadline", "campus", "research"].includes(
          item.section
        )
      );
      assert.equal(typeof item.title, "string");
      assert.equal(typeof item.quickLabel, "string");
      assert.equal(typeof item.coreContent, "string");
      assert.ok(
        item.expiresAt === null || /^\d{4}-\d{2}-\d{2}$/.test(item.expiresAt)
      );
      assert.ok(/^https?:\/\//.test(item.sourceUrl));
    }
    const expectedShare = renderShareText("daily", data);
    assert.equal(data.shareText, expectedShare);
  }
});
