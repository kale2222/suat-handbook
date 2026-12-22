import {
  cleanOptionalField,
  escapeHtmlAttr,
  escapeMdxText,
  escapeYamlString,
  formatShortRange,
  normalizeDateOrNull,
  shortenSourceName,
} from "./utils.mjs";

export const SITE_BASE_URL = "https://suat-handbook.netlify.app";

export const ALLOWED_DAILY_TAGS = new Set([
  "校园通知",
  "活动讲座",
  "截止提醒",
  "科研动态",
  "书院生活",
  "规则变动",
]);

export const ALLOWED_WEEKLY_TAGS = new Set([
  "周报",
  "校园通知",
  "活动讲座",
  "截止提醒",
  "科研动态",
  "书院生活",
  "规则变动",
]);

export const DAILY_SECTION_META = {
  notice: { heading: "## 📢 校园通知", shortTag: "通知", emoji: "📢" },
  activity: { heading: "## 🎯 活动与讲座", shortTag: "活动", emoji: "🎯" },
  deadline: { heading: "## ⏰ 截止提醒", shortTag: "截止", emoji: "⏰" },
  campus: { heading: "## 🏫 校园与书院动态", shortTag: "校园", emoji: "🏫" },
  research: { heading: "## 🔬 科研进展", shortTag: "科研", emoji: "🔬" },
};

export const DAILY_SECTION_ORDER = [
  "notice",
  "activity",
  "deadline",
  "campus",
  "research",
];

export const WEEKLY_SECTION_META = {
  upcoming_deadlines: {
    heading: "## ⏰ 下周待办与未截止提醒",
    shortTag: "待办",
    emoji: "⏰",
  },
  active_notices: {
    heading: "## 📢 本周生效中的重要通知",
    shortTag: "通知",
    emoji: "📢",
  },
  upcoming_activities: {
    heading: "## 🎯 下周活动与讲座预告",
    shortTag: "活动",
    emoji: "🎯",
  },
  campus_research: {
    heading: "## 🏫 本周校园与科研速览",
    shortTag: "速览",
    emoji: "🏫",
  },
};

export const WEEKLY_SECTION_ORDER = [
  "upcoming_deadlines",
  "active_notices",
  "upcoming_activities",
  "campus_research",
];

const DEFAULT_TAG_BY_DAILY_SECTION = {
  notice: "校园通知",
  activity: "活动讲座",
  deadline: "截止提醒",
  campus: "书院生活",
  research: "科研动态",
};

export function isResearchOnlyItems(items) {
  return (
    Array.isArray(items) &&
    items.length > 0 &&
    items.every((item) => item && item.section === "research")
  );
}

export function renderShareText(kind, meta = {}) {
  const items = Array.isArray(meta.items) ? meta.items : [];
  if (kind === "weekly") {
    const weekLabel = String(meta.weekLabel || "").trim();
    const shortRange =
      meta.startDate && meta.endDate
        ? formatShortRange(meta.startDate, meta.endDate)
        : "";
    const ordered = WEEKLY_SECTION_ORDER.flatMap((key) =>
      items.filter((i) => i.section === key)
    );
    const displayItems = (ordered.length > 0 ? ordered : items).slice(0, 5);
    const header = shortRange
      ? `🗞️ 深理工周报｜${weekLabel}（${shortRange}）`
      : `🗞️ 深理工周报｜${weekLabel}`;
    const lines = [header];
    if (meta.summary) {
      lines.push(String(meta.summary).trim());
    }
    lines.push("");
    for (const item of displayItems) {
      const secMeta =
        WEEKLY_SECTION_META[item.section] || WEEKLY_SECTION_META.campus_research;
      const label = String(item.quickLabel || item.title || "").trim();
      const timeHint = item.timeOrDeadline ? `（${item.timeOrDeadline}）` : "";
      lines.push(`${secMeta.emoji}【${secMeta.shortTag}】${label}${timeHint}`);
    }
    if (items.length > displayItems.length) {
      lines.push(`……等共 ${items.length} 条本周重点`);
    }
    const directUrl =
      meta.url ||
      `${SITE_BASE_URL}/briefing/${encodeURIComponent(weekLabel.toLowerCase())}`;
    lines.push("", `👉 完整周报与原文入口：${directUrl}`);
    return lines.join("\n");
  }

  // Daily share text
  const date = String(meta.date || "").trim();
  const shareOrder = ["notice", "deadline", "activity", "campus", "research"];
  const ordered = shareOrder.flatMap((key) =>
    items.filter((i) => i.section === key)
  );
  const displayItems = (ordered.length > 0 ? ordered : items).slice(0, 5);
  const lines = [`📌 深理工简报｜${date}`];
  if (meta.summary) {
    lines.push(String(meta.summary).trim());
  }
  lines.push("");
  for (const item of displayItems) {
    const secMeta =
      DAILY_SECTION_META[item.section] || DAILY_SECTION_META.campus;
    const label = String(item.quickLabel || item.title || "").trim();
    const timeHint = item.timeOrDeadline ? `（${item.timeOrDeadline}）` : "";
    lines.push(`${secMeta.emoji}【${secMeta.shortTag}】${label}${timeHint}`);
  }
  if (items.length > displayItems.length) {
    lines.push(`……等共 ${items.length} 条校园资讯`);
  }
  const directUrl =
    meta.url ||
    (meta.publishedDaily === false
      ? `${SITE_BASE_URL}/briefing`
      : `${SITE_BASE_URL}/briefing/${encodeURIComponent(date)}`);
  lines.push("", `👉 完整简报与原文链接：${directUrl}`);
  return lines.join("\n");
}

