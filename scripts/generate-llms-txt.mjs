import fs from "node:fs";
import path from "node:path";

const SITE_URL = "https://suat-handbook.netlify.app";
const DOCS_DIR = path.resolve("docs");
const OUTPUT_PATH = path.resolve("static", "llms.txt");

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

function generateLlmsTxt() {
  const categoryDirs = fs
    .readdirSync(DOCS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const fullPath = path.join(DOCS_DIR, entry.name);
      const meta = readCategoryMeta(fullPath, entry.name);
      return { name: entry.name, fullPath, ...meta };
    })
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, "zh-Hans"));

  const sections = [];

  for (const category of categoryDirs) {
    const files = fs
      .readdirSync(category.fullPath, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.(md|mdx)$/.test(entry.name))
      .map((entry) => {
        const filePath = path.join(category.fullPath, entry.name);
        const raw = fs.readFileSync(filePath, "utf8");
        const { data, body } = parseFrontmatter(raw);
        const baseName = entry.name.replace(/\.(md|mdx)$/, "");
        const title = extractTitle(data, body, baseName);
        const summary = extractSummary(data, body);
        const position = data.sidebar_position ? Number(data.sidebar_position) : 999;
        return {
          isIndex: baseName === "index",
          position,
          title,
          summary,
          url: buildDocUrl(category.name, entry.name),
        };
      })
      .sort((a, b) => {
        if (a.isIndex !== b.isIndex) return a.isIndex ? -1 : 1;
        if (a.position !== b.position) return a.position - b.position;
        return a.title.localeCompare(b.title, "zh-Hans");
      });

    if (files.length === 0) continue;

    const lines = [`## ${category.label}`, ""];
    for (const file of files) {
      const desc = file.summary ? `: ${file.summary}` : "";
      lines.push(`- [${file.title}](${file.url})${desc}`);
    }
    sections.push(lines.join("\n"));
  }

  const content = [
    "# SUAT 手册（深圳理工大学学生百科）",
    "",
    "> 由深圳理工大学（深理工，SUAT）学生开源共建的校园生活、办事指引、学业攻略与新生指南百科全书。内容区分学校官方规定与在校生实测经验，持续更新。",
    "",
    `- 网站首页: ${SITE_URL}/`,
    `- 站点地图: ${SITE_URL}/sitemap.xml`,
    `- 开源仓库: https://github.com/kale2222/suat-handbook`,
    "",
    sections.join("\n\n"),
    "",
  ].join("\n");

  fs.writeFileSync(OUTPUT_PATH, content, "utf8");
  console.log(`[llms.txt] Generated ${OUTPUT_PATH} (${sections.length} sections)`);
}

generateLlmsTxt();
