import fs from "node:fs";
import path from "node:path";
import type { LoadContext, Plugin } from "@docusaurus/types";

export type RecentBriefing = {
  slug: string;
  permalink: string;
  title: string;
  date: string;
  description: string;
  tags: string[];
};

export type RecentBriefingsData = {
  items: RecentBriefing[];
};

const BRIEFINGS_DIR = "briefings";
const ROUTE_BASE_PATH = "/briefing";
const MAX_ITEMS = 3;

function stripQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function parseFrontMatter(raw: string): Record<string, string | string[]> {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};

  const result: Record<string, string | string[]> = {};
  const lines = match[1].split(/\r?\n/);
  let currentListKey: string | null = null;

  for (const line of lines) {
    const listItemMatch = line.match(/^\s*-\s+(.+)$/);
    if (listItemMatch && currentListKey) {
      const existing = result[currentListKey];
      const item = stripQuotes(listItemMatch[1]);
      if (Array.isArray(existing)) {
        existing.push(item);
      } else {
        result[currentListKey] = [item];
      }
      continue;
    }

    const kvMatch = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kvMatch) {
      currentListKey = null;
      continue;
    }

    const key = kvMatch[1];
    const value = kvMatch[2].trim();

    if (value === "") {
      currentListKey = key;
      result[key] = [];
    } else if (value.startsWith("[") && value.endsWith("]")) {
      currentListKey = null;
      const inner = value.slice(1, -1).trim();
      result[key] = inner
        ? inner.split(",").map((part) => stripQuotes(part)).filter(Boolean)
        : [];
    } else {
      currentListKey = null;
      result[key] = stripQuotes(value);
    }
  }

  return result;
}

function normalizeDate(rawDate: string | undefined, filename: string): string {
  if (rawDate) {
    const isoDate = rawDate.match(/^(\d{4}-\d{2}-\d{2})/);
    if (isoDate) return isoDate[1];
  }
  const fromName = filename.match(/^(\d{4}-\d{2}-\d{2})/);
  return fromName ? fromName[1] : "";
}

function readRecentBriefings(siteDir: string): RecentBriefing[] {
  const dir = path.join(siteDir, BRIEFINGS_DIR);
  if (!fs.existsSync(dir)) return [];

  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        /\.(md|mdx)$/i.test(entry.name) &&
        !entry.name.startsWith("_") &&
        entry.name.toLowerCase() !== "readme.md"
    );

  const items: RecentBriefing[] = [];

  for (const entry of entries) {
    const raw = fs.readFileSync(path.join(dir, entry.name), "utf8");
    const fm = parseFrontMatter(raw);

    if (fm.draft === "true") continue;

    const basename = entry.name.replace(/\.(md|mdx)$/i, "");
    const rawSlug = typeof fm.slug === "string" ? fm.slug : basename;
    const cleanSlug = rawSlug.replace(/^\/+/, "");
    const title = typeof fm.title === "string" && fm.title ? fm.title : basename;
    const date = normalizeDate(
      typeof fm.date === "string" ? fm.date : undefined,
      entry.name
    );
    const description =
      typeof fm.description === "string" ? fm.description : "";
    const tags = Array.isArray(fm.tags)
      ? fm.tags
      : typeof fm.tags === "string" && fm.tags
      ? [fm.tags]
      : [];

    items.push({
      slug: cleanSlug,
      permalink: `${ROUTE_BASE_PATH}/${cleanSlug}`,
      title,
      date,
      description,
      tags,
    });
  }

  return items
    .sort((a, b) => {
      const byDate = b.date.localeCompare(a.date);
      return byDate !== 0 ? byDate : b.slug.localeCompare(a.slug);
    })
    .slice(0, MAX_ITEMS);
}

export default function recentBriefingsPlugin(
  context: LoadContext
): Plugin<unknown> {
  return {
    name: "suat-recent-briefings",
    getPathsToWatch() {
      return [path.join(context.siteDir, BRIEFINGS_DIR, "*.{md,mdx}")];
    },
    async loadContent() {
      return readRecentBriefings(context.siteDir);
    },
    async contentLoaded({ content, actions }) {
      actions.setGlobalData({
        items: content as RecentBriefing[],
      } satisfies RecentBriefingsData);
    },
  };
}
