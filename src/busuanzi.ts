// 不蒜子统计（SPA 适配版）
// 每次路由切换重新注入脚本：修复客户端跳转到首页后计数停留 "..."，
// 同时补上 SPA 内部跳转漏计的 PV；加载失败或超时未返回则隐藏统计行。
import { canCollectStatistics } from "./analytics";

const SCRIPT_SRC =
  "https://busuanzi.ibruce.info/busuanzi/2.3/busuanzi.pure.mini.js";
const TIMEOUT_MS = 5000;

let hideTimer: number | undefined;

export function reloadBusuanzi() {
  if (!canCollectStatistics()) return;
  if (hideTimer !== undefined) {
    window.clearTimeout(hideTimer);
    hideTimer = undefined;
  }

  const stats = document.getElementById("site-stats");
  const uv = document.getElementById("busuanzi_value_site_uv");
  if (stats) {
    stats.style.removeProperty("visibility");
  }

  const hideIfUnloaded = () => {
    if (stats && uv && uv.textContent?.trim() === "...") {
      stats.style.visibility = "hidden";
    }
  };

  // 移除旧 script 再注入，busuanzi 脚本每次加载都会重新拉取计数
  document
    .querySelectorAll("script[data-busuanzi]")
    .forEach((el) => el.remove());
  const script = document.createElement("script");
  script.src = SCRIPT_SRC;
  script.async = true;
  // 不蒜子依赖 Referer 请求头识别站点和页面，不能设为 no-referrer
  script.referrerPolicy = "no-referrer-when-downgrade";
  script.dataset.busuanzi = "true";
  script.onerror = () => {
    if (hideTimer !== undefined) {
      window.clearTimeout(hideTimer);
      hideTimer = undefined;
    }
    hideIfUnloaded();
  };
  document.head.appendChild(script);

  if (!stats || !uv) return;
  hideTimer = window.setTimeout(() => {
    hideTimer = undefined;
    hideIfUnloaded();
  }, TIMEOUT_MS);
}
