import React, { type ReactNode } from "react";
import Head from "@docusaurus/Head";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import { useDoc } from "@docusaurus/plugin-content-docs/client";
import DocItemMetadata from "@theme-original/DocItem/Metadata";
import type DocItemMetadataType from "@theme/DocItem/Metadata";
import type { WrapperProps } from "@docusaurus/types";

type Props = WrapperProps<typeof DocItemMetadataType>;

function toIsoDate(timestamp?: number | null): string | undefined {
  if (!timestamp) return undefined;
  const ms = timestamp > 1e12 ? timestamp : timestamp * 1000;
  return new Date(ms).toISOString();
}

export default function DocItemMetadataWrapper(props: Props): ReactNode {
  const { siteConfig } = useDocusaurusContext();
  const { metadata, frontMatter } = useDoc();

  const siteUrl = siteConfig.url.replace(/\/$/, "");
  const canonicalUrl = `${siteUrl}${metadata.permalink}`;
  const dateModified = toIsoDate(metadata.lastUpdatedAt);

  const rawNoindex = (frontMatter as { noindex?: unknown }).noindex;
  const isNoindex = rawNoindex === true;

  if (isNoindex) {
    return (
      <>
        <DocItemMetadata {...props} />
        <Head>
          <meta name="robots" content="noindex, follow" />
        </Head>
      </>
    );
  }

  const rawContributors = (frontMatter as { contributors?: unknown }).contributors;
  const contributors = Array.isArray(rawContributors)
    ? rawContributors.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];

  const articleLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: metadata.title,
    description: metadata.description,
    url: canonicalUrl,
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": canonicalUrl,
    },
    inLanguage: "zh-Hans",
    author:
      contributors.length > 0
        ? contributors.map((name) => ({ "@type": "Person", name }))
        : { "@type": "Organization", name: "SUAT 手册共创团队" },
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

  if (dateModified) {
    articleLd.dateModified = dateModified;
  }

  return (
    <>
      <DocItemMetadata {...props} />
      <Head>
        <script type="application/ld+json">{JSON.stringify(articleLd)}</script>
      </Head>
    </>
  );
}
