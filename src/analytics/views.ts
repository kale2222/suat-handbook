import { articlePath, canCollectStatistics } from "./index";

const ENDPOINT = "/api/views";
const VISITED_KEY = "suat:visited-v1";

export type ViewsStatus = "idle" | "loading" | "ready" | "error";

export type ViewsState = {
  status: ViewsStatus;
  siteUv: number | null;
  sitePv: number | null;
  pages: Record<string, number>;
};

let state: ViewsState = {
  status: "idle",
  siteUv: null,
  sitePv: null,
  pages: {},
};

const listeners = new Set<() => void>();
let inFlightPath: string | null = null;

function emit(): void {
  listeners.forEach((listener) => listener());
}

export function getViewsSnapshot(): ViewsState {
  return state;
}

export function subscribeViews(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function consumeNewVisitorFlag(): boolean {
  try {
    if (window.localStorage.getItem(VISITED_KEY) === "1") {
      return false;
    }
    window.localStorage.setItem(VISITED_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

type ApiViewsResponse = {
  siteUv?: unknown;
  sitePv?: unknown;
  pagePv?: unknown;
  path?: unknown;
};

function applyResponse(data: ApiViewsResponse, fallbackPath: string): boolean {
  if (
    typeof data.siteUv !== "number" ||
    typeof data.sitePv !== "number" ||
    !Number.isFinite(data.siteUv) ||
    !Number.isFinite(data.sitePv)
  ) {
    return false;
  }

  const normalized =
    typeof data.path === "string" && data.path
      ? articlePath(data.path)
      : fallbackPath;

  const nextPages = { ...state.pages };
  if (typeof data.pagePv === "number" && Number.isFinite(data.pagePv)) {
    nextPages[normalized] = data.pagePv;
  }

  state = {
    status: "ready",
    siteUv: data.siteUv,
    sitePv: data.sitePv,
    pages: nextPages,
  };
  emit();
  return true;
}

export async function recordPageView(rawPath: string): Promise<void> {
  if (!canCollectStatistics()) return;

  const path = articlePath(rawPath);
  if (inFlightPath === path) return;
  inFlightPath = path;

  if (state.status === "idle") {
    state = { ...state, status: "loading" };
    emit();
  }

  const newVisitor = consumeNewVisitorFlag();

  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path, newVisitor }),
      cache: "no-store",
      keepalive: true,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as ApiViewsResponse;
    if (!applyResponse(data, path)) {
      throw new Error("Malformed views response");
    }
  } catch {
    if (state.siteUv === null || state.sitePv === null) {
      state = { ...state, status: "error" };
      emit();
    }
  } finally {
    if (inFlightPath === path) {
      inFlightPath = null;
    }
  }
}

export async function ensurePageViewLoaded(rawPath: string): Promise<void> {
  if (!canCollectStatistics()) return;
  const path = articlePath(rawPath);
  if (typeof state.pages[path] === "number" || inFlightPath === path) return;

  try {
    const res = await fetch(`${ENDPOINT}?path=${encodeURIComponent(path)}`, {
      method: "GET",
      cache: "no-store",
    });
    if (!res.ok) return;
    const data = (await res.json()) as ApiViewsResponse;
    applyResponse(data, path);
  } catch {
    // Non-fatal: keep reading experience unaffected
  }
}
