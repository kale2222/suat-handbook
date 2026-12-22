import fs from "node:fs";
import path from "node:path";

const SITE_URL = "https://suat-handbook.netlify.app";
const DOCS_DIR = path.resolve("docs");
const BRIEFINGS_DIR = path.resolve("briefings");
const OUTPUT_PATH = path.resolve("static", "llms.txt");
const FULL_OUTPUT_PATH = path.resolve("static", "llms-full.txt");

function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) {
    return { data: {}, body: raw };
  }
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
    if (key) data[key] = value;
  }
  return { data, body: raw.slice(match[0].length) };
}

function extractTitle(frontmatter, body, fallbackName) {
  if (frontmatter.title) return frontmatter.title;
  const h1 = body.match(/^#\s+(.+)$/m);
  if (h1) return h1[1].trim();
  return fallbackName;
}

function extractSummary(frontmatter, body) {
  if (frontmatter.description) return frontmatter.description;
  const lines = body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line &&
        !line.startsWith("#") &&
        !line.startsWith(":::") &&
        !line.startsWith(">") &&
        !line.startsWith("<") &&
        !line.startsWith("!") &&
        !line.startsWith("|") &&
        !line.startsWith("---")
    );
  const first = lines[0] || "";
  const cleaned = first
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
  return cleaned.length > 90 ? `${cleaned.slice(0, 90)}...` : cleaned;
}

function cleanMarkdownForLlm(body) {
  return body
    .replace(/<!--\s*truncate\s*-->/g, "")
    .replace(/^import\s+.*$/gm, "")
    .replace(/<\/?(?:div|span)[^>]*>/g, "")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, alt) => (alt ? `[图片: ${alt}]` : ""))
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function readCategoryMeta(dirPath, dirName) {
  const metaPath = path.join(dirPath, "_category_.json");
  if (!fs.existsSync(metaPath)) {
    return { label: dirName, position: 999 };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    return {
      label: parsed.label || dirName,
      position: typeof parsed.position === "number" ? parsed.position : 999,
    };
  } catch {
    return { label: dirName, position: 999 };
  }
}

function buildDocUrl(categoryDir, fileName) {
  const baseName = fileName.replace(/\.(md|mdx)$/, "");
  const route =
    baseName === "index"
      ? `/docs/${categoryDir}/`
      : `/docs/${categoryDir}/${baseName}`;
  return `${SITE_URL}${encodeURI(route)}`;
}

function readRecentBriefings(limit = 10) {
  if (!fs.existsSync(BRIEFINGS_DIR)) return [];
  return fs
    .readdirSync(BRIEFINGS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(md|mdx)$/.test(entry.name))
    .map((entry) => {
      const filePath = path.join(BRIEFINGS_DIR, entry.name);
      const raw = fs.readFileSync(filePath, "utf8");
      const { data, body } = parseFrontmatter(raw);
      const baseName = entry.name.replace(/\.(md|mdx)$/, "");
      const slug = data.slug || baseName;
      const dateStr = (data.date || baseName).slice(0, 10);
      const title = extractTitle(data, body, baseName);
      const summary = extractSummary(data, body);
      return {
        dateStr,
        title,
        summary,
        url: `${SITE_URL}${encodeURI(`/briefing/${slug}`)}`,
      };
    })
    .sort((a, b) => b.dateStr.localeCompare(a.dateStr))
    .slice(0, limit);
}

