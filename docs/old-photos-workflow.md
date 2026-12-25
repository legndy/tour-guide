# 过往老照片反向整理为 Tour Guide 旅行包工作流

> 本文档面向**新开的干净对话**使用：当你准备在周额度刷新前，把手机或电脑里积攒的旧旅行照片（含部分带 EXIF GPS 的照片、或大量相似照片如埃及神庙壁画）整理成可直接导入 Tour Guide 的旅行档案时，直接让新对话阅读本文档和 [`docs/package-spec.md`](./package-spec.md) 即可立刻开工，无需回溯历史聊天上下文。

---

## 0. 核心原则与隐私红线

1. **三步漏斗极省 Token**：先用本地脚本（0 模型额度）抽时间/GPS 并打编号网格拼图，再把少量拼图交给用户现成的 **Gemini Pro 桌面客户端**（不占 Antigravity 对话额度）视觉选片与认景点，最后由本机脚本自动压缩精选原图并组装成标准 ZIP。
2. **严格隐私隔离**：
   - 用户的私人照片目录、生成的网格拼图中间目录（`_work/`），以及最终打包出来的 `.zip` 旅行档案，**一律放在本公开 Git 仓库外部**（例如 `D:\travel_archive\...` 或桌面独立目录），**严禁放入本仓库并 `git push`**。
   - 最终产物只在用户本地浏览器或手机里手动导入使用（在线入口：`https://legndy.github.io/tour-guide/`）。

---

## 1. 新对话开场一句通（直接复制）

新开一个干净对话后，把下面这段填好路径发给 Agent 即可启动：

```text
请先阅读 docs/old-photos-workflow.md 和 docs/package-spec.md。
我想把这批旧旅行照片整理成可导入 Tour Guide 的标准旅行包（trip-export ZIP）：
- 照片目录：【填写本地照片文件夹路径，例如 D:\Photos\Egypt_2024】
- 目的地/大致年份：【例如：埃及（开罗、卢克索、阿斯旺），大约 2024 年 10 月】
- 输出目录（仓库外）：【例如：D:\Photos\Egypt_2024_export】
请先执行第一步：本地扫描时间与 GPS、粗筛聚类并生成编号网格拼图，给我拼图路径和发给 Gemini 客户端的提示词。
```

---

## 2. 三步漏斗执行 SOP

### 第一步：本地零 Token 预处理（Agent 写/跑本地脚本）

脚本对用户指定的照片目录（只读源目录，不改动原图）执行以下处理，结果写入**仓库外输出目录**的 `_work/` 子目录：

1. **提取元数据**：
   - 扫描 `.jpg` / `.jpeg` / `.png` / `.webp` / `.heic` 等常见图片；
   - 读取 EXIF 拍摄时间（`DateTimeOriginal`）与 WGS-84 GPS 坐标（无 EXIF 的桌面散图回退到文件修改时间与子文件夹名，并在清单中标注 `hasGps: false`）。
2. **时间与空间分段**：
   - 按日期分组，同一天内按时间间隔（约 45 分钟）或 GPS 距离跳跃（约 500 米）自动切分为若干「候选地点时段（Cluster）」。
3. **连拍/相似图轻量去重**：
   - 对时间间隔极短且感知哈希高度相近的连拍/重复图自动折叠，仅保留清晰度或体积较优的代表图进入拼图，同时在 `manifest.json` 保留映射关系。
4. **生成带编号的网格缩略拼图（Contact Sheet）**：
   - 按「每天 / 每个时段」将照片缩略拼成 4×4 网格（每张网格图最多 16 格，分辨率约 `1600×1600`，清晰且极省视觉 token）；
   - 每格左上角用醒目高对比度印上全局唯一编号（如 `#001`、`#002`…），存入 `_work/contact_sheets/`。
5. **输出两份清单**：
   - `_work/manifest.json`：完整记录 `#NNN` 编号 ↔ 原图绝对路径、拍摄时间、GPS 坐标、所属候选时段。
   - `_work/TIMELINE_FOR_GEMINI.md`：给外部 Gemini 客户端直读的精简时间+GPS 摘要表（**不含本机敏感绝对路径**）。

---

### 第二步：视觉选片与写解说（交给用户现成的 Gemini Pro 客户端）

> 这一步使用用户已有的 Gemini Pro 客户端（网页/桌面端）完成，**不消耗 Antigravity 额度、也不需要配置 API Key**。

用户将 `_work/contact_sheets/` 下的几张网格拼图 + `_work/TIMELINE_FOR_GEMINI.md` 拖入 Gemini 客户端，并附带下方提示词：

