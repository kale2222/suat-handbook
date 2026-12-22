import { decodeEntities, fetchWithTimeout, htmlToPlainText } from "./utils.mjs";

const SKIP_IMAGE_URL_RE =
  /(?:qrcode|qr_code|erweima|avatar|headimg|mmhead|favicon|emoji|spacer|divider|mmbiz_svg|\/icon[s_-]|wx_fmt=svg|wx_fmt=gif|\.svg(?:[?#]|$)|\.gif(?:[?#]|$))/i;

const SKIP_IMAGE_ATTR_RE =
  /(?:qrcode|qr[-_]?code|avatar|headimg|emoji|icon|logo|二维码|头像|图标|分割线)/i;

const MIN_POSTER_DIMENSION_PX = 150;
const SHORT_ARTICLE_THRESHOLD = 250;

function extractJsSingleQuoted(html, marker) {
  const start = html.indexOf(marker);
  if (start < 0) return "";
  let i = start + marker.length;
  let out = "";
  while (i < html.length) {
    const ch = html[i];
    if (ch === "\\" && i + 1 < html.length) {
      out += html.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (ch === "'") break;
    out += ch;
    i += 1;
  }
  return out;
}

function unescapeJsString(raw) {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] === "\\" && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === "x" && i + 3 < raw.length) {
        const code = parseInt(raw.slice(i + 2, i + 4), 16);
        if (!Number.isNaN(code)) {
          out += String.fromCharCode(code);
          i += 3;
          continue;
        }
      }
      const map = { n: "\n", t: "\t", r: "\r", "'": "'", '"': '"', "\\": "\\" };
      out += map[next] ?? next;
      i += 1;
    } else {
      out += raw[i];
    }
  }
  return out;
}

export function extractContentNoencode(html) {
  if (!html) return "";
  const raw =
    extractJsSingleQuoted(html, "content_noencode: '") ||
    extractJsSingleQuoted(html, "content_noencode:'");
  if (!raw) return "";
  return unescapeJsString(raw)
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, 6000);
}

