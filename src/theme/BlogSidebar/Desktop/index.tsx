import React, { memo, type ReactNode } from "react";
import clsx from "clsx";
import Link from "@docusaurus/Link";
import { useLocation } from "@docusaurus/router";
import { translate } from "@docusaurus/Translate";
import {
  useVisibleBlogSidebarItems,
  BlogSidebarItemList,
} from "@docusaurus/plugin-content-blog/client";
import type { Props } from "@theme/BlogSidebar/Desktop";

function isWeeklySidebarItem(item: { permalink: string; title: string }): boolean {
  return /-w\d+\/?$/i.test(item.permalink) || item.title.includes("周报");
}

function BlogSidebarDesktop({ sidebar }: Props): ReactNode {
  const items = useVisibleBlogSidebarItems(sidebar.items);
  const { pathname } = useLocation();
  const normalizedPath = pathname.replace(/\/+$/, "");

  const weeklyItems = items.filter(isWeeklySidebarItem);
  const dailyItems = items.filter((item) => !isWeeklySidebarItem(item));

  const isAllActive = normalizedPath === "/briefing";
  const isDailyActive = normalizedPath === "/briefing/tags/daily";
  const isWeeklyActive = normalizedPath === "/briefing/tags/weekly";

  return (
    <aside className="col col--3">
      <nav
        className="briefing-sidebar thin-scrollbar"
        aria-label={translate({
          id: "theme.blog.sidebar.navAriaLabel",
          message: "Blog recent posts navigation",
          description: "The ARIA label for recent posts in the blog sidebar",
        })}
      >
        <div className="briefing-sidebar-title">{sidebar.title}</div>

        <div className="briefing-sidebar-filters" role="group" aria-label="简报类型筛选">
          <Link
            to="/briefing"
            className={clsx(
              "briefing-filter-pill",
              isAllActive && "briefing-filter-pill--active"
            )}
          >
            全部
          </Link>
          <Link
            to="/briefing/tags/daily"
            className={clsx(
              "briefing-filter-pill",
              isDailyActive && "briefing-filter-pill--active-daily"
            )}
          >
            日报
          </Link>
          <Link
            to="/briefing/tags/weekly"
            className={clsx(
              "briefing-filter-pill",
              isWeeklyActive && "briefing-filter-pill--active-weekly"
            )}
          >
            周报
          </Link>
        </div>

        {weeklyItems.length > 0 && (
          <div className="briefing-sidebar-group">
            <div className="briefing-sidebar-group-heading briefing-sidebar-group-heading--weekly">
              周报
            </div>
            <BlogSidebarItemList
              items={weeklyItems}
              ulClassName="briefing-sidebar-list clean-list"
              liClassName="briefing-sidebar-item"
              linkClassName="briefing-sidebar-link"
              linkActiveClassName="briefing-sidebar-link--active-weekly"
            />
          </div>
        )}

        {dailyItems.length > 0 && (
          <div className="briefing-sidebar-group">
            <div className="briefing-sidebar-group-heading briefing-sidebar-group-heading--daily">
              日报
            </div>
            <BlogSidebarItemList
              items={dailyItems}
              ulClassName="briefing-sidebar-list clean-list"
              liClassName="briefing-sidebar-item"
              linkClassName="briefing-sidebar-link"
              linkActiveClassName="briefing-sidebar-link--active-daily"
            />
          </div>
        )}
      </nav>
    </aside>
  );
}

export default memo(BlogSidebarDesktop);
