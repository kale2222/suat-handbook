import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getStore, setEnvironmentContext } from "@netlify/blobs";
import { BlobsServer } from "@netlify/blobs/server";
import handler, {
  BASE_SITE_PV,
  BASE_SITE_UV,
  MAX_TRACKED_PAGES,
  normalizePath,
} from "../../netlify/functions/views.ts";

const PROD_ORIGIN = "https://suat-handbook.netlify.app";
const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function makePostRequest(
  body,
  {
    origin = PROD_ORIGIN,
    referer = null,
    userAgent = BROWSER_UA,
  } = {}
) {
  const headers = {
    "Content-Type": "application/json",
  };
  if (origin !== null) headers["Origin"] = origin;
  if (referer !== null) headers["Referer"] = referer;
  if (userAgent !== null) headers["User-Agent"] = userAgent;

  return new Request(`${PROD_ORIGIN}/api/views`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

function makeGetRequest(query = "") {
  return new Request(`${PROD_ORIGIN}/api/views${query}`, {
    method: "GET",
  });
}

describe("netlify/functions/views.ts", () => {
  let tmpDir;
  let server;
  let store;

  before(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "suat-views-test-"));
    const token = "test-blobs-token";
    server = new BlobsServer({
      directory: tmpDir,
      token,
    });
    const { port } = await server.start();
    const baseUrl = `http://127.0.0.1:${port}`;
    setEnvironmentContext({
      siteID: "test-site-id",
      token,
      edgeURL: baseUrl,
      uncachedEdgeURL: baseUrl,
    });
    store = getStore({ name: "suat-views", consistency: "strong" });
  });

  beforeEach(async () => {
    await store.delete("counters-v1");
  });

  after(async () => {
    if (server) {
      await server.stop();
    }
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("accepts valid same-origin POST and updates counters with Busuanzi baseline", async () => {
    const res1 = await handler(
      makePostRequest({ path: "/docs/办事指南/校园快递指南", newVisitor: true })
    );
    assert.equal(res1.status, 200);
    const data1 = await res1.json();
    assert.equal(data1.siteUv, BASE_SITE_UV + 1);
    assert.equal(data1.sitePv, BASE_SITE_PV + 1);
    assert.equal(data1.pagePv, 1);
    assert.equal(data1.path, "/docs/办事指南/校园快递指南");

    // Localhost dev origin and Referer fallback should also work
    const res2 = await handler(
      makePostRequest(
        { path: "/docs/办事指南/校园快递指南/", newVisitor: false },
        { origin: "http://localhost:3000" }
      )
    );
    assert.equal(res2.status, 200);
    const data2 = await res2.json();
    assert.equal(data2.siteUv, BASE_SITE_UV + 1);
    assert.equal(data2.sitePv, BASE_SITE_PV + 2);
    assert.equal(data2.pagePv, 2);

    const res3 = await handler(
      makePostRequest(
        { path: "/briefing/2026-12-22", newVisitor: false },
        {
          origin: null,
          referer: `${PROD_ORIGIN}/briefing/2026-12-22`,
        }
      )
    );
    assert.equal(res3.status, 200);
    const data3 = await res3.json();
    assert.equal(data3.sitePv, BASE_SITE_PV + 3);
    assert.equal(data3.pagePv, 1);

    // GET ?path=... and GET ?all=1 remain intact
    const getRes = await handler(
      makeGetRequest(`?path=${encodeURIComponent("/docs/办事指南/校园快递指南")}`)
    );
    assert.equal(getRes.status, 200);
    const getData = await getRes.json();
    assert.equal(getData.pagePv, 2);
    assert.equal(getData.siteUv, BASE_SITE_UV + 1);
    assert.equal(getData.sitePv, BASE_SITE_PV + 3);

    const allRes = await handler(makeGetRequest("?all=1"));
    assert.equal(allRes.status, 200);
    const allData = await allRes.json();
    assert.equal(allData.totalTrackedPages, 2);
    assert.equal(allData.pages[0].path, "/docs/办事指南/校园快递指南");
    assert.equal(allData.pages[0].views, 2);
  });

  it("rejects foreign or missing Origin on POST with 403", async () => {
    const cases = [
      { origin: "https://evil.example" },
      { origin: "https://suat-handbook.netlify.app.evil.com" },
      { origin: "http://suat-handbook.netlify.app" },
      { origin: "null" },
      { origin: null, referer: "https://evil.example/page" },
      { origin: null, referer: null },
      // Foreign Origin must be rejected even if Referer looks valid
      { origin: "https://evil.example", referer: `${PROD_ORIGIN}/` },
    ];

    for (const headers of cases) {
      const res = await handler(
        makePostRequest({ path: "/docs/办事指南/校园快递指南", newVisitor: true }, headers)
      );
      assert.equal(res.status, 403);
    }

    const allRes = await handler(makeGetRequest("?all=1"));
    const allData = await allRes.json();
    assert.equal(allData.siteUv, BASE_SITE_UV);
    assert.equal(allData.sitePv, BASE_SITE_PV);
    assert.equal(allData.totalTrackedPages, 0);
  });

  it("rejects non-allowlisted probe paths with 400", async () => {
    const rejectedPaths = [
      "/wp-admin",
      "/wp-login.php",
      "/foo/bar",
      "/docsfoo",
      "/briefings/test",
      "/docs/../wp-admin",
      "/docs/photo.png",
      "/api/views",
      "/.netlify/functions/views",
    ];

    for (const p of rejectedPaths) {
      assert.equal(normalizePath(p), null, `normalizePath(${p}) should be null`);
      const res = await handler(makePostRequest({ path: p, newVisitor: true }));
      assert.equal(res.status, 400, `POST ${p} should return 400`);
    }

    const allRes = await handler(makeGetRequest("?all=1"));
    const allData = await allRes.json();
    assert.equal(allData.totalTrackedPages, 0);
    assert.equal(allData.sitePv, BASE_SITE_PV);
  });

  it("serves GET ?popular=1&limit=5 excluding /docs and /docs/深理工手册, sorted descending", async () => {
    await store.setJSON("counters-v1", {
      siteUv: 50,
      sitePv: 100,
      pages: {
        "/": 40,
        "/docs": 35,
        "/docs/深理工手册": 30,
        "/briefing": 25,
        "/briefing/2026-12-22": 20,
        "/docs/办事指南/校园快递指南": 12,
        "/docs/校园生活/食堂与外卖指南": 19,
        "/docs/学业指南/选课指南": 7,
        "/docs/办事指南/打印指南": 15,
        "/docs/新生指南/入学清单": 4,
        "/docs/校园生活/宿舍生活指南": 9,
      },
      updatedAt: "2026-12-22T05:00:00.000Z",
    });

    const res = await handler(makeGetRequest("?popular=1&limit=5"));
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.updatedAt, "2026-12-22T05:00:00.000Z");
    assert.equal(data.pages.length, 5);
    assert.deepEqual(data.pages, [
      { path: "/docs/校园生活/食堂与外卖指南", views: 19 },
      { path: "/docs/办事指南/打印指南", views: 15 },
      { path: "/docs/办事指南/校园快递指南", views: 12 },
      { path: "/docs/校园生活/宿舍生活指南", views: 9 },
      { path: "/docs/学业指南/选课指南", views: 7 },
    ]);

    const paths = data.pages.map((p) => p.path);
    assert.ok(!paths.includes("/docs"));
    assert.ok(!paths.includes("/docs/深理工手册"));
    assert.ok(!paths.includes("/"));
    assert.ok(!paths.includes("/briefing/2026-12-22"));
    assert.ok(paths.includes("/docs/办事指南/校园快递指南"));

    // Limit cap check (max 20)
    const limit2Res = await handler(makeGetRequest("?popular=1&limit=2"));
    const limit2Data = await limit2Res.json();
    assert.equal(limit2Data.pages.length, 2);
  });

  it("does not increment counters for bot or empty User-Agent requests", async () => {
    const botUAs = [
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 (compatible; Bytespider; spider-feedback@bytedance.com)",
      "",
    ];

    for (const userAgent of botUAs) {
      const res = await handler(
        makePostRequest(
          { path: "/docs/办事指南/校园快递指南", newVisitor: true },
          { userAgent }
        )
      );
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.siteUv, BASE_SITE_UV);
      assert.equal(data.sitePv, BASE_SITE_PV);
      assert.equal(data.pagePv, 0);
    }
  });

  it("caps tracked pages at MAX_TRACKED_PAGES while still incrementing site totals", async () => {
    const pages = {};
    for (let i = 0; i < MAX_TRACKED_PAGES; i += 1) {
      pages[`/docs/page-${i}`] = 1;
    }
    await store.setJSON("counters-v1", {
      siteUv: 10,
      sitePv: 1000,
      pages,
      updatedAt: "2026-12-22T05:00:00.000Z",
    });

    // New key when already at cap: sitePv/siteUv increment, but key is not added
    const newPathRes = await handler(
      makePostRequest({ path: "/docs/办事指南/超出上限的新页面", newVisitor: true })
    );
    assert.equal(newPathRes.status, 200);
    const newPathData = await newPathRes.json();
    assert.equal(newPathData.siteUv, BASE_SITE_UV + 11);
    assert.equal(newPathData.sitePv, BASE_SITE_PV + 1001);
    assert.equal(newPathData.pagePv, 0);

    const afterNew = await (await handler(makeGetRequest("?all=1"))).json();
    assert.equal(afterNew.totalTrackedPages, MAX_TRACKED_PAGES);

    // Existing key still increments normally
    const existingRes = await handler(
      makePostRequest({ path: "/docs/page-0", newVisitor: false })
    );
    const existingData = await existingRes.json();
    assert.equal(existingData.pagePv, 2);
    assert.equal(existingData.sitePv, BASE_SITE_PV + 1002);
  });

  it("escapes HTML special characters in ?all=1&format=html report", async () => {
    await store.setJSON("counters-v1", {
      siteUv: 2,
      sitePv: 5,
      pages: {
        '/docs/测试/<script>alert("xss")</script>&\'quoted\'': 5,
      },
      updatedAt: "2026-12-22T05:00:00.000Z",
    });

    const res = await handler(makeGetRequest("?all=1&format=html"));
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") || "", /text\/html/i);
    const html = await res.text();

    assert.ok(!html.includes("<script>alert("), "raw <script> tag must not appear");
    assert.ok(
      html.includes("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;&amp;&#39;quoted&#39;"),
      "path text must be HTML-escaped"
    );
    assert.ok(html.includes("SUAT 手册 · 全站与文章浏览量"));
  });
});