function generateLlmsFiles() {
  const categoryDirs = fs
    .readdirSync(DOCS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const fullPath = path.join(DOCS_DIR, entry.name);
      const meta = readCategoryMeta(fullPath, entry.name);
      return { name: entry.name, fullPath, ...meta };
    })
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, "zh-Hans"));

  const indexSections = [];
  const fullSections = [];

  for (const category of categoryDirs) {
    const files = fs
      .readdirSync(category.fullPath, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.(md|mdx)$/.test(entry.name))
      .map((entry) => {
        const filePath = path.join(category.fullPath, entry.name);
        const raw = fs.readFileSync(filePath, "utf8");
        const { data, body } = parseFrontmatter(raw);
        if (data.noindex === "true") return null;

        const baseName = entry.name.replace(/\.(md|mdx)$/, "");
        const title = extractTitle(data, body, baseName);
        const summary = extractSummary(data, body);
        const position = data.sidebar_position ? Number(data.sidebar_position) : 999;
        return {
          isIndex: baseName === "index",
          position,
          title,
          summary,
          body: cleanMarkdownForLlm(body),
          url: buildDocUrl(category.name, entry.name),
        };
      })
      .filter(Boolean)
      .sort((a, b) => {
        if (a.isIndex !== b.isIndex) return a.isIndex ? -1 : 1;
        if (a.position !== b.position) return a.position - b.position;
        return a.title.localeCompare(b.title, "zh-Hans");
      });

    if (files.length === 0) continue;

    const indexLines = [`## ${category.label}`, ""];
    for (const file of files) {
      const desc = file.summary ? `: ${file.summary}` : "";
      indexLines.push(`- [${file.title}](${file.url})${desc}`);

      if (file.body) {
        fullSections.push(
          [
            `## ${category.label} / ${file.title}`,
            "",
            `Source: ${file.url}`,
            "",
            file.body,
          ].join("\n")
        );
      }
    }
    indexSections.push(indexLines.join("\n"));
  }

  const recentBriefings = readRecentBriefings(10);
  if (recentBriefings.length > 0) {
    const briefingLines = ["## 📰 最新深理工简报（日报 · 周报）", ""];
    for (const item of recentBriefings) {
      const desc = item.summary ? `: ${item.summary}` : "";
      briefingLines.push(`- [${item.title}](${item.url}) (${item.dateStr})${desc}`);
    }
    indexSections.unshift(briefingLines.join("\n"));
  }

  const headerLines = [
    "# SUAT 手册（深圳理工大学学生百科与校园简报）",
    "",
    "> 由深圳理工大学（深理工，SUAT）在校学生开源共建的非官方校园百科与信息聚合站，与学校官网（suat-sz.edu.cn）互补：汇总高频办事指引、书院宿舍、食堂交通、学业科研经验，以及每日/每周深理工校园简报。内容明确区分官方规则与在校生实测经验，持续更新。",
    "",
    `- 网站首页: ${SITE_URL}/`,
    `- 深理工简报: ${SITE_URL}/briefing`,
    `- 完整纯文本知识库: ${SITE_URL}/llms-full.txt`,
    `- 站点地图: ${SITE_URL}/sitemap.xml`,
    `- 开源仓库: https://github.com/kale2222/suat-handbook`,
  ];

  const llmsContent = [
    ...headerLines,
    "",
    indexSections.join("\n\n"),
    "",
  ].join("\n");

  const llmsFullContent = [
    "# SUAT 手册（深圳理工大学学生百科）— 完整常青知识库",
    "",
    "> 本文件由构建脚本自动汇总 `SUAT 手册` 全部已发布常青指南正文，供 AI 搜索引擎与 Agent 一次性读取引用。索引目录见 `/llms.txt`，每日校园动态见 `/briefing`。",
    "",
    `- 网站首页: ${SITE_URL}/`,
    `- 索引目录: ${SITE_URL}/llms.txt`,
    `- 站点地图: ${SITE_URL}/sitemap.xml`,
    "",
    fullSections.join("\n\n---\n\n"),
    "",
  ].join("\n");

  fs.writeFileSync(OUTPUT_PATH, llmsContent, "utf8");
  fs.writeFileSync(FULL_OUTPUT_PATH, llmsFullContent, "utf8");
  console.log(
    `[llms.txt] Generated ${OUTPUT_PATH} (${indexSections.length} sections) and ${FULL_OUTPUT_PATH} (${fullSections.length} docs)`
  );
}

generateLlmsFiles();
