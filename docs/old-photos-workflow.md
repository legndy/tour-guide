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

新开一个干净对话后，把下面这段填好路径发给 Agent 即可启动（建议先挑一趟 **150～300 张、GPS 完整** 的小体量行程做首单试跑，跑通效果后再放量到上千张行程）：

```text
请先阅读 docs/old-photos-workflow.md 和 docs/package-spec.md。
我想把这批旧旅行照片整理成可导入 Tour Guide 的标准旅行包（trip-export ZIP）：
- 照片目录：【填写本地照片文件夹路径，例如 D:\Photos\Japan_2024】
- 目的地/大致年份：【例如：日本东京，2024 年 10 月】
- 输出目录（仓库外）：【例如：D:\travel_archive\japan_2024】
请先执行第一步：本地扫描时间与 GPS、清洗去重与 GPS 纠偏、生成编号网格拼图，完成后停下来把拼图路径和发给 Gemini 客户端的提示词交给我。
```

---

## 2. 三步漏斗执行 SOP

### 第一步：本地零 Token 预处理（Agent 写/跑本地脚本）

脚本对用户指定的照片目录（只读源目录，不改动原图）执行以下处理，结果写入**仓库外输出目录**的 `_work/` 子目录：

1. **提取元数据**：
   - 扫描 `.jpg` / `.jpeg` / `.png` / `.webp` / `.heic` 等图片，读取 EXIF 拍摄时间（`DateTimeOriginal`）与 WGS-84 GPS 坐标；注意容错损坏的时间字符串（如含 `???` 或空值），无 EXIF 的图回退到文件修改时间与子文件夹名，并标注 `hasGps: false`。
   - 若旧相册已包含人工整理的景点子文件夹（尤其是 GPS 缺失率极高或含大量社交软件转存图的历史行程），将**子文件夹名**保留为第一优先级的地点线索，避免仅靠被改写的保存时间（或跨时区偏移时间）误分组。
2. **两层去重（精确 + 感知）**：
   - **第一层（精确去重）**：先按文件 MD5/SHA-256 秒杀完全相同的重复副本（例如相册同步/重复导出产生的带时间戳后缀副本）。
   - **第二层（连拍/近似去重）**：对时间邻近且感知哈希（pHash / dHash）高度相近的连拍或相似构图自动折叠，每组保留清晰度/信息量较优的代表图进入拼图，并在 `manifest.json` 中记录同组折叠数量与原图映射。
3. **GPS 漂移纠偏、无 GPS 归位与异常图标记**：
   - **GPS 缓存“瞬移”过滤**：手机定位缓存偶发会把上一趟旅行或几十公里外城市的旧坐标写进某几张照片。按拍摄时间排序后，必须做**移动速度 / 滑动窗口中位数异常检测**：若单张或极少数照片坐标突然跨城跳变又迅速回到原地，丢弃该异常 GPS 并按前后有效点插值，防止同一景点被劈成多个假城市。
   - **无 GPS 照片按时间轴归位**：`hasGps: false` 的照片往往是室内博物馆、教堂或餐厅拍的关键画面，**不要丢弃**；根据拍摄时间与前后有 GPS 照片的时间邻近关系，自动插值归入对应时空聚类。
   - **时空分段**：基于清洗后的时间与坐标，按日期分组，同一天内按时间间隔（约 45 分钟）或有效距离跳跃（约 500 米）切分为若干「候选地点时段（Cluster）」。
   - **过渡/杂图预标记**：自动标记疑似飞机窗外/海域航拍、转机途经、视频截图（如 `VID_*_SNAP`）以及纯截屏类文件，供视觉选片时优先跳过或仅作封面/交通参考，避免误识别成独立景点。
4. **生成带编号的网格缩略拼图（Contact Sheet）**：
   - 按「每天 / 每个时段」将照片缩略拼成 4×4 网格（每张网格图最多 16 格，分辨率约 `1600×1600`，清晰且极省视觉 token）；
   - **排版保真**：自动纠正 EXIF 旋转方向；网格内采用**等比缩放留白（letterbox）而非硬裁正方形**，避免构图和主体信息丢失；
   - **超宽全景图单独处理**：`PANO_*` 等超宽长宽比全景图不要硬塞进 4×4 小格（会压成细线无法辨认），单独缩放输出并分配同一套编号体系；
   - 每格左上角用醒目高对比度印上全局唯一编号（如 `#001`、`#002`…），存入 `_work/contact_sheets/`。
5. **输出两份清单与停顿点**：
   - `_work/manifest.json`：完整记录 `#NNN` 编号 ↔ 原图路径、原始/纠偏后 GPS、拍摄时间、折叠张数、所属候选时段。
   - `_work/TIMELINE_FOR_GEMINI.md`：给外部 Gemini 客户端直读的精简时间 + 纠偏坐标 + 文件夹线索摘要表（**不含本机敏感绝对路径**）。
   - 执行完毕后**停下来汇报**去重前后张数、拼图张数与拼图目录路径，等待用户完成第二步并粘贴回 Gemini 的 JSON。

---

### 第二步：视觉选片与写解说（交给用户现成的 Gemini Pro 客户端）

> 这一步使用用户已有的 Gemini Pro 客户端（网页/桌面端）完成，**不消耗 Antigravity 额度、也不需要配置 API Key**。

用户将 `_work/contact_sheets/` 下的几张网格拼图 + `_work/TIMELINE_FOR_GEMINI.md` 拖入 Gemini 客户端，并附带下方提示词：

