import type { ReactNode, CSSProperties } from "react";
import clsx from "clsx";
import Link from "@docusaurus/Link";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import { usePluginData } from "@docusaurus/useGlobalData";
import Layout from "@theme/Layout";
import Heading from "@theme/Heading";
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
            to="/docs/深理工手册"
          >
            浏览常青手册 →
          </Link>
          <Link
            className={clsx(
              "button button--outline button--lg",
              styles.heroSecondaryBtn
            )}
            to="/briefing"
          >
            查看深理工简报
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
            📰 深理工简报（每日动态）
          </Heading>
          <p className={styles.sectionSubtitle}>
            提炼校园公众号每日通知、活动预告与截止提醒，30 秒速览重点
          </p>
        </div>
        <Link className={styles.sectionMore} to="/briefing">
          全部日报 →
        </Link>
      </div>
      <div className={styles.briefingList}>
        {items.map((item) => (
          <Link
            key={item.permalink}
            to={item.permalink}
            className={styles.briefingCard}
          >
            <div className={styles.briefingMeta}>
              {item.date && (
                <time className={styles.briefingDate} dateTime={item.date}>
                  {item.date}
                </time>
              )}
              <div className={styles.briefingTags}>
                {item.tags.slice(0, 4).map((tag) => (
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
        ))}
      </div>
    </section>
  );
}

export default function Home(): ReactNode {
  const { siteConfig } = useDocusaurusContext();
  return (
    <Layout title="深圳理工大学学生百科" description={siteConfig.tagline}>
      <HomepageHeader />
      <main>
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
