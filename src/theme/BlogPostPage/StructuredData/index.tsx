import React, { type ReactNode } from "react";
import Head from "@docusaurus/Head";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import {
  useBlogPost,
  useBlogPostStructuredData,
} from "@docusaurus/plugin-content-blog/client";

export default function BlogPostStructuredData(): ReactNode {
  const { siteConfig } = useDocusaurusContext();
  const { metadata } = useBlogPost();
  const baseStructuredData = useBlogPostStructuredData();

  const siteUrl = siteConfig.url.replace(/\/$/, "");
  const tagLabels = metadata.tags.map((tag) => tag.label).filter(Boolean);
  const existingAuthor = baseStructuredData.author;
  const hasAuthor = Array.isArray(existingAuthor)
    ? existingAuthor.length > 0
    : Boolean(existingAuthor);

  const enrichedData: Record<string, unknown> = {
    ...baseStructuredData,
    inLanguage: "zh-Hans",
    dateModified: metadata.date,
    author: hasAuthor
      ? existingAuthor
      : {
          "@type": "Organization",
          name: "SUAT 手册共创团队",
          url: `${siteUrl}/`,
        },
    publisher: {
      "@type": "Organization",
      name: "SUAT 手册",
      url: `${siteUrl}/`,
      logo: {
        "@type": "ImageObject",
        url: `${siteUrl}/img/logo.png`,
      },
    },
  };

  if (tagLabels.length > 0) {
    enrichedData.keywords = tagLabels;
  }

  return (
    <Head>
      <script type="application/ld+json">{JSON.stringify(enrichedData)}</script>
    </Head>
  );
}