> **强烈建议的「1 分钟人话补充」**：照片只记录了“去了哪里”，没有记录你的真实情绪、同行人、突发小插曲或哪顿饭最好吃。发给 Gemini 时，随手在提示词最后补 3～5 句大白话记忆碎片（甚至语音转文字直接粘贴），生成出来的回忆录会立刻有“个人手账感”，而不会像百科词条。

```text
下面是我以前去【填写国家/目的地】旅游拍的旧照片网格拼图（每格左上角有 #001 这样的编号）以及对应的时间与 GPS 坐标清单。

【可选：我的 3～5 句个人记忆碎片，请自然融入回忆正文】
- 例如：那天风超大但光线绝佳 / 这家拉面排了 40 分钟很值 / 傍晚在河边走得很累

请帮我做两件事：
1. 【严格选片，去掉冗余与隐私杂图】：同一处景点或壁画我可能拍了很多相似角度，请只挑选构图最好、最有代表性、值得写进游记的精选编号（建议整趟精选约 25～60 张，具体视行程天数而定）；自动跳过模糊图、重复角度、证件/登机牌/购物小票、以及不想入册的无关路人或隐私敏感画面。
2. 【反推行程、景点看点与结构化回忆】：结合时间、GPS 坐标、子文件夹线索和画面内容，还原每天去的城市和地点，为重要景点写细粒度看点（例如神庙/教堂/博物馆里拍到的具体壁画、雕塑或建筑细节），并串联成温润、克制、真实的个人旅行回忆。

请按以下 JSON 结构输出（确保 JSON 合法，便于我本地脚本直接组装 Tour Guide 旅行包）：
{
  "trip": {
    "title": "行程标题",
    "subtitle": "副标题",
    "destination": "目的地",
    "country": "国家",
    "themeId": "从 italy-terracotta | japan-washi | egypt-lapis | modern-editorial 中选最契合的一个",
    "themeOverride": {
      "note": "可选：若目的地不在内置四套主题中（如圣城砂岩、巴尔干多瑙河等），可按 docs/package-spec.md 填写自定义配色覆盖；无需覆盖则省略整个字段"
    },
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

1. **按精选编号提取、清洗并压缩原图**：
   - 仅读取 Gemini 选中的 `photoCodes` 对应的原图（自动处理 EXIF 方向旋转）；
   - **重编码剥离动态照片冗余**：安卓手机拍摄的动态照片（如 `MVIMG_*.jpg`，单张常达 6～15 MB）末尾内嵌 MP4 视频流，统一经 Pillow / Sharp 重编码为标准静态 JPEG 即可直接瘦身 90%+；
   - **移动端离线体积预算**：压缩为长边上限 `1600px`、JPEG 质量 `0.80`（目标单张约 `150～250 KB`）。单趟精选 25～60 张控制在 **8～15 MB** 以内，这样即使在手机 PWA 本地 IndexedDB 导入 6 趟以上历史旅行，总占用仍低于 `100 MB`，加载流畅无压力；
   - 按 ASCII 规范命名写入压缩包的 `photos/` 目录（如 `photos/2024-10-03_day02_karnak-temple_01-hypostyle-hall.jpg`），并按需将景点/看点配图写入 `assets/` 或通过 `mediaId` 引用。
2. **生成严格合法的 `trip.json`（`packageKind: "trip-export"`）**：
   - 一次性填充三层：`guide`（多城市、坐标、景点与细粒度看点、每日日程，以及可选 `themeOverride`）、`journal`（将精选照片和对应 `photoNotes` 写入 `entries` 与 `media`，保留真实拍摄时间戳 `capturedAt` / `recordedAt`）、`memory`（精编回忆章节，精准关联 `placeIds`、`journalEntryIds` 与 `featuredMediaIds`）。
   - 校验所有跨层引用（`cityId`、`placeId`、`highlightId`、`mediaIds`、`featuredMediaIds`）、ZIP 内所有相对媒体路径真实存在、以及日期 / ISO 8601 时间戳格式合法，确认零悬空引用。
3. **打包输出与验收**：
   - 输出到仓库外目录（例如 `D:\travel_archive\japan_2024\japan-2024_trip-export.zip`），同时在包内附带一份 `AGENT_DIGEST.md` 方便人类归档阅览。
   - 对照本仓库 `src/types/` 与 `src/services/packager/` 的真实校验逻辑跑一遍自动化检查，确认该 ZIP 能被无错导入后再汇报最终路径与包体积。
4. **导入查看**：
   - 用户在浏览器或安卓手机打开 Tour Guide（`https://legndy.github.io/tour-guide/`），点「导入导览包 / 备份」选中该 `.zip`，即可立刻在**导览、风格化地图、随手记与回忆阅读模式**里完整重温这次旧旅行。

---

## 3. 可选进阶：千张以上超大相册的全自动批处理

如果某次旅行积累了上千张照片、不想手动拖网格拼图到 Gemini 客户端，可以改用 `gemini-api` CLI 替代第二步（使用独立的 Google AI Studio `GEMINI_API_KEY` 额度，同样不占 Antigravity 对话额度）：

- 安装并配置 `GEMINI_API_KEY` 后，脚本可直接循环调用轻量模型批量扫网格图并输出结构化 JSON：
  - 免费层优先：`-m gemini-helium`
  - 高吞吐低成本：`-m gemini-3.5-flash-lite`
- 同样先经过第一步的本地 EXIF/GPS 聚类与 4×4 网格拼图，再交给 `gemini-api analyze`，最后走第三步组装成标准 ZIP 包。
