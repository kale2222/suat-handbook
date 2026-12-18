# 深理工简报（免费开源方案）运维说明

本分支（`feat/daily-briefing-oss`）采用 **¥0 纯云端架构**：无需付费第三方订阅、无需本地开机运行 Docker、无需自购云服务器。

## 一、架构原理

1. **免费公众号发现（参考 `rachelos/we-mp-rss` 的 `weread_mp` 实现）**：
   - 脚本 `scripts/briefing/generate-daily-briefing.mjs` 通过微信读书 Web 接口 `/api/mp/cover?bookId=MP_WXS_<biz>` 拉取 `scripts/briefing/sources.json` 中固定深理工公众号的最新推文；
   - 将返回的 `reviewId` 中的 `~` 还原为 `_`，拼出真实的 `https://mp.weixin.qq.com/s/<token>` 原文链接；
   - 免费直抓微信公开文章页，提取精确发布日期（`var ct`）与正文（支持 `#js_content` 及 `content_noencode` 兜底）。
2. **大模型总结（支持任意 OpenAI 兼容免费/低价接口）**：
   - 因 GitHub Models 已于 2026-07-30 下线，需在 GitHub Secrets 中配置 `BRIEFING_LLM_API_KEY`（以及可选的 `BRIEFING_LLM_BASE_URL` 和 `BRIEFING_LLM_MODEL`）。
   - 推荐免费选项：智谱 BigModel 免费模型（`BRIEFING_LLM_BASE_URL=https://open.bigmodel.cn/api/paas/v4`，`BRIEFING_LLM_MODEL=glm-4-flash`），或硅基流动 / Google Gemini 免费层 / DeepSeek（默认 `https://api.deepseek.com/v1` + `deepseek-chat`）。
3. **白天分时段增量抓取 + 晚间日报 + 周日晚周报**：
   - `.github/workflows/daily-briefing.yml` 每天北京时间 **11:30 / 15:30 / 19:00** 进行 3 次轻量轮询（`--collect-only`），将新抓到的当日推文增量去重写入 GitHub Actions 缓存池 `.briefing-cache/YYYY-MM-DD.json`（白天不装依赖、不构建、不产生 Git 提交）；
   - 每天北京时间 **22:30** 进行第 4 次抓取并与全天缓存池合并 → 统一 AI 提炼生成当日完整日报 → `npm run build` 校验零断链 → 自动提交并触发 Netlify 上线。
   - `.github/workflows/weekly-briefing.yml` 每周日北京时间 **21:00** 自动读取过去 7 天已生成的日报（不重新抓微信，零额外风险），去重并自动剔除已过期活动，汇总生成带 `周报` 标签的 `briefings/YYYY-MM-DD-weekly.md`（若本周有效条目不足 2 条则自动跳过）。
   - 若任意时段检测到微信读书 Cookie 失效，工作流会自动创建一个 `[简报提醒] 微信读书 Cookie 已失效，需要刷新` 的 GitHub Issue 提醒维护者续期。

## 二、配置或续期微信读书 Cookie（仅需 1 条命令）

在仓库根目录执行：

```bash
node scripts/briefing/sync-weread-cookie.mjs
```

浏览器会自动弹出微信读书授权二维码，手机微信扫一扫确认后，脚本会自动校验接口连通性并将 `BRIEFING_WEREAD_COOKIE` 直接写入 GitHub Secrets，无需手动打开开发者工具复制 Cookie。

> 如需手动配置，也可登录 `https://weread.qq.com/` 后在开发者工具 Network 中复制完整 `Cookie`，填入 GitHub 仓库 **Settings → Secrets and variables → Actions → `BRIEFING_WEREAD_COOKIE`**。

## 三、如何新增固定公众号

任意找该公众号的一篇历史推文链接（含 `__biz=XXXX`），将 `__biz` 做 Base64 解码得到数字 ID，拼接为 `MP_WXS_<数字ID>`，加入 `scripts/briefing/sources.json` 的 `wereadAccounts` 数组即可。

## 四、方案已知限制

- 微信读书 `/api/mp/cover` 每次只返回每个公众号**最新 1 篇**推文（如果某个号同一天分两次群发，当天晚间只会抓到最新那次）。
- 微信读书 Cookie 隔数周可能失效，收到 GitHub Issue 提醒后重新复制一次 `BRIEFING_WEREAD_COOKIE` 即可。
