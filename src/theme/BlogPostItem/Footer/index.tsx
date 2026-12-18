import React, { type ReactNode } from "react";
import BlogPostItemFooter from "@theme-original/BlogPostItem/Footer";
import type BlogPostItemFooterType from "@theme/BlogPostItem/Footer";
import type { WrapperProps } from "@docusaurus/types";
import { useBlogPost } from "@docusaurus/plugin-content-blog/client";
import PageViews from "../../../components/PageViews";

type Props = WrapperProps<typeof BlogPostItemFooterType>;

export default function BlogPostItemFooterWrapper(props: Props): ReactNode {
  const { metadata, isBlogPostPage } = useBlogPost();
  return (
    <>
      <BlogPostItemFooter {...props} />
      {isBlogPostPage && <PageViews path={metadata.permalink} />}
    </>
  );
}