export function sanitizeDailyItems(date, digest, validUrls, docsMap = new Map()) {
  const urlSet = validUrls instanceof Set ? validUrls : new Set(validUrls || []);
  return (digest?.items || [])
    .filter((item) => item && item.title && urlSet.has(item.source_url ?? item.sourceUrl))
    .map((item) => {
      const timeOrDeadline = cleanOptionalField(
        item.time_or_deadline ?? item.timeOrDeadline
      );
      const locationOrMethod = cleanOptionalField(
        item.location_or_method ?? item.locationOrMethod
      );
      const audience = cleanOptionalField(item.audience);
      const expiresAt = normalizeDateOrNull(item.expires_at ?? item.expiresAt);

      let section = DAILY_SECTION_META[item.section]
        ? item.section
        : item.section === "event"
          ? "activity"
          : "campus";
      if (section === "deadline" && !timeOrDeadline) {
        section = "notice";
      }

      const mainTag = ALLOWED_DAILY_TAGS.has(item.tag)
        ? item.tag
        : DEFAULT_TAG_BY_DAILY_SECTION[section];
      const rawExtra = Array.isArray(item.extra_tags ?? item.extraTags)
        ? item.extra_tags ?? item.extraTags
        : [];
      const docPathCandidate = item.affects_doc_path ?? item.affectsDocPath;
      const docPath =
        docPathCandidate && docsMap.has(docPathCandidate)
          ? docPathCandidate
          : null;

      const extraTags = [
        ...new Set(
          [...rawExtra, ...(docPath ? ["规则变动"] : [])].filter(
            (t) => ALLOWED_DAILY_TAGS.has(t) && t !== mainTag
          )
        ),
      ];

      return {
        section,
        tag: mainTag,
        extraTags,
        title: String(item.title).trim(),
        quickLabel: String(item.quick_label ?? item.quickLabel ?? item.title).trim(),
        coreContent: String(item.core_content ?? item.coreContent ?? item.title).trim(),
        audience,
        timeOrDeadline,
        expiresAt,
        locationOrMethod,
        sourceName: String(item.source_name ?? item.sourceName ?? "校园公众号").trim(),
        publishedDate: String(item.published_date ?? item.publishedDate ?? date).trim(),
        sourceUrl: String(item.source_url ?? item.sourceUrl).trim(),
        affectsDocPath: docPath,
        affectsDocNote: docPath
          ? String(
              item.affects_doc_note ??
                item.affectsDocNote ??
                "建议核对对应常青手册页面是否需要更新"
            ).trim()
          : null,
      };
    });
}

