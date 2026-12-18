#!/usr/bin/env node
/**
 * 一键扫码获取微信读书 Cookie 并直接写入 GitHub Actions Secret（BRIEFING_WEREAD_COOKIE）
 * 原理：调用微信读书官方 Web 扫码接口（getLoginUid -> 扫码 -> getLoginInfo -> 验证 /api/mp/cover -> gh secret set）
 * 全程不打印 Cookie 明文，无需手动打开浏览器开发者工具。
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const WEREAD_BASE = "https://weread.qq.com";
const TEST_BOOK_ID = "MP_WXS_3889433340"; // 深圳理工大学官微
const BASE_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
  Origin: WEREAD_BASE,
  Referer: `${WEREAD_BASE}/`,
};

class SimpleCookieJar {
  constructor() {
    this.map = new Map();
  }
  ingestResponse(res) {
    const rawList =
      typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : [];
    for (const raw of rawList) {
      const firstPart = raw.split(";")[0]?.trim();
      if (!firstPart) continue;
      const eq = firstPart.indexOf("=");
      if (eq <= 0) continue;
      const name = firstPart.slice(0, eq).trim();
      const val = firstPart.slice(eq + 1).trim();
      if (val) this.map.set(name, val);
    }
  }
  set(name, val) {
    if (name && val) this.map.set(name, String(val));
  }
  toHeader(overrides = {}) {
    const merged = new Map(this.map);
    for (const [k, v] of Object.entries(overrides)) {
      if (v) merged.set(k, String(v));
    }
    return [...merged.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

async function fetchJson(url, jar, options = {}) {
  const cookieHeader = jar.toHeader();
  const headers = {
    ...BASE_HEADERS,
    ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    ...(options.headers || {}),
  };
  const res = await fetch(url, { ...options, headers });
  jar.ingestResponse(res);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json, text };
}

async function verifyCookie(cookieHeader) {
  const res = await fetch(
    `${WEREAD_BASE}/api/mp/cover?bookId=${encodeURIComponent(TEST_BOOK_ID)}`,
    { headers: { ...BASE_HEADERS, Cookie: cookieHeader } }
  );
  if (res.status !== 200) return false;
  const json = await res.json().catch(() => null);
  return Boolean(json && json.reviewId && json.name);
}

async function tryRenewCookie(jar, overrides = {}) {
  const cookieHeader = jar.toHeader(overrides);
  const res = await fetch(`${WEREAD_BASE}/web/login/renewal`, {
    method: "POST",
    headers: {
      ...BASE_HEADERS,
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({ rq: "%2F" }),
  });
  const renewedJar = new SimpleCookieJar();
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) renewedJar.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
  }
  renewedJar.ingestResponse(res);
  return renewedJar.toHeader();
}

function openQrInBrowser(confirmUrl) {
  const htmlPath = path.join(os.tmpdir(), "suat-weread-login.html");
  const escapedUrl = JSON.stringify(confirmUrl);
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>扫码授权微信读书（深理工简报）</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #f6f8fa; color: #24292f; }
  .card { background: #fff; border: 1px solid #d0d7de; border-radius: 12px; padding: 32px 36px; text-align: center; max-width: 400px; box-shadow: 0 4px 16px rgba(0,0,0,0.06); }
  h1 { font-size: 18px; margin: 0 0 8px; color: #7a1c84; }
  p { font-size: 14px; color: #57606a; margin: 0 0 20px; line-height: 1.6; }
  #qrcode { display: inline-flex; align-items: center; justify-content: center; width: 240px; height: 240px; border: 1px solid #d0d7de; border-radius: 8px; padding: 12px; background: #fff; }
  .tip { margin-top: 16px; font-size: 12px; color: #6e7781; }
</style>
<script src="https://cdn.bootcdn.net/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"></script>
<script>
  window.addEventListener("DOMContentLoaded", function () {
    var target = document.getElementById("qrcode");
    if (window.QRCode) {
      new QRCode(target, { text: ${escapedUrl}, width: 220, height: 220, correctLevel: QRCode.CorrectLevel.M });
    } else {
      var s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js";
      s.onload = function () {
        new QRCode(target, { text: ${escapedUrl}, width: 220, height: 220, correctLevel: QRCode.CorrectLevel.M });
      };
      document.head.appendChild(s);
    }
  });
</script>
</head>
<body>
  <div class="card">
    <h1>深理工简报 · 微信读书授权</h1>
    <p>请使用手机微信扫一扫下方二维码并确认登录。<br />扫码成功后 Cookie 将自动写入 GitHub Secrets，无需手动复制。</p>
    <div id="qrcode"></div>
    <div class="tip">本页面仅在本地打开，扫码完成后可直接关闭。</div>
  </div>
</body>
</html>`;
  fs.writeFileSync(htmlPath, html, "utf8");
  if (process.platform === "darwin") {
    spawnSync("open", [htmlPath]);
  }
  return htmlPath;
}

async function main() {
  const jar = new SimpleCookieJar();

  // Warm up session cookies
  await fetchJson(`${WEREAD_BASE}/`, jar);

  const uidResp = await fetchJson(`${WEREAD_BASE}/api/auth/getLoginUid`, jar);
  const uid = uidResp.json?.uid || uidResp.json?.data?.uid;
  if (!uid) {
    throw new Error(`Failed to obtain WeRead login uid (HTTP ${uidResp.status})`);
  }

  const confirmUrl = `${WEREAD_BASE}/web/confirm?uid=${encodeURIComponent(uid)}`;
  const htmlPath = openQrInBrowser(confirmUrl);
  console.log(`[QR_READY] Opened login QR page: ${htmlPath}`);
  console.log("[info] Waiting for WeChat scan (timeout 180s)...");

  const deadline = Date.now() + 180_000;
  let loginData = null;

  while (Date.now() < deadline) {
    const poll = await fetchJson(
      `${WEREAD_BASE}/api/auth/getLoginInfo?uid=${encodeURIComponent(uid)}&otp=`,
      jar
    );
    const data = poll.json || {};
    const inner = data.data || {};
    if (data.succeed || inner.succeed) {
      loginData = { ...inner, ...data };
      break;
    }
    if (data.logicCode === "LOGIN_TIMEOUT" || inner.logicCode === "LOGIN_TIMEOUT") {
      throw new Error("QR code expired before scan.");
    }
    await new Promise((r) => setTimeout(r, 2000));
  }

  try { fs.unlinkSync(htmlPath); } catch {}

  if (!loginData) {
    throw new Error("Timed out waiting for WeRead QR scan.");
  }

  const vid = String(
    loginData.webLoginVid || loginData.vid || loginData.userVid || ""
  ).trim();
  const accessToken = String(
    loginData.accessToken || loginData.access_token || ""
  ).trim();
  const refreshToken = String(
    loginData.refreshToken || loginData.refresh_token || ""
  ).trim();

  if (vid) jar.set("wr_vid", vid);
  if (refreshToken && !jar.map.has("wr_rt")) jar.set("wr_rt", refreshToken);

  const candidates = [
    jar.toHeader(),
    accessToken ? jar.toHeader({ wr_skey: accessToken }) : "",
    refreshToken ? jar.toHeader({ wr_skey: refreshToken }) : "",
  ].filter(Boolean);

  let verifiedCookie = "";
  for (const cand of candidates) {
    if (await verifyCookie(cand)) {
      verifiedCookie = cand;
      break;
    }
    const renewed = await tryRenewCookie(jar, {
      ...(vid ? { wr_vid: vid } : {}),
      ...(refreshToken ? { wr_rt: refreshToken } : {}),
    });
    if (renewed && (await verifyCookie(renewed))) {
      verifiedCookie = renewed;
      break;
    }
  }

  if (!verifiedCookie) {
    throw new Error("Login succeeded, but WeRead cookie verification failed.");
  }

  console.log("[info] WeRead cookie verified live against /api/mp/cover!");

  execFileSync("gh", ["secret", "set", "BRIEFING_WEREAD_COOKIE"], {
    input: verifiedCookie,
    stdio: ["pipe", "inherit", "inherit"],
  });

  console.log("[SUCCESS] BRIEFING_WEREAD_COOKIE saved to GitHub Secrets!");
}

main().catch((err) => {
  console.error("[error]", err.message || err);
  process.exit(1);
});
