import { captureSearch, feedbackAvailable } from "./index";

const DEBOUNCE_MS = 900;
const ENTER_SETTLE_MS = 180;

let initialized = false;
let debounceTimer: ReturnType<typeof setTimeout> | undefined;
let lastRecordedQuery: string | null = null;

function isSearchInput(target: EventTarget | null): target is HTMLInputElement {
  if (!(target instanceof HTMLInputElement)) return false;
  if (target.classList.contains("navbar__search-input")) return true;
  if (target.type === "search") {
    return (
      Boolean(target.closest(".navbar")) ||
      target.name === "q" ||
      window.location.pathname.startsWith("/search")
    );
  }
  return false;
}

function isVisibleElement(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el.hidden) return false;
  const style = window.getComputedStyle(el);
  return style.display !== "none" && style.visibility !== "hidden";
}

function hasSuggestionClass(el: Element): boolean {
  for (const cls of el.classList) {
    if (cls === "aa-suggestion" || /^suggestion(?:_|$)/i.test(cls)) {
      return true;
    }
  }
  return false;
}

function readNavbarDropdownCount(input: HTMLInputElement): number | null {
  const container = input.closest(".navbar__search");
  if (container && Array.from(container.classList).some((c) => /searchIndexLoading/i.test(c))) {
    return null;
  }

  const dropdown =
    container?.querySelector('.aa-dropdown-menu, [class*="dropdownMenu"]') ??
    document.querySelector('.aa-dropdown-menu, [class*="dropdownMenu"]');

  if (!isVisibleElement(dropdown)) {
    return null;
  }

  const noResultsEl = dropdown.querySelector(
    '[class*="noResults"], .aa-empty, [class*="empty"]'
  );
  if (noResultsEl && noResultsEl.textContent?.trim()) {
    return 0;
  }

  const candidates = dropdown.querySelectorAll('.aa-suggestion, [class*="suggestion"]');
  let suggestionCount = 0;
  for (const el of candidates) {
    if (hasSuggestionClass(el)) {
      suggestionCount += 1;
    }
  }

  if (suggestionCount > 0) {
    return suggestionCount;
  }

  // If dropdown is visible with non-empty text but no suggestions matched,
  // avoid false zero while autocomplete is mid-render.
  return dropdown.textContent?.trim() ? 0 : null;
}

function readSearchPageCount(): number | null {
  const loadingRing = document.querySelector('[class*="loadingRing"]');
  if (isVisibleElement(loadingRing)) {
    return null;
  }

  const items = document.querySelectorAll('article[class*="searchResultItem"]');
  if (items.length > 0) {
    return items.length;
  }

  // Only treat as 0 results when the search page main container has rendered status text.
  const statusParagraph = document.querySelector("main .container > p");
  return statusParagraph && statusParagraph.textContent?.trim() ? 0 : null;
}

function readVisibleResultCount(input: HTMLInputElement): number | null {
  try {
    if (
      input.classList.contains("navbar__search-input") ||
      Boolean(input.closest(".navbar"))
    ) {
      return readNavbarDropdownCount(input);
    }
    return readSearchPageCount();
  } catch {
    return null;
  }
}

function recordIfReady(input: HTMLInputElement): void {
  if (!feedbackAvailable()) return;

  const normalized = input.value.trim().replace(/\s+/g, " ");
  if (normalized.length < 2) return;
  if (normalized === lastRecordedQuery) return;

  const count = readVisibleResultCount(input);
  if (count === null) return;

  lastRecordedQuery = normalized;
  void captureSearch(normalized, count);
}

function clearPendingTimer(): void {
  if (debounceTimer !== undefined) {
    clearTimeout(debounceTimer);
    debounceTimer = undefined;
  }
}

export function initSearchTracking(): void {
  if (initialized || typeof window === "undefined" || typeof document === "undefined") {
    return;
  }
  initialized = true;

  document.addEventListener(
    "input",
    (event) => {
      if (!feedbackAvailable()) return;
      if (!isSearchInput(event.target)) return;
      const input = event.target;
      clearPendingTimer();
      debounceTimer = setTimeout(() => {
        debounceTimer = undefined;
        recordIfReady(input);
      }, DEBOUNCE_MS);
    },
    true
  );

  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Enter") return;
      if (!feedbackAvailable()) return;
      if (!isSearchInput(event.target)) return;
      const input = event.target;
      clearPendingTimer();

      const immediateCount = readVisibleResultCount(input);
      if (immediateCount !== null) {
        const normalized = input.value.trim().replace(/\s+/g, " ");
        if (normalized.length >= 2 && normalized !== lastRecordedQuery) {
          lastRecordedQuery = normalized;
          void captureSearch(normalized, immediateCount);
        }
        return;
      }

      debounceTimer = setTimeout(() => {
        debounceTimer = undefined;
        recordIfReady(input);
      }, ENTER_SETTLE_MS);
    },
    true
  );
}
