import type { ReactNode } from "react";
import clsx from "clsx";
import Link from "@docusaurus/Link";
import { usePluginData } from "@docusaurus/useGlobalData";
import Heading from "@theme/Heading";
import type {
  RadarItem,
  RadarSection,
  RecentBriefingsData,
} from "../../plugins/recent-briefings";

import styles from "./styles.module.css";

const SECTION_META: Record<
  RadarSection,
  { label: string; badgeClass: string }
> = {
  deadline: { label: "⏰ 截止", badgeClass: styles.badgeDeadline },
  notice: { label: "📢 生效中", badgeClass: styles.badgeNotice },
  activity: { label: "🎯 活动", badgeClass: styles.badgeActivity },
};

export default function CampusRadar(): ReactNode {
  const pluginData = usePluginData("suat-recent-briefings") as
    | RecentBriefingsData
    | undefined;
  const radarItems: RadarItem[] = pluginData?.radarItems ?? [];

  if (radarItems.length === 0) return null;

  return (
    <section
      className={clsx("container", styles.section)}
      aria-label="近期必看：进行中与即将截止"
    >
      <div className={styles.card}>
        <div className={styles.header}>
          <Heading as="h2" className={styles.title}>
            🔥 近期必看 · 进行中 &amp; 即将截止
          </Heading>
          <span className={styles.count}>{radarItems.length} 项动态</span>
        </div>
        <ul className={styles.list}>
          {radarItems.map((item) => {
            const meta = SECTION_META[item.section];
            const displayTitle = item.quickLabel || item.title;
            const timeLabel =
              item.timeOrDeadline ||
              (item.expiresAt ? `至 ${item.expiresAt}` : "");
            const rowKey = `${item.sourceUrl || item.title}-${item.publishedDate}`;

            return (
              <li key={rowKey} className={styles.listItem}>
                <Link to={item.briefingPermalink} className={styles.row}>
                  <span className={clsx(styles.badge, meta.badgeClass)}>
                    {meta.label}
                  </span>
                  <span className={styles.itemTitle} title={item.title}>
                    {displayTitle}
                  </span>
                  <span className={styles.meta}>
                    {timeLabel && (
                      <span
                        className={clsx(
                          styles.time,
                          item.section === "deadline" && styles.timeDeadline
                        )}
                      >
                        {timeLabel}
                      </span>
                    )}
                    {item.sourceName && (
                      <span className={styles.source}>{item.sourceName}</span>
                    )}
                    <span className={styles.arrow} aria-hidden="true">
                      →
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
