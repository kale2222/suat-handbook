import React, { useEffect, useState, useSyncExternalStore } from "react";
import { articlePath, canCollectStatistics } from "../analytics";
import {
  ensurePageViewLoaded,
  getViewsSnapshot,
  subscribeViews,
} from "../analytics/views";

export default function PageViews({
  path,
  align = "right",
}: {
  path: string;
  align?: "left" | "right";
}) {
  const [enabled, setEnabled] = useState(false);
  const snapshot = useSyncExternalStore(
    subscribeViews,
    getViewsSnapshot,
    getViewsSnapshot
  );

  const normalized = articlePath(path);

  useEffect(() => {
    const active = canCollectStatistics();
    setEnabled(active);
    if (active) {
      void ensurePageViewLoaded(normalized);
    }
  }, [normalized]);

  const count = snapshot.pages[normalized];
  if (!enabled || typeof count !== "number") {
    return null;
  }

  return (
    <div
      className="row"
      style={{ marginTop: "0.35rem" }}
    >
      <div
        className="col"
        style={{
          textAlign: align,
          color: "var(--ifm-color-emphasis-700)",
          fontSize: "0.85rem",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        本文浏览 {count.toLocaleString("zh-CN")} 次
      </div>
    </div>
  );
}
