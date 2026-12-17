# 深理工简报全自动上线手册（5 分钟一次性配置）

本文档说明如何把已经写好的自动化流水线（`scripts/briefing/generate-daily-briefing.mjs` + `.github/workflows/daily-briefing.yml`）真正跑起来。

配置完成后，系统会在**每天北京时间 21:30** 自动执行：
`拉取固定公众号当天推文 → AI 过滤水文并提炼日报 → 运行 Docusaurus 构建校验 → 自动提交推送 → Netlify 自动上线`。

---

## 第一步：把固定的几个深理工公众号变成 RSS 订阅源

微信官方没有开放“批量拉取他人公众号文章列表”的 API，因此上游需要一个微信公众号转 RSS 的桥接层。任选下面一种即可：

### 方式 1：免费自建 `wewe-rss`（推荐）
1. 在任意有公网访问能力的机器（云服务器 / Zeabur / Railway）使用仓库自带的 [deploy/wewe-rss/docker-compose.yml](../deploy/wewe-rss/docker-compose.yml) 启动服务（先修改 `AUTH_CODE` 为强密码）。
2. 浏览器打开 `wewe-rss` 后台，用**微信读书扫码**添加一个小号账号。
3. 点击「公众号源 → 添加」，粘贴你想固定追踪的几个深理工公众号的任意一篇推文链接（例如：深圳理工大学、各书院、学生会/总务相关号），系统会自动识别并订阅该公众号。
4. 复制后台的**全部汇总订阅地址**：`https://你的wewe-rss域名/feeds/all.atom`（也可以分别复制单个公众号的 `.atom` 或 `.json` 地址）。

> 提示：`wewe-rss` 的微信读书登录态每隔几周可能过期，过期时打开后台重新扫一次码即可；切勿调高抓频或使用主力微信号。

### 方式 2：直接用第三方公众号 RSS / 数据服务
如果你不想维护扫码续期，也可以把任意第三方公众号 RSS 服务的标准 `.rss` / `.atom` / `.json` 链接直接填入下面第二步，**仓库代码零改动兼容**。

---

## 第二步：在 GitHub 仓库配置 2 个必填 Secret

进入 GitHub 仓库 → **Settings → Secrets and variables → Actions → New repository secret**：

| Secret 名称 | 是否必填 | 说明与示例 |
|---|---|---|
| `BRIEFING_FEED_URLS` | **必填** | 公众号 RSS 地址，多个用换行或逗号分隔；支持 `公众号名称\|https://...` 或直接填 `https://你的域名/feeds/all.atom` |
| `BRIEFING_LLM_API_KEY` | **必填** | OpenAI 兼容接口的 API Key（推荐 DeepSeek / 通义千问 / 硅基流动，每天总结几篇推文成本约 ¥0.01） |
| `BRIEFING_LLM_BASE_URL` | 可选 | 默认 `https://api.deepseek.com/v1`；换通义千问可填 `https://dashscope.aliyuncs.com/compatible-mode/v1` |
| `BRIEFING_LLM_MODEL` | 可选 | 默认 `deepseek-chat`；可按需改为 `qwen-plus`、`gpt-4o-mini` 等 |
| `BRIEFING_FEED_AUTH_HEADER` | 可选 | 如果你的订阅源需要鉴权头，填 `Authorization: Bearer xxx` |

---

## 第三步：合并上线 & 手动试跑一次

1. 删除原型阶段的 2 篇示例日报（`briefings/2026-12-17.md`、`briefings/2026-12-16.md`），将 `feat/daily-briefing` 合并并推送到 `main`（GitHub Actions 定时任务仅在默认分支 `main` 上生效）。
2. 进入 GitHub 仓库 → **Actions → Daily SUAT Briefing → Run workflow**：
   - 先勾选 `dry_run = true` 跑一次，在日志里确认抓到了当天文章、AI 输出格式正常；
   - 再取消勾选 `dry_run` 正式跑一次，检查 `briefings/YYYY-MM-DD.md` 是否自动生成并触发 Netlify 发布。

---

## 本地调试命令速查

```bash
# 1. 不调用大模型、用本地示例 Feed 测试整个解析与渲染链路
npm run briefing:generate -- --date 2026-12-17 --feed-file /tmp/test.atom --no-llm --dry-run

# 2. 用真实 LLM + 指定单篇微信推文链接临时补发某天日报
BRIEFING_LLM_API_KEY=你的key npm run briefing:generate -- --date 2026-12-17 --urls https://mp.weixin.qq.com/s/xxxx
```