```text
下面是我以前去【填写国家/目的地】旅游拍的旧照片网格拼图（每格左上角有 #001 这样的编号）以及对应的时间与 GPS 坐标清单。

请帮我做两件事：
1. 【严格选片，去掉冗余】：同一处景点或壁画我可能拍了很多相似角度，请只挑选构图最好、最有代表性、值得写进游记的精选编号（跳过模糊、重复和无意义的图）。
2. 【反推行程、景点看点与结构化回忆】：结合时间、GPS 坐标和画面内容，还原每天去的城市和地点，为重要景点写细粒度看点（例如神庙/教堂/博物馆里拍到的具体壁画、雕塑或建筑细节），并串联成温润、克制、真实的个人旅行回忆。

请按以下 JSON 结构输出（确保 JSON 合法，便于我本地脚本直接组装 Tour Guide 旅行包）：
{
  "trip": {
    "title": "行程标题",
    "subtitle": "副标题",
    "destination": "目的地",
    "country": "国家",
    "themeId": "从 italy-terracotta | japan-washi | egypt-lapis | modern-editorial 中选最契合的一个",
    "overview": "整体行程导语"
  },
  "cities": [
    { "id": "city-xxx", "name": "城市中文名", "localName": "当地名", "summary": "一句城市印象" }
  ],
  "places": [
    {
      "id": "place-xxx",
      "cityId": "city-xxx",
      "name": "地点中文名",
      "localName": "当地名",
      "category": "attraction | restaurant | hotel | transit | cafe | museum | neighborhood | shop | other",
      "coordinates": { "lat": 0.0, "lng": 0.0 },
      "summary": "一句核心介绍",
      "description": "展开背景介绍",
      "highlights": [
        {
          "id": "hl-xxx",
          "title": "细粒度看点（如某幅壁画/雕塑/建筑结构）",
          "summary": "看点精要",
          "story": "背后历史或细节故事",
          "photoCodes": ["#003", "#014"]
        }
      ],
      "photoCodes": ["#001", "#003"]
    }
  ],
  "days": [
    {
      "dayNumber": 1,
      "date": "YYYY-MM-DD",
      "cityId": "city-xxx",
      "title": "当日标题",
      "summary": "当日概览",
      "placeIds": ["place-xxx"]
    }
  ],
  "photoNotes": [
    {
      "code": "#003",
      "placeId": "place-xxx",
      "highlightId": "hl-xxx",
      "caption": "简短图注",
      "note": "围绕这张照片还原的一段现场感记录"
    }
  ],
  "memory": {
    "title": "回忆游记标题",
    "subtitle": "副标题",
    "summary": "整趟旅行的回顾摘要",
    "organization": "by-day",
    "themeId": "可选：回忆独立视觉主题（同上四个内置 themeId 之一）",
    "sections": [
      {
        "id": "mem-day-1",
        "dayNumber": 1,
        "title": "章节标题",
        "themeId": "可选：该章节/地点的专属视觉主题",
        "pullQuote": "可选金句",
        "paragraphs": ["第一段正文", "第二段正文"],
        "placeIds": ["place-xxx"],
        "featuredPhotoCodes": ["#001", "#003"]
      }
    ]
  }
}
```

> **可选精看补充**：如果 Gemini 在看网格缩略图时，对某几张关键壁画/碑文看不清细节，用户只需把那 **5～8 张精选原图**单独再拖进同一个 Gemini 对话让它细看并补充更深度的壁画讲解，依然比全量喂图节省 90% 以上消耗。

---

### 第三步：本地组装标准 `trip-export` ZIP 包（Agent 执行）

用户把 Gemini 返回的 JSON 粘贴或保存回对话后，Agent 在本地跑组装脚本完成最终打包（严格对齐 [`docs/package-spec.md`](./package-spec.md) Schema v1.0.0）：

1. **按精选编号提取并压缩原图**：
   - 仅读取 Gemini 选中的 `photoCodes` 对应的原图（自动处理 EXIF 方向旋转）；
   - 压缩为适合离线浏览器本地存储的尺寸（建议长边上限 `1600px`、JPEG/WebP 质量 `0.82`），既清晰又省空间；
   - 按 ASCII 规范命名写入压缩包的 `photos/` 目录（如 `photos/2024-10-03_day02_karnak-temple_01-hypostyle-hall.jpg`），并按需将景点/看点配图写入 `assets/` 或通过 `mediaId` 引用。
2. **生成严格合法的 `trip.json`（`packageKind: "trip-export"`）**：
   - 一次性填充三层：`guide`（多城市、坐标、景点与细粒度看点、每日日程）、`journal`（将精选照片和对应 `photoNotes` 写入 `entries` 与 `media`，保留真实拍摄时间戳 `capturedAt` / `recordedAt`）、`memory`（精编回忆章节，精准关联 `placeIds`、`journalEntryIds` 与 `featuredMediaIds`）。
   - 校验所有跨层引用（`cityId`、`placeId`、`highlightId`、`mediaIds`、`featuredMediaIds`）以及日期 / ISO 8601 时间戳格式，确认零非法引用。
3. **打包输出与验收**：
   - 输出到仓库外目录（例如 `D:\Photos\Egypt_2024_export\egypt-2024-archive.zip`），同时在包内附带一份 `AGENT_DIGEST.md` 方便人类归档阅览。
   - 若本机项目环境可用，可对照 `src/types/` 与 `src/services/packager/` 校验该 ZIP 能被无错导入。
4. **导入查看**：
   - 用户在浏览器或安卓手机打开 Tour Guide（`https://legndy.github.io/tour-guide/`），点「导入导览包 / 备份」选中该 `.zip`，即可立刻在**导览、风格化地图、随手记与回忆阅读模式**里完整重温这次旧旅行。

---

## 3. 可选进阶：千张以上超大相册的全自动批处理

如果某次旅行积累了上千张照片、不想手动拖网格拼图到 Gemini 客户端，可以改用 `gemini-api` CLI 替代第二步（使用独立的 Google AI Studio `GEMINI_API_KEY` 额度，同样不占 Antigravity 对话额度）：

- 安装并配置 `GEMINI_API_KEY` 后，脚本可直接循环调用轻量模型批量扫网格图并输出结构化 JSON：
  - 免费层优先：`-m gemini-helium`
  - 高吞吐低成本：`-m gemini-3.5-flash-lite`
- 同样先经过第一步的本地 EXIF/GPS 聚类与 4×4 网格拼图，再交给 `gemini-api analyze`，最后走第三步组装成标准 ZIP 包。
