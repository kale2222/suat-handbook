import { useEffect, useState, type ReactNode } from "react";
import Link from "@docusaurus/Link";
import { canCollectStatistics } from "../../analytics";

import styles from "./styles.module.css";

type PopularPage = {
  path: string;
  views: number;
};

type PopularApiResponse = {
  pages?: unknown;
};

const POPULAR_ENDPOINT = "/api/views?popular=1&limit=5";
const MAX_POPULAR = 5;

let cachedPages: PopularPage[] | null = null;

function sanitizePopularPages(raw: unknown): PopularPage[] {
  if (!Array.isArray(raw)) return [];
  const result: PopularPage[] = [];
  const seen = new Set<string>();

  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.path !== "string") continue;
    if (
      typeof record.views !== "number" ||
      !Number.isFinite(record.views) ||
      record.views <= 0
    ) {
      continue;
    }

    let decoded = record.path.trim();
    try {
      decoded = decodeURI(decoded);
    } catch {
      // Keep original path if percent-encoding is malformed
    }
    const normalized = decoded.replace(/\/+$/, "");
    if (!normalized.startsWith("/docs/") || seen.has(normalized)) continue;
    seen.add(normalized);

    result.push({
      path: normalized,
      views: Math.floor(record.views),
    });

    if (result.length >= MAX_POPULAR) break;
  }

  return result;
}

function getDocLabel(docPath: string): string {
  const segments = docPath.split("/").filter(Boolean);
  const last = segments[segments.length - 1] ?? docPath;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

export default function PopularDocs(): ReactNode {
  const [pages, setPages] = useState<PopularPage[]>(() => cachedPages ?? []);

  useEffect(() => {
    if (!canCollectStatistics()) return;
    if (cachedPages !== null) {
      setPages(cachedPages);
      return;
    }

    const controller = new AbortController();

    fetch(POPULAR_ENDPOINT, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    })
      .then((res) => (res.ok ? (res.json() as Promise<PopularApiResponse>) : null))
      .then((data) => {
        if (!data || controller.signal.aborted) return;
        const parsed = sanitizePopularPages(data.pages);
        cachedPages = parsed;
        setPages(parsed);
      })
      .catch(() => {
        // Non-fatal: keep homepage unaffected when endpoint is unavailable
      });

    return () => {
      controller.abort();
    };
  }, []);

  if (pages.length === 0) return null;

  return (
    <div className={styles.bar} aria-label="大家最近都在查的热门文档">
      <span className={styles.label}>🔥 大家最近都在查</span>
      <div className={styles.pills}>
        {pages.map((page) => (
          <Link key={page.path} to={page.path} className={styles.pill}>
            <span className={styles.pillTitle}>{getDocLabel(page.path)}</span>
            <span className={styles.pillViews}>
              · {page.views.toLocaleString("zh-CN")}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