export function renderDailyBriefingMarkdown(
  date,
  digest,
  validUrls,
  docsMap = new Map(),
  options = {}
) {
  const sanitizedItems = sanitizeDailyItems(date, digest, validUrls, docsMap);
  if (sanitizedItems.length === 0) {
    return {
      markdown: "",
      items: [],
      affectedDocs: [],
      dataRecord: null,
      publishedDaily: false,
      shareText: "",
    };
  }

  const force = Boolean(options.force);
  const researchOnly = isResearchOnlyItems(sanitizedItems);
  const publishedDaily = force || !researchOnly;

  const allTags = [
    "日报",
    ...new Set(
      sanitizedItems
        .flatMap((i) => [i.tag, ...(i.extraTags || [])])
        .filter((t) => t && t !== "日报")
    ),
  ];
  const headlineKeywords = String(
    digest.headline_keywords ?? digest.headlineKeywords ?? sanitizedItems[0].quickLabel
  ).trim();
  const title = `${date} 深理工简报｜${headlineKeywords}`;
  const description = String(
    digest.summary || `今日共收录 ${sanitizedItems.length} 条校园公众号资讯。`
  ).trim();

  const shareText = renderShareText("daily", {
    date,
    headlineKeywords,
    summary: description,
    items: sanitizedItems,
    publishedDaily,
  });

  const dataRecord = {
    date,
    generatedAt: options.generatedAt || new Date().toISOString(),
    publishedDaily,
    headlineKeywords,
    summary: description,
    items: sanitizedItems,
    shareText,
  };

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

  if (!publishedDaily) {
    return {
      markdown: "",
      items: sanitizedItems,
      affectedDocs,
      dataRecord,
      publishedDaily: false,
      shareText,
    };
  }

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

  const orderedItems = DAILY_SECTION_ORDER.flatMap((key) =>
    sanitizedItems.filter((i) => i.section === key)
  );

  for (const item of orderedItems) {
    const shortTag = DAILY_SECTION_META[item.section].shortTag;
    const timeHint = item.timeOrDeadline ? `（${item.timeOrDeadline}）` : "";
    const shortSource = shortenSourceName(item.sourceName);
    const sourceLink = item.sourceUrl
      ? ` · <a href="${escapeHtmlAttr(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">查看原文 ↗</a>`
      : "";
    lines.push(
      `<li><span className="briefing-glance-tag">【${shortTag}】</span>${escapeMdxText(item.quickLabel)}${escapeMdxText(timeHint)} <span className="briefing-glance-source">· ${escapeMdxText(shortSource)}${sourceLink}</span></li>`
    );
  }

  lines.push(`</ul>`, `</div>`, "", "<!-- truncate -->", "");

  for (const sectionKey of DAILY_SECTION_ORDER) {
    const group = sanitizedItems.filter((i) => i.section === sectionKey);
    if (group.length === 0) continue;
    lines.push(DAILY_SECTION_META[sectionKey].heading, "");
    for (const item of group) {
      lines.push(
        `### ${escapeMdxText(item.title)}`,
        "",
        escapeMdxText(item.coreContent),
        ""
      );

      const metaSpans = [];
      if (item.timeOrDeadline) {
        metaSpans.push(
          `<span>📅 <strong>时间</strong>：${escapeMdxText(item.timeOrDeadline)}</span>`
        );
      }
      if (item.locationOrMethod) {
        metaSpans.push(
          `<span>📍 <strong>地点</strong>：${escapeMdxText(item.locationOrMethod)}</span>`
        );
      }
      if (item.audience) {
        metaSpans.push(
          `<span>👥 <strong>面向</strong>：${escapeMdxText(item.audience)}</span>`
        );
      }
      if (metaSpans.length > 0) {
        lines.push(
          `<div className="briefing-meta">${metaSpans.join("")}</div>`,
          ""
        );
      }

      lines.push(
        `<p className="briefing-source">来源：${escapeMdxText(item.sourceName)} · ${escapeMdxText(item.publishedDate)} · <a href="${escapeHtmlAttr(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">查看原文 ↗</a></p>`,
        ""
      );
    }
  }

  if (affectedDocs.length > 0) {
    lines.push(":::tip 手册同步提醒");
    for (const ref of affectedDocs) {
      lines.push(
        `- **${escapeMdxText(ref.itemTitle)}**：${escapeMdxText(ref.note)}（相关页面：[${escapeMdxText(ref.docTitle)}](${ref.route})）`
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
    dataRecord,
    publishedDaily: true,
    shareText,
  };
}

export function renderWeeklyMarkdown(
  startDate,
  endDate,
  weekLabel,
  digest,
  validUrls
) {
  const urlSet = validUrls instanceof Set ? validUrls : new Set(validUrls || []);
  const sanitized = (digest?.items || [])
    .filter((item) => item && item.title && urlSet.has(item.source_url ?? item.sourceUrl))
    .map((item) => {
      const timeOrDeadline = cleanOptionalField(
        item.time_or_deadline ?? item.timeOrDeadline
      );
      const locationOrMethod = cleanOptionalField(
        item.location_or_method ?? item.locationOrMethod
      );
      const audience = cleanOptionalField(item.audience);

      let section = WEEKLY_SECTION_META[item.section]
        ? item.section
        : "campus_research";
      if (section === "upcoming_deadlines" && !timeOrDeadline) {
        section = "active_notices";
      }

      const tag = ALLOWED_WEEKLY_TAGS.has(item.tag) ? item.tag : null;
      return {
        section,
        tag,
        title: String(item.title).trim(),
        quickLabel: String(item.quick_label ?? item.quickLabel ?? item.title).trim(),
        coreContent: String(item.core_content ?? item.coreContent ?? item.title).trim(),
        timeOrDeadline,
        locationOrMethod,
        audience,
        sourceName: String(item.source_name ?? item.sourceName ?? "校园公众号").trim(),
        publishedDate: String(item.published_date ?? item.publishedDate ?? endDate).trim(),
        sourceUrl: String(item.source_url ?? item.sourceUrl).trim(),
      };
    });

  if (sanitized.length === 0) {
    return { markdown: "", items: [], shareText: "" };
  }

  const allTags = [
    "周报",
    ...new Set(sanitized.map((i) => i.tag).filter((t) => t && t !== "周报")),
  ];
  const shortRange = formatShortRange(startDate, endDate);
  const headlineKeywords = String(
    digest.headline_keywords ?? digest.headlineKeywords ?? sanitized[0].quickLabel
  ).trim();
  const title = `${weekLabel} 深理工周报（${shortRange}）｜${headlineKeywords}`;
  const description = String(
    digest.summary ||
      `汇总 ${startDate} 至 ${endDate} 共 ${sanitized.length} 条深理工重点资讯与下周预告。`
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
    `<div className="briefing-glance briefing-glance--weekly">`,
    `<p className="briefing-glance-title">本周速览（${shortRange}）</p>`,
    `<ul>`,
  ];

  for (const item of orderedItems) {
    const shortTag = WEEKLY_SECTION_META[item.section].shortTag;
    const timeHint = item.timeOrDeadline ? `（${item.timeOrDeadline}）` : "";
    const shortSource = shortenSourceName(item.sourceName);
    const sourceLink = item.sourceUrl
      ? ` · <a href="${escapeHtmlAttr(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">查看原文 ↗</a>`
      : "";
    lines.push(
      `<li><span className="briefing-glance-tag">【${shortTag}】</span>${escapeMdxText(item.quickLabel)}${escapeMdxText(timeHint)} <span className="briefing-glance-source">· ${escapeMdxText(shortSource)}${sourceLink}</span></li>`
    );
  }

  lines.push(`</ul>`, `</div>`, "", "<!-- truncate -->", "");

  for (const sectionKey of WEEKLY_SECTION_ORDER) {
    const group = sanitized.filter((i) => i.section === sectionKey);
    if (group.length === 0) continue;
    lines.push(WEEKLY_SECTION_META[sectionKey].heading, "");

    if (sectionKey === "campus_research") {
      for (const item of group) {
        const shortSource = shortenSourceName(item.sourceName);
        lines.push(
          `- **${escapeMdxText(item.title)}**：${escapeMdxText(item.coreContent)}（${escapeMdxText(shortSource)} · [查看原文 ↗](${item.sourceUrl})）`
        );
      }
      lines.push("");
      continue;
    }

    for (const item of group) {
      lines.push(
        `### ${escapeMdxText(item.title)}`,
        "",
        escapeMdxText(item.coreContent),
        ""
      );

      const metaSpans = [];
      if (item.timeOrDeadline) {
        metaSpans.push(
          `<span>📅 <strong>时间</strong>：${escapeMdxText(item.timeOrDeadline)}</span>`
        );
      }
      if (item.locationOrMethod) {
        metaSpans.push(
          `<span>📍 <strong>地点</strong>：${escapeMdxText(item.locationOrMethod)}</span>`
        );
      }
      if (item.audience) {
        metaSpans.push(
          `<span>👥 <strong>面向</strong>：${escapeMdxText(item.audience)}</span>`
        );
      }
      if (metaSpans.length > 0) {
        lines.push(
          `<div className="briefing-meta">${metaSpans.join("")}</div>`,
          ""
        );
      }

      lines.push(
        `<p className="briefing-source">来源：${escapeMdxText(item.sourceName)} · ${escapeMdxText(item.publishedDate)} · <a href="${escapeHtmlAttr(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">查看原文 ↗</a></p>`,
        ""
      );
    }
  }

  lines.push(
    `<p className="briefing-footer-note">本周报由自动化流水线根据 ${startDate} 至 ${endDate} 期间收录的「深理工简报」数据去重汇总生成，已自动过滤过期活动，具体安排与报名入口请以原推文为准。</p>`,
    ""
  );

  const shareText = renderShareText("weekly", {
    weekLabel,
    startDate,
    endDate,
    headlineKeywords,
    summary: description,
    items: sanitized,
  });

  return {
    markdown: lines.join("\n"),
    items: sanitized,
    shareText,
  };
}
