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

export type RadarSection = "notice" | "activity" | "deadline";

export type RadarItem = {
  title: string;
  quickLabel: string;
  section: RadarSection;
  timeOrDeadline: string;
  expiresAt: string | null;
  locationOrMethod: string;
  sourceName: string;
  publishedDate: string;
  briefingPermalink: string;
  sourceUrl: string;
};

export type RecentBriefingsData = {
  items: RecentBriefing[];
  radarItems: RadarItem[];
};

const BRIEFINGS_DIR = "briefings";
const DATA_BRIEFINGS_DIR = path.join("data", "briefings");
const ROUTE_BASE_PATH = "/briefing";
const MAX_ITEMS = 3;
const MAX_RADAR_ITEMS = 5;
const RADAR_RECENT_DAYS = 5;
const VALID_RADAR_SECTIONS = new Set<string>(["notice", "activity", "deadline"]);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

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

function getBeijingDate(date = new Date()): string {
  return new Date(date.getTime() + 8 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE_RE.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed)) return false;
  return new Date(parsed).toISOString().slice(0, 10) === value;
}

function subtractDays(isoDate: string, days: number): string {
  const ms = Date.parse(`${isoDate}T00:00:00Z`) - days * DAY_MS;
  return new Date(ms).toISOString().slice(0, 10);
}

function asTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

type RawBriefingJson = {
  date?: unknown;
  publishedDaily?: unknown;
  items?: unknown;
};

function readBriefings(siteDir: string): {
  items: RecentBriefing[];
  existingSlugs: Set<string>;
} {
  const dir = path.join(siteDir, BRIEFINGS_DIR);
  if (!fs.existsSync(dir)) {
    return { items: [], existingSlugs: new Set() };
  }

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
  const existingSlugs = new Set<string>();

  for (const entry of entries) {
    const raw = fs.readFileSync(path.join(dir, entry.name), "utf8");
    const fm = parseFrontMatter(raw);

    if (fm.draft === "true") continue;

    const basename = entry.name.replace(/\.(md|mdx)$/i, "");
    const rawSlug = typeof fm.slug === "string" ? fm.slug : basename;
    const cleanSlug = rawSlug.replace(/^\/+/, "");
    existingSlugs.add(cleanSlug);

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

  const recent = items
    .sort((a, b) => {
      const byDate = b.date.localeCompare(a.date);
      return byDate !== 0 ? byDate : b.slug.localeCompare(a.slug);
    })
    .slice(0, MAX_ITEMS);

  return { items: recent, existingSlugs };
}

function readRadarItems(
  siteDir: string,
  existingSlugs: Set<string>
): RadarItem[] {
  const dir = path.join(siteDir, DATA_BRIEFINGS_DIR);
  if (!fs.existsSync(dir)) return [];

  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.json$/i.test(entry.name))
    .sort((a, b) => b.name.localeCompare(a.name));

  const todayBeijing = getBeijingDate();
  const recentCutoff = subtractDays(todayBeijing, RADAR_RECENT_DAYS);
  const candidates: RadarItem[] = [];

  for (const entry of entries) {
    let parsed: RawBriefingJson;
    try {
      const raw = fs.readFileSync(path.join(dir, entry.name), "utf8");
      parsed = JSON.parse(raw) as RawBriefingJson;
    } catch {
      continue;
    }

    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.items)) {
      continue;
    }

    const fileDate = normalizeDate(
      typeof parsed.date === "string" ? parsed.date : undefined,
      entry.name
    );
    const briefingPermalink =
      parsed.publishedDaily !== false &&
      fileDate &&
      existingSlugs.has(fileDate)
        ? `${ROUTE_BASE_PATH}/${fileDate}`
        : ROUTE_BASE_PATH;

    for (const rawItem of parsed.items) {
      if (!rawItem || typeof rawItem !== "object") continue;
      const item = rawItem as Record<string, unknown>;

      const rawSection = asTrimmedString(item.section);
      if (!VALID_RADAR_SECTIONS.has(rawSection)) continue;
      const section = rawSection as RadarSection;

      const title = asTrimmedString(item.title);
      if (!title) continue;

      const rawExpiresAt = asTrimmedString(item.expiresAt);
      const expiresAt = isValidIsoDate(rawExpiresAt) ? rawExpiresAt : null;

      const rawPublishedDate = asTrimmedString(item.publishedDate);
      const publishedDate = isValidIsoDate(rawPublishedDate)
        ? rawPublishedDate
        : isValidIsoDate(fileDate)
        ? fileDate
        : "";

      const isActive = expiresAt
        ? expiresAt >= todayBeijing
        : Boolean(publishedDate && publishedDate >= recentCutoff);

      if (!isActive) continue;

      candidates.push({
        title,
        quickLabel: asTrimmedString(item.quickLabel),
        section,
        timeOrDeadline: asTrimmedString(item.timeOrDeadline),
        expiresAt,
        locationOrMethod: asTrimmedString(item.locationOrMethod),
        sourceName: asTrimmedString(item.sourceName),
        publishedDate,
        briefingPermalink,
        sourceUrl: asTrimmedString(item.sourceUrl),
      });
    }
  }

  // Sort by urgency: deadline first -> earliest expiresAt -> newest publishedDate
  candidates.sort((a, b) => {
    const aDeadline = a.section === "deadline" ? 0 : 1;
    const bDeadline = b.section === "deadline" ? 0 : 1;
    if (aDeadline !== bDeadline) return aDeadline - bDeadline;

    const aHasExpiry = a.expiresAt !== null ? 0 : 1;
    const bHasExpiry = b.expiresAt !== null ? 0 : 1;
    if (aHasExpiry !== bHasExpiry) return aHasExpiry - bHasExpiry;

    if (a.expiresAt && b.expiresAt && a.expiresAt !== b.expiresAt) {
      return a.expiresAt.localeCompare(b.expiresAt);
    }

    const byPublished = b.publishedDate.localeCompare(a.publishedDate);
    if (byPublished !== 0) return byPublished;

    return a.title.localeCompare(b.title, "zh-Hans");
  });

  const deduped: RadarItem[] = [];
  const seen = new Set<string>();
  for (const item of candidates) {
    const dedupKey = (item.sourceUrl || item.title).trim();
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    deduped.push(item);
    if (deduped.length >= MAX_RADAR_ITEMS) break;
  }

  return deduped;
}

export default function recentBriefingsPlugin(
  context: LoadContext
): Plugin<unknown> {
  return {
    name: "suat-recent-briefings",
    getPathsToWatch() {
      return [
        path.join(context.siteDir, BRIEFINGS_DIR, "*.{md,mdx}"),
        path.join(context.siteDir, DATA_BRIEFINGS_DIR, "*.json"),
      ];
    },
    async loadContent() {
      const { items, existingSlugs } = readBriefings(context.siteDir);
      const radarItems = readRadarItems(context.siteDir, existingSlugs);
      return { items, radarItems } satisfies RecentBriefingsData;
    },
    async contentLoaded({ content, actions }) {
      actions.setGlobalData(content as RecentBriefingsData);
    },
  };
}
