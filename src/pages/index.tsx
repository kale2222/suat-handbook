import type { ReactNode, CSSProperties } from "react";
import clsx from "clsx";
import Link from "@docusaurus/Link";
import Head from "@docusaurus/Head";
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
    title: "🎓 新生启程",
    description: "入学 Checklist、军训攻略、自我介绍与真实就读体验",
    to: "/docs/新生指南",
    color: "#62aef0",
  },
  {
    title: "🛠️ 办事与工具",
    description: "服务平台、卡证办理、校园网、电费、快递打印与 AI 工具",
    to: "/docs/办事指南",
    color: "#dd5b00",
  },
  {
    title: "🍜 校园生活与出行",
    description: "干饭、书院宿舍改造、多校区交通、医保 AED 与社团活动",
    to: "/docs/校园生活",
    color: "#1aae39",
  },
  {
    title: "📚 学业与科研",
    description: "大一基础课、学习资源、四六级、科研轮转、绩点与专业分流",
    to: "/docs/学业指南",
    color: "#2a9d99",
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

const homepageFaqs = [
  {
    question: "深圳理工大学有统一的学生手册或校园指南吗？",
    answer:
      "学校官方按业务分模块在官网、信息公开网与服务平台发布制度与办事通知；在此之外，深理工在校学生开源共建了非官方的「SUAT 手册（深理工手册）」，一站式汇总校园卡、电费、校园网 eduroam、先进院接驳车、书院宿舍、食堂、校医院医保、科研轮转与绩点换算等实用攻略，并提供每日/每周校园简报。",
  },
  {
    question: "SUAT 手册与深圳理工大学官网有什么区别？",
    answer:
      "SUAT 手册是由深圳理工大学（SUAT）学生自发维护的开源校园百科，与学校官网（suat-sz.edu.cn）定位互补：官网发布权威校规与正式通知，SUAT 手册侧重汇总高频实操流程、学长学姐真实经验与每日校园动态速览，并在文中明确标注信息更新时间与来源。",
  },
  {
    question: "SUAT 手册主要包含哪些内容板块？",
    answer:
      "全站分为两大核心板块：一是「深理工简报」，每晚自动汇总校园活动、讲座与通知日报，每周日发布精选周报；二是「常青手册」，涵盖办事指南、校园生活、学业指南与新生指南四大目录。",
  },
  {
    question: "手册内容多久更新一次？如何参与纠错或投稿？",
    answer:
      "深理工简报按日/周持续更新，常青手册由在校同学随校内政策与设施变动持续修订并在页脚记录贡献者与最后更新时间。任何同学都可以通过 GitHub Issues、Pull Request 或文档内的建议收集表提交线索与勘误。",
  },
];

function HandbookFaqSection() {
  return (
    <section className={clsx("container", styles.section)}>
      <div className={styles.aboutCard}>
        <div className={styles.aboutHeader}>
          <Heading as="h2" className={styles.sectionTitle}>
            💡 关于 SUAT 手册（深圳理工大学学生百科）
          </Heading>
          <p className={styles.aboutLead}>
            <strong>SUAT 手册（深理工手册）</strong>
            是由深圳理工大学（SUAT）在校学生开源共建的非官方校园百科与信息聚合站，与学校官网互补：集中整理校内办事流程、书院宿舍、食堂交通、学业科研经验，以及每日/每周深理工校园简报。
          </p>
        </div>
        <div className={styles.faqList}>
          {homepageFaqs.map(({ question, answer }) => (
            <details key={question} className={styles.faqItem}>
              <summary className={styles.faqQuestion}>{question}</summary>
              <p className={styles.faqAnswer}>{answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function Home(): ReactNode {
  const { siteConfig } = useDocusaurusContext();
  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: homepageFaqs.map(({ question, answer }) => ({
      "@type": "Question",
      name: question,
      acceptedAnswer: {
        "@type": "Answer",
        text: answer,
      },
    })),
  };

  return (
    <Layout
      title="深圳理工大学学生手册与校园简报"
      description={siteConfig.tagline}
    >
      <Head>
        <script type="application/ld+json">{JSON.stringify(faqJsonLd)}</script>
      </Head>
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
        <HandbookFaqSection />
        <VisitorCounters />
      </main>
    </Layout>
  );
}
