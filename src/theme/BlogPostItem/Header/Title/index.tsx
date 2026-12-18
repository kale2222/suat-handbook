import React, { type ReactNode } from "react";
import BlogPostItemHeaderTitle from "@theme-original/BlogPostItem/Header/Title";
import type BlogPostItemHeaderTitleType from "@theme/BlogPostItem/Header/Title";
import type { WrapperProps } from "@docusaurus/types";
import { useBlogPost } from "@docusaurus/plugin-content-blog/client";

type Props = WrapperProps<typeof BlogPostItemHeaderTitleType>;

function isWeeklyPost(permalink: string, title: string, tags: { label: string }[]): boolean {
  return (
    /-w\d+\/?$/i.test(permalink) ||
    title.includes("周报") ||
    tags.some((t) => t.label === "周报")
  );
}

export default function BlogPostItemHeaderTitleWrapper(props: Props): ReactNode {
  const { metadata } = useBlogPost();
  const weekly = isWeeklyPost(metadata.permalink, metadata.title, metadata.tags);

  return (
    <>
      <div className="briefing-eyebrow">
        <span
          className={
            weekly
              ? "briefing-type-badge briefing-type-badge--weekly"
              : "briefing-type-badge briefing-type-badge--daily"
          }
        >
          {weekly ? "周报 · 每周汇总" : "日报 · 每日速览"}
        </span>
      </div>
      <BlogPostItemHeaderTitle {...props} />
    </>
  );
}
