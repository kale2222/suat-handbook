# SUAT 手册 SEO & GEO（AI 搜索优化）MVP 实验方案与基线记录

> 目标：以 `https://suat-handbook.netlify.app/` 为真实实验载体，通过可量化的「基线（T0）→ 技术与内容改造 → 复测（T1/T2）」闭环，验证传统 SEO（Google 自然排名、CTR、站点品牌展示）与 GEO/AEO（Google AI 概览、Perplexity、ChatGPT Search、DeepSeek/Kimi 联网引用率）的实际效果。

---

## 1. 实验假设与阶段划分

### 阶段一：技术层 SEO + GEO 基础设施（已完成实施）

1. **站点实体与品牌名修正（解决 Google 显示站点名为 `Netlify` 的问题）**
   - 在 `docusaurus.config.ts` 注入 `WebSite` JSON-LD（`name: "SUAT 手册"`、`alternateName: ["深理工手册", "深圳理工大学学生百科", "SUAT Handbook"]`）与 `og:site_name`。
2. **文档级结构化数据（增强搜索引擎与 AI 抽取准确度）**
   - 通过 `src/theme/DocItem/Metadata/index.tsx` 为全站文档自动注入 `Article` + `BreadcrumbList` JSON-LD（含 `headline`、`description`、`dateModified`、`author`、`publisher`）。
3. **AI 索引友好规范**
   - 在 `static/robots.txt` 显式放行搜索型 AI 爬虫（`OAI-SearchBot`、`ChatGPT-User`、`PerplexityBot`、`Claude-SearchBot`、`Google-Extended`）。
   - 新增 `scripts/generate-llms-txt.mjs` 并在 `npm run build` 前自动生成 `static/llms.txt`，供 AI Agent/搜索引擎一键读取站点结构与页面摘要。
4. **核心页面 TDK 补全**
   - 为 12 篇高搜索意图核心文档补齐 `description` frontmatter（自然包含「深圳理工大学 / 深理工 / SUAT」实体词）。

### 阶段二：内容层 GEO 改造（A/B 对照实验，待开展）

选取 **5 篇实验组文档** 进行 Answer-First 结构化改写（首段 100~150 字直接给可引用结论、问题式 H2/H3 小标题、关键信息表格化、明确时间与官方/学生经验来源），其余文档保持原状作为**对照组**：

- 实验组候选 5 篇：
  1. `docs/校园生活/书院及宿舍生活.md`
  2. `docs/办事指南/先进院接驳车时间表.md`
  3. `docs/办事指南/校园快递指南.md`
  4. `docs/学业指南/绩点换算方式.md`
  5. `docs/学业指南/本科-科研轮转指南.md`

---

## 2. 核心观测指标

| 维度 | 指标 | 数据来源 |
| --- | --- | --- |
| 传统 SEO | Google 已收录页数 / 展示量 / 点击量 / CTR / 平均排名 | Google Search Console |
| 品牌展示 | Google 搜索结果顶部 Site Name 是否由 `Netlify` 更新为 `SUAT 手册` | Google 隐身搜索实测 |
| GEO / AEO | **Google AI 概览（AI Overviews）引用率**（出现 `suat-handbook.netlify.app` 的词数 / 触发 AI 概览总词数） | Google 隐身搜索实测 |
| GEO / AEO | **独立 AI 搜索引用率**（Perplexity / ChatGPT Search / Kimi / DeepSeek 联网） | 手动抽测记录 |

---

## 3. 目标测试词与基线记录表（T0 vs T1）

- **T0 基线记录日期**：`2026-12-18`（技术层 MVP 部署上线前；仅完成 GSC 验证、sitemap 提交与首页 title 更新）
- **T1 复测计划日期**：`2027-01-01`（部署 2 周后）
- **T2 复测计划日期**：`2027-01-15`（完成阶段二 5 篇内容 GEO 改写 2 周后）

### A. 品牌与总览词

| 测试词 | T0 Google 自然排名 | T0 Google AI 概览是否引用 | T0 站点名显示 | T0 独立 AI 搜索引用（Perplexity/GPT/Kimi） | T1 Google 排名 | T1 AI 概览引用 | T1 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 深圳理工大学手册 | 第 2 名 | 否（仅引用官网与大型仪器手册） | Netlify | 待测 | | | |
| SUAT 手册 | 待测 | 待测 | 待测 | 待测 | | | |
| 深理工手册 | 待测 | 待测 | 待测 | 待测 | | | |
| 深圳理工大学新生指南 | 待测 | 待测 | 待测 | 待测 | | | |

### B. 办事长尾词（强实用性、低竞争）

| 测试词 | 对应页面 | T0 Google 自然排名 | T0 AI 概览引用 | T0 独立 AI 搜索引用 | T1 Google 排名 | T1 AI 概览引用 | T1 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 深圳理工大学 先进院接驳车时间表 | 先进院接驳车时间表 | 待测 | 待测 | 待测 | | | |
| 深圳理工大学 校园网 eduroam | 校园网及eduroam连接 | 待测 | 待测 | 待测 | | | |
| 深圳理工大学 快递地址 驿站 | 校园快递指南 | 待测 | 待测 | 待测 | | | |
| 深圳理工大学 宿舍电费怎么交 | 电费缴纳 | 待测 | 待测 | 待测 | | | |
| 深圳理工大学 校园卡补办 | 校园卡补办 | 待测 | 待测 | 待测 | | | |
| 深圳理工大学 体育场馆预约 | 体育场馆预约 | 待测 | 待测 | 待测 | | | |

### C. 校园生活与学业问答词（高 AI 概览触发率）

| 测试词 | 对应页面 | 是否实验组 | T0 Google 自然排名 | T0 AI 概览引用 | T0 独立 AI 搜索引用 | T1 Google 排名 | T1 AI 概览引用 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 深圳理工大学 书院 宿舍怎么样 | 书院及宿舍生活 | 实验组 | 待测 | 待测 | 待测 | | |
| 深圳理工大学 科研轮转是什么 | 本科-科研轮转指南 | 实验组 | 待测 | 待测 | 待测 | | |
| 深圳理工大学 绩点换算 GPA | 绩点换算方式 | 实验组 | 待测 | 待测 | 待测 | | |
| 深圳理工大学 食堂 好吃 推荐 | 深理工干饭指南 | 对照组 | 待测 | 待测 | 待测 | | |
| 深圳理工大学 校医院 大学生医保 | 校医院及医保相关 | 对照组 | 待测 | 待测 | 待测 | | |
| 深圳理工大学 军训攻略 | 军训攻略 | 对照组 | 待测 | 待测 | 待测 | | |
| SUAT 猫猫手册 | SUAT猫猫手册 | 对照组 | 待测 | 待测 | 待测 | | |
| 深圳理工大学 零信任 VPN | 零信任VPN操作指引 | 对照组 | 待测 | 待测 | 待测 | | |

---

## 4. 阶段复盘记录（待 T1/T2 补充）

- **GSC 核心数据对比**（展示量 / 点击量 / CTR / 已收录页数）：待 T1 填写
- **AI 引用率变化**：待 T1 填写
- **实验组 vs 对照组差异分析**：待 T2 填写
- **可沉淀的结论与下一步动作**：（例如是否绑定独立域名以彻底脱离 `netlify.app` 二级域名权重限制）
