import type { ReactNode, CSSProperties } from "react";
import clsx from "clsx";
import Link from "@docusaurus/Link";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import { usePluginData } from "@docusaurus/useGlobalData";
import Layout from "@theme/Layout";
import Heading from "@theme/Heading";
import CampusRadar from "../components/CampusRadar";
import PopularDocs from "../components/PopularDocs";
import VisitorCounters from "../components/VisitorCounters";
import type { RecentBriefingsData } from "../plugins/recent-briefings";

import styles from "./index.module.css";

// 分类贴纸色：仅作分类识别（装饰），不承担"可点击"信号（那是品牌紫）。
// 映射依据见 design/DESIGN-decision.md「分类 → 贴纸色映射」。
const categories = [
  {
    title: "🏃 办事指南",
    description: "校园卡、电费、校园网、快递、打印与交通等实用指引",
    to: "/docs/办事指南",
    color: "#dd5b00",
  },
  {
    title: "🍜 校园生活",
    description: "食堂、宿舍、社团、医疗与心理资源，了解真实校园生活",
    to: "/docs/校园生活",
    color: "#1aae39",
  },
  {
    title: "📚 学业指南",
    description: "专业分流、科研轮转、绩点换算与联合培养经验",
    to: "/docs/学业指南",
    color: "#2a9d99",
  },
  {
    title: "🎓 新生指南",
    description: "基础课程、学习资源、军训与新生自我介绍指南",
    to: "/docs/新生指南",
    color: "#62aef0",
  },
];

function HomepageHeader() {
  const { siteConfig } = useDocusaurusContext();
  return (
    <header className={clsx("hero hero--primary", styles.heroBanner)}>
      <div className="container">
        <Heading as="h1" className="hero__title">
          {siteConfig.title}
        </Heading>
        <p className="hero__subtitle">{siteConfig.tagline}</p>
        <div className={styles.buttons}>
          <Link
            className="button button--secondary button--lg"
            to="/briefing"
          >
            查看深理工简报 →
          </Link>
          <Link
            className={clsx(
              "button button--outline button--lg",
              styles.heroSecondaryBtn
            )}
            to="/docs/深理工手册"
          >
            浏览常青手册
          </Link>
        </div>
      </div>
    </header>
  );
}

function RecentBriefingsSection() {
  const pluginData = usePluginData("suat-recent-briefings") as
    | RecentBriefingsData
    | undefined;
  const items = pluginData?.items ?? [];

  if (items.length === 0) return null;

  return (
    <section className={clsx("container", styles.section)}>
      <div className={styles.sectionHeader}>
        <div>
          <Heading as="h2" className={styles.sectionTitle}>
            📰 深理工简报（日报 · 周报）
          </Heading>
          <p className={styles.sectionSubtitle}>
            每晚 22:30 自动汇总校园日报，每周日 21:00 精选去重发布周报
          </p>
        </div>
        <div className={styles.sectionActions}>
          <Link className={styles.sectionQuickLink} to="/briefing/tags/daily">
            日报
          </Link>
          <Link className={styles.sectionQuickLink} to="/briefing/tags/weekly">
            周报
          </Link>
          <a
            className={clsx(
              styles.sectionQuickLink,
              styles.sectionContributeLink
            )}
            href="https://github.com/kale2222/suat-handbook/issues/new?template=briefing-tip.yml"
            target="_blank"
            rel="noopener noreferrer"
          >
            + 投稿线索
          </a>
          <Link className={styles.sectionMore} to="/briefing">
            全部简报 →
          </Link>
        </div>
      </div>
      <div className={styles.briefingList}>
        {items.map((item) => {
          const isWeekly =
            /-w\d+\/?$/i.test(item.permalink) ||
            item.title.includes("周报") ||
            item.tags.includes("周报");
          const secondaryTags = item.tags
            .filter((t) => t !== "周报" && t !== "日报")
            .slice(0, 3);

          return (
            <Link
              key={item.permalink}
              to={item.permalink}
              className={clsx(
                styles.briefingCard,
                isWeekly && styles.briefingCardWeekly
              )}
            >
              <div className={styles.briefingMeta}>
                <span
                  className={clsx(
                    styles.briefingKind,
                    isWeekly
                      ? styles.briefingKindWeekly
                      : styles.briefingKindDaily
                  )}
                >
                  {isWeekly ? "周报" : "日报"}
                </span>
                {item.date && (
                  <time className={styles.briefingDate} dateTime={item.date}>
                    {item.date}
                  </time>
                )}
                <div className={styles.briefingTags}>
                  {secondaryTags.map((tag) => (
                    <span key={tag} className={styles.briefingTag}>
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
              <Heading as="h3" className={styles.briefingTitle}>
                {item.title}
              </Heading>
              {item.description && (
                <p className={styles.briefingDesc}>{item.description}</p>
              )}
            </Link>
          );
        })}
      </div>
    </section>
  );
}

export default function Home(): ReactNode {
  const { siteConfig } = useDocusaurusContext();
  return (
    <Layout title="深理工简报与常青手册" description={siteConfig.tagline}>
      <HomepageHeader />
      <main>
        <CampusRadar />
        <RecentBriefingsSection />
        <section className={clsx("container", styles.section)}>
          <div className={styles.sectionHeader}>
            <div>
              <Heading as="h2" className={styles.sectionTitle}>
                📖 常青手册（固定指引）
              </Heading>
              <p className={styles.sectionSubtitle}>
                长期有效的校园办事流程、生活经验与学业规划指南
              </p>
            </div>
            <Link className={styles.sectionMore} to="/docs/深理工手册">
              手册目录 →
            </Link>
          </div>
          <PopularDocs />
          <div className="row">
            {categories.map(({ title, description, to, color }) => (
              <div key={title} className={clsx("col col--3", styles.cardCol)}>
                <Link
                  to={to}
                  className={styles.categoryCard}
                  style={{ "--cat-color": color } as CSSProperties}
                >
                  <span className={styles.cardAccent} />
                  <Heading as="h3" className={styles.cardTitle}>
                    {title}
                  </Heading>
                  <p className={styles.cardDesc}>{description}</p>
                  <span className={styles.cardCta}>查看 →</span>
                </Link>
              </div>
            ))}
          </div>
        </section>
        <VisitorCounters />
      </main>
    </Layout>
  );
}
