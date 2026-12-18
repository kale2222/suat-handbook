import React, { useEffect, useState, useSyncExternalStore } from "react";
import { isProductionSite, statisticsDisabled } from "../analytics";
import {
  ensurePageViewLoaded,
  getViewsSnapshot,
  subscribeViews,
} from "../analytics/views";

export default function VisitorCounters() {
  const [mounted, setMounted] = useState(false);
  const [message, setMessage] = useState("");
  const views = useSyncExternalStore(
    subscribeViews,
    getViewsSnapshot,
    getViewsSnapshot
  );

  useEffect(() => {
    setMounted(true);
    if (statisticsDisabled()) {
      setMessage("统计已关闭");
    } else if (!isProductionSite()) {
      setMessage("非生产环境不采集访问统计");
    } else {
      void ensurePageViewLoaded("/");
    }
  }, []);

  if (mounted && !message && views.status === "error") {
    return null;
  }

  return (
    <div
      id="site-stats"
      style={{
        textAlign: "center",
        padding: "1rem 0 2rem",
        color: "var(--ifm-color-emphasis-700)",
        fontSize: "0.85rem",
      }}
    >
      {message || (
        <>
          累计访客{" "}
          <span id="site-stats-uv">
            {views.siteUv !== null ? views.siteUv.toLocaleString("zh-CN") : "..."}
          </span>{" "}
          人 &nbsp;·&nbsp; 累计浏览{" "}
          <span id="site-stats-pv">
            {views.sitePv !== null ? views.sitePv.toLocaleString("zh-CN") : "..."}
          </span>{" "}
          次
        </>
      )}
    </div>
  );
}
