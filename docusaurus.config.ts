import { themes as prismThemes } from "prism-react-renderer";
import type { Config } from "@docusaurus/types";
import type * as Preset from "@docusaurus/preset-classic";
import recentBriefingsPlugin from "./src/plugins/recent-briefings";

const config: Config = {
  title: "SUAT 手册",
  tagline:
    "每日汇总深圳理工大学校园动态、活动与讲座简报，并沉淀校内生活、办事与学习常青手册。",
  favicon: "img/logo.png",

  clientModules: ["./src/analytics/client.ts"],

  customFields: {
    analytics: {
      production: process.env.CONTEXT === "production",
      origin: "https://suat-handbook.netlify.app",
      posthogKey: process.env.POSTHOG_PROJECT_KEY || "",
      posthogHost: process.env.POSTHOG_API_HOST || "https://us.i.posthog.com",
    },
  },

  future: {
    v4: false,
  },

  url: "https://suat-handbook.netlify.app/",
  baseUrl: "/",
  trailingSlash: false,

  headTags: [
    {
      tagName: "script",
      attributes: {
        type: "application/ld+json",
      },
      innerHTML: JSON.stringify({
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: "SUAT 手册",
        alternateName: ["深理工手册", "深圳理工大学学生百科", "SUAT Handbook"],
        url: "https://suat-handbook.netlify.app/",
        inLanguage: "zh-Hans",
        description:
          "深圳理工大学（深理工，SUAT）学生共建的每日校园简报与校内生活、办事、学习常青手册。",
      }),
    },
  ],

  organizationName: "kale2222",
  projectName: "suat-handbook",

  onBrokenLinks: "throw",

  i18n: {
    defaultLocale: "zh-Hans",
    locales: ["zh-Hans"],
  },

  plugins: [
    recentBriefingsPlugin,
    [
      "@docusaurus/plugin-ideal-image",
      {
        quality: 80,
        max: 1200,
        min: 600,
        steps: 2,
        disableInDev: false,
      },
    ],
  ],

  themes: [
    [
      "@easyops-cn/docusaurus-search-local",
      {
        hashed: true,
        language: ["en", "zh"],
        indexDocs: true,
        indexBlog: true,
        blogRouteBasePath: "briefing",
        blogDir: "briefings",
        indexPages: false,
        searchResultLimits: 8,
      },
    ],
  ],

  presets: [
    [
      "classic",
      {
        docs: {
          sidebarPath: "./sidebars.ts",
          editUrl: "https://github.com/kale2222/suat-handbook/tree/main/",
          showLastUpdateTime: true,
          showLastUpdateAuthor: false,
        },
        blog: {
          path: "briefings",
          routeBasePath: "briefing",
          blogTitle: "深理工简报",
          blogDescription:
            "每日日报与每周周报：汇总深圳理工大学校园通知、活动预告、讲座资讯与规则变动",
          blogSidebarTitle: "近期简报",
          blogSidebarCount: 15,
          postsPerPage: 10,
          showReadingTime: false,
          tags: "tags.yml",
          onInlineTags: "warn",
          onUntruncatedBlogPosts: "warn",
          feedOptions: {
            type: ["rss", "atom"],
            title: "深理工简报",
            description: "深圳理工大学校园每日简报",
            xslt: true,
          },
        },
        sitemap: {
          lastmod: "date",
          changefreq: "weekly",
          priority: 0.5,
          ignorePatterns: [
            "/search",
            "/search/**",
            "/docs/校园生活/深理工就读体验",
            "/docs/学业指南/深理工本科专业分流指南",
            "/docs/学业指南/深圳理工大学硕博联合培养指南",
          ],
        },
        theme: {
          customCss: "./src/css/custom.css",
        },
      } satisfies Preset.Options,
    ],
  ],

  themeConfig: {
    image: "img/docusaurus-social-card.jpg",
    metadata: [
      {
        property: "og:site_name",
        content: "SUAT 手册",
      },
      {
        name: "google-site-verification",
        content: "nW4VAVi-k2hwQaqZ7X-z6C_anADIgwK_HDugcZf4F9c",
      },
      {
        name: "keywords",
        content:
          "深圳理工大学, 深理工, SUAT, SUAT 手册, 深理工简报, 深理工手册, 校园日报, 校园生活, 办事指南, 学业指南",
      },
    ],
    colorMode: {
      respectPrefersColorScheme: true,
    },
    navbar: {
      title: "SUAT 手册",
      logo: {
        alt: "SUAT 手册",
        src: "img/logo.png",
      },
      items: [
        {
          to: "/briefing",
          label: "深理工简报",
          position: "left",
        },
        {
          type: "docSidebar",
          sidebarId: "tutorialSidebar",
          position: "left",
          label: "常青手册",
        },
        {
          href: "https://github.com/kale2222/suat-handbook",
          label: "GitHub",
          position: "right",
        },
      ],
    },
    footer: {
      style: "light",
      links: [],
      copyright: `开源共建 · ${new Date().getFullYear()}`,
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