export function extractJsContentHtml(html) {
  if (!html) return "";
  const markerMatch = html.match(
    /<div[^>]*id=["']js_content["'][^>]*>([\s\S]*?)<\/div>\s*(?:<script|<div[^>]*id=["']js_tags|<div[^>]*class=["']ct_mpda)/i
  );
  if (markerMatch?.[1]) {
    return markerMatch[1];
  }

  const openMatch = html.match(/<div[^>]*id=["']js_content["'][^>]*>/i);
  if (!openMatch || openMatch.index === undefined) return "";

  const startIdx = openMatch.index + openMatch[0].length;
  const tagRe = /<\/?div\b[^>]*>/gi;
  tagRe.lastIndex = startIdx;
  let depth = 1;
  let match;
  while ((match = tagRe.exec(html)) !== null) {
    if (/^<\/div/i.test(match[0])) {
      depth -= 1;
      if (depth === 0) {
        return html.slice(startIdx, match.index);
      }
    } else if (!/\/>\s*$/.test(match[0])) {
      depth += 1;
    }
  }
  return html.slice(startIdx);
}

export function extractArticleBodyFromHtml(html) {
  if (!html) return "";
  const jsContent = extractJsContentHtml(html);
  if (jsContent) {
    const plain = htmlToPlainText(jsContent);
    if (plain.length >= 40) return plain;
  }
  const noencode = extractContentNoencode(html);
  if (noencode) return noencode;
  return htmlToPlainText(html);
}

function parseAttr(tag, attrName) {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const m = tag.match(re);
  if (!m) return "";
  return decodeEntities(m[1] ?? m[2] ?? m[3] ?? "").trim();
}

function parseNumericPx(value) {
  if (!value) return null;
  const m = String(value).match(/^(\d+(?:\.\d+)?)(?:px)?$/i);
  if (!m) return null;
  const n = Number.parseFloat(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function extractStyleDimension(style, prop) {
  if (!style) return null;
  const re = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*(\\d+(?:\\.\\d+)?)px`, "i");
  const m = style.match(re);
  if (!m) return null;
  const n = Number.parseFloat(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Extracts top content/poster image URLs from `data-src` / `src` inside
 * `#js_content`, filtering out tiny icons, dividers, avatars, and QR codes.
 */
export function extractPosterImageUrls(html, maxImages = 2) {
  if (!html || maxImages <= 0) return [];
  const jsContent = extractJsContentHtml(html);
  if (!jsContent) return [];

  const urls = [];
  const seen = new Set();

  for (const match of jsContent.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    let rawUrl = parseAttr(tag, "data-src") || parseAttr(tag, "src");
    if (!rawUrl || /^data:/i.test(rawUrl)) continue;
    if (rawUrl.startsWith("//")) {
      rawUrl = `https:${rawUrl}`;
    }
    if (!/^https?:\/\//i.test(rawUrl)) continue;

    if (SKIP_IMAGE_URL_RE.test(rawUrl)) continue;

    const alt = parseAttr(tag, "alt");
    const className = parseAttr(tag, "class");
    const dataType = parseAttr(tag, "data-type");
    if (dataType && /^(?:svg|gif)$/i.test(dataType)) continue;
    if (SKIP_IMAGE_ATTR_RE.test(`${alt} ${className}`)) continue;

    const style = parseAttr(tag, "style");
    const width =
      parseNumericPx(parseAttr(tag, "data-w")) ??
      parseNumericPx(parseAttr(tag, "width")) ??
      extractStyleDimension(style, "width");
    const height =
      parseNumericPx(parseAttr(tag, "data-h")) ??
      parseNumericPx(parseAttr(tag, "height")) ??
      extractStyleDimension(style, "height");

    if (
      (width !== null && width < MIN_POSTER_DIMENSION_PX) ||
      (height !== null && height < MIN_POSTER_DIMENSION_PX)
    ) {
      continue;
    }

    if (seen.has(rawUrl)) continue;
    seen.add(rawUrl);
    urls.push(rawUrl);
    if (urls.length >= maxImages) break;
  }

  return urls;
}

/**
 * For poster-heavy short WeChat articles (<250 chars plain text), sends a
 * lightweight OpenAI-compatible multimodal request to extract event details
 * from poster images. Gracefully swallows errors if the model/endpoint does
 * not support vision or fails.
 */
export async function enrichShortArticleWithVision(
  article,
  llmConfig = {},
  fetchFn = fetchWithTimeout
) {
  if (!article) return article;

  const currentContent = String(article.content || "").trim();
  if (currentContent.length >= SHORT_ARTICLE_THRESHOLD) {
    return article;
  }

  const posterUrls = Array.isArray(article.posterImageUrls)
    ? article.posterImageUrls.filter((u) => /^https?:\/\//i.test(String(u))).slice(0, 2)
    : [];
  if (posterUrls.length === 0) {
    return article;
  }

  const apiKey = String(
    llmConfig.apiKey ?? process.env.BRIEFING_LLM_API_KEY ?? ""
  ).trim();
  if (!apiKey) {
    return article;
  }

  const baseUrl = String(
    llmConfig.baseUrl ??
      process.env.BRIEFING_LLM_BASE_URL ??
      "https://api.deepseek.com/v1"
  )
    .trim()
    .replace(/\/+$/, "");
  const model = String(
    llmConfig.visionModel ??
      process.env.BRIEFING_VISION_MODEL ??
      llmConfig.model ??
      process.env.BRIEFING_LLM_MODEL ??
      "deepseek-chat"
  ).trim();
  const timeoutMs = Number(llmConfig.timeoutMs) || 30000;

  try {
    const res = await fetchFn(
      `${baseUrl}/chat/completions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          max_tokens: 400,
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: `这是一篇深圳理工大学微信公众号推文的海报图片（推文标题：${article.title || ""}）。请简洁提取海报上的关键信息：活动/通知主题、具体时间或截止日期、地点或报名方式、面向人群与核心要点。不要编造图片里没有的信息，用简短中文列出；若图片不含有效文字信息，请只回复"无有效文字"。`,
                },
                ...posterUrls.map((url) => ({
                  type: "image_url",
                  image_url: { url },
                })),
              ],
            },
          ],
        }),
      },
      timeoutMs
    );

    if (!res.ok) {
      console.warn(
        `[warn] Vision enrichment skipped for "${article.title || article.url}" (HTTP ${res.status}; model "${model}" may not support vision).`
      );
      return article;
    }

    const data = await res.json();
    const extracted = String(data?.choices?.[0]?.message?.content || "").trim();
    if (!extracted || /^无有效文字[。.]?$/.test(extracted)) {
      return article;
    }

    const merged = [currentContent, `[海报图文提取]\n${extracted}`]
      .filter(Boolean)
      .join("\n\n")
      .slice(0, 6000);

    return {
      ...article,
      content: merged,
      visionEnriched: true,
    };
  } catch (err) {
    console.warn(
      `[warn] Vision enrichment skipped for "${article.title || article.url}": ${err.message}`
    );
    return article;
  }
}
