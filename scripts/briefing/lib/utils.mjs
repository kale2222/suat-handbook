const EMPTY_FIELD_RE =
  /^(原文未注明|未注明|暂无|无|不适用|不详|待定|none|null|n\/a|-)$/i;

export function getBeijingDateString(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function addDays(dateStr, deltaDays) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function buildDateWindow(endDate, lookbackDays = 0) {
  const safeLookback = Math.max(0, Number.parseInt(lookbackDays, 10) || 0);
  const dates = [];
  for (let offset = safeLookback; offset >= 0; offset -= 1) {
    dates.push(addDays(endDate, -offset));
  }
  return dates;
}

export function getIsoWeekLabel(dateStr) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt - yearStart) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export function formatShortRange(startDate, endDate) {
  const [, sm, sd] = String(startDate).split("-");
  const [, em, ed] = String(endDate).split("-");
  return `${sm}.${sd}–${em}.${ed}`;
}

export function decodeEntities(input) {
  if (!input) return "";
  return String(input)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-fA-F]+);/g, (match, hex) => {
      const cp = parseInt(hex, 16);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match;
    })
    .replace(/&#(\d+);/g, (match, dec) => {
      const cp = parseInt(dec, 10);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match;
    })
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

export function htmlToPlainText(html, maxLength = 6000) {
  if (!html) return "";
  const cleaned = decodeEntities(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<img[^>]*>/gi, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  return cleaned
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, maxLength);
}

export function cleanOptionalField(value) {
  if (value === null || value === undefined) return "";
  const trimmed = String(value).replace(/\r?\n/g, " ").trim();
  if (!trimmed || EMPTY_FIELD_RE.test(trimmed)) return "";
  return trimmed;
}

export function normalizeDateOrNull(value) {
  const cleaned = cleanOptionalField(value);
  if (!cleaned) return null;
  const match = cleaned.match(/^(\d{4}-\d{2}-\d{2})/);
  if (!match) return null;
  const candidate = match[1];
  const [y, m, d] = candidate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() + 1 !== m ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return candidate;
}

export function escapeYamlString(str) {
  return String(str ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, " ")
    .trim();
}

export function escapeHtmlAttr(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Escapes bare MDX-sensitive characters (`&`, `<`, `>`, `{`, `}`) so untrusted
 * WeChat article titles/snippets never trigger JSX tag or expression syntax
 * errors during Docusaurus MDX compilation.
 */
export function escapeMdxText(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\{/g, "&#123;")
    .replace(/\}/g, "&#125;");
}

export function extractJsonObject(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) {
    throw new Error("LLM response did not contain valid JSON.");
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      return JSON.parse(fenced[1].trim());
    }
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error("LLM response did not contain valid JSON.");
  }
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function callChatCompletionsWithRetry({
  apiKey,
  baseUrl,
  model,
  messages,
  temperature = 0.2,
  timeoutMs = 120000,
  maxAttempts = 3,
}) {
  const endpoint = `${baseUrl.replace(/\/+$/, "")}/chat/completions`;
  let host = endpoint;
  try {
    host = new URL(endpoint).host;
  } catch {
    // keep raw endpoint label
  }

  let useJsonMode = true;
  let disableThinking =
    /bigmodel\.cn/i.test(host) || /^glm-4\.[5-9]/i.test(String(model || ""));
  let lastError;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const started = Date.now();
    console.log(
      `[info] [LLM] POST ${host} model=${model} jsonMode=${useJsonMode} thinking=${disableThinking ? "disabled" : "default"} (attempt ${attempt}/${maxAttempts})...`
    );

    const payload = {
      model,
      temperature,
      messages,
      ...(useJsonMode ? { response_format: { type: "json_object" } } : {}),
      ...(disableThinking ? { thinking: { type: "disabled" } } : {}),
    };

    try {
      const res = await fetchWithTimeout(
        endpoint,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify(payload),
        },
        timeoutMs
      );

      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        if (res.status === 400 && disableThinking && /thinking/i.test(errBody)) {
          console.warn("[warn] [LLM] Provider rejected thinking=disabled; retrying without it.");
          disableThinking = false;
          continue;
        }
        if (res.status === 400 && useJsonMode && /response_format|json_object/i.test(errBody)) {
          console.warn("[warn] [LLM] Provider rejected response_format=json_object; retrying without it.");
          useJsonMode = false;
          continue;
        }
        const retryable = [408, 429, 500, 502, 503, 504].includes(res.status);
        lastError = new Error(`LLM API HTTP ${res.status}: ${errBody.slice(0, 400)}`);
        if (retryable && attempt < maxAttempts) {
          const waitMs = 3000 * attempt;
          console.warn(`[warn] [LLM] HTTP ${res.status}, retrying in ${waitMs / 1000}s...`);
          await sleep(waitMs);
          continue;
        }
        throw lastError;
      }

      const data = await res.json();
      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error("LLM returned empty content.");
      }

      const elapsedSec = ((Date.now() - started) / 1000).toFixed(1);
      console.log(`[info] [LLM] Completed in ${elapsedSec}s.`);
      return extractJsonObject(content);
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        err?.name === "AbortError" ||
        /aborted|timeout|network|fetch failed|ECONNRESET|ETIMEDOUT/i.test(msg);
      if (isTransient && attempt < maxAttempts) {
        const waitMs = 3000 * attempt;
        console.warn(`[warn] [LLM] Attempt ${attempt} failed (${msg}); retrying in ${waitMs / 1000}s...`);
        await sleep(waitMs);
        continue;
      }
      throw err;
    }
  }

  throw lastError || new Error("LLM call failed after retries.");
}

export function shortenSourceName(name) {
  return String(name || "").replace(/^深圳理工大学(?!$)/, "");
}
