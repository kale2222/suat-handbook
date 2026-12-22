export const config = {
  schedule: "25 14 * * *",
};

const REPO_OWNER = "kale2222";
const REPO_NAME = "suat-handbook";
const WORKFLOW_FILE = "daily-briefing.yml";
const DISPATCH_URL = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/actions/workflows/${WORKFLOW_FILE}/dispatches`;
const REQUEST_TIMEOUT_MS = 15_000;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export default async function handler(_req?: Request): Promise<Response> {
  const token = process.env.GITHUB_DISPATCH_TOKEN?.trim();
  if (!token) {
    console.log(
      "[trigger-briefing] GITHUB_DISPATCH_TOKEN not set; skipping remote dispatch."
    );
    return jsonResponse({
      ok: true,
      skipped: true,
      reason: "GITHUB_DISPATCH_TOKEN not set",
    });
  }

  try {
    const res = await fetch(DISPATCH_URL, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": "suat-handbook-netlify-scheduler",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({
        ref: "main",
        inputs: {
          lookback_days: "3",
        },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!res.ok) {
      const errText = (await res.text().catch(() => "")).slice(0, 500);
      console.error(
        `[trigger-briefing] GitHub workflow_dispatch failed: HTTP ${res.status} ${errText}`
      );
      return jsonResponse(
        {
          ok: false,
          status: res.status,
          error: "GitHub workflow dispatch failed",
        },
        502
      );
    }

    console.log(
      `[trigger-briefing] Dispatched ${WORKFLOW_FILE} on main (lookback_days=3): HTTP ${res.status}`
    );
    return jsonResponse({
      ok: true,
      dispatched: true,
      workflow: WORKFLOW_FILE,
      ref: "main",
      status: res.status,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[trigger-briefing] Dispatch request error: ${message}`);
    return jsonResponse(
      {
        ok: false,
        error: "Dispatch request error",
      },
      502
    );
  }
}
