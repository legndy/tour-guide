# Tour Guide 开放导览包与整理包规范（Schema v1.0.0）

> 本文档面向人类旅行者与任意外部 AI Agent（不绑定任何大模型厂商或平台）。
> 所有 JSON 字段名与代码契约 `src/types/` 保持 100% 一致，可作为生成「行前导览包」、解析「旅途导出包」与产回「事后整理回忆导回包」的唯一权威格式规范。

---

## 1. 核心原则

1. **三层独立、互不覆盖**：一份完整旅行档案（`TripArchive`）由三层组成：
   - **导览层（`guide`）**：行前准备的交通、酒店、每日日程、地点坐标、景点细粒度看点与餐厅推荐。
   - **现场记录层（`journal`）**：旅途中随手记录的文字、照片与语音索引，既可绑定到具体景点/看点，也可作为独立自由随笔或临时发现的新地点，全部保留真实时间戳。
   - **回忆层（`memory`）**：旅途结束后由外部 Agent 或人工整理生成的精编游记与章节回顾。
2. **回忆合并保留原始数据**：导回「事后整理回忆导回包（`memory-import`）」时，系统**仅写入或更新 `memory` 层与 `meta.updatedAt`**，严禁修改、删除或覆盖 `guide` 层与 `journal` 层中的任何原始导览、现场笔记、原始照片或录音文件。
3. **纯离线静态资产**：导览包内所有配图、手绘底图与导出的照片/语音全部使用包内相对路径（如 `assets/...`、`photos/...`、`audio/...`；导入器兼容旧版 `media/...`），不依赖联网外链。

---

## 2. 通用约定与版本规则

| 约定项 | 规则与示例 |
| :--- | :--- |
| `schemaVersion` | 语义化版本号，当前固定为 `"1.0.0"`（解析器按主版本号 `1.x.x` 兼容）。 |
| 日期（`DateString`） | 严格 `YYYY-MM-DD` 格式，例如 `"2026-05-12"`。 |
| 时间戳（`IsoDateTimeString`） | 严格带时区偏移或 `Z` 的 ISO 8601 格式，例如 `"2026-05-12T08:42:15+02:00"`。 |
| 坐标（`GeoPoint`） | WGS-84 经纬度对象：`{ "lat": 41.9022, "lng": 12.4539 }`，`lat ∈ [-90, 90]`，`lng ∈ [-180, 180]`。 |
| 图片引用（`ImageRef`） | `{ "src": "assets/baldacchino.svg", "alt": "无障碍描述", "caption": "可选图注", "credit": "可选来源", "mediaId": "可选本地媒体ID" }`（本地上传图片亦可使用 `"media:<mediaId>"` 作为 `src`）。 |
| 视觉主题（`themeId`） | 必须为内置主题之一：`"italy-terracotta"`（意式陶土暖纸）、`"japan-washi"`（日本和纸靛蓝）、`"egypt-lapis"`（埃及沙金青金石）、`"modern-editorial"`（极简现代画册）。 |
| 主题配色覆写（`themeOverride`） | 可选对象，按需覆写语义配色键：`bgCanvas`、`bgSurface`、`bgElevated`、`bgSubtle`、`textPrimary`、`textSecondary`、`textMuted`、`textOnAccent`、`accentPrimary`、`accentSecondary`、`accentSoft`、`borderSubtle`、`borderStrong`、`mapWater`、`mapLand`、`mapRoad`、`mapRoute`、`mapPin`、`mapPinActive`。 |
| 手绘底图（`handDrawnMap`） | 可选对象：`{ "imageSrc": "assets/city-map.svg", "title": "手绘地图标题", "bounds": { "north": 41.912, "south": 41.882, "east": 12.508, "west": 12.445 }, "opacity": 0.88, "attribution": "可选署名" }`。 |

---

## 3. 三种标准包格式

### 3.1 行前导览包（`guide-package`）

用于行前由外部 Agent 或个人手工整理后导入应用。

**目录结构约定**：

```text
my-trip-guide.zip
├── guide.json              # 必填：GuidePackageDocument 根文档
└── assets/                 # 可选：离线封面、景点/看点插图、手绘底图
    ├── cover.jpg
    ├── baldacchino.svg
    └── city-map.svg
```

**顶层字段（`GuidePackageDocument`）**：

- `schemaVersion`: `"1.0.0"`（必填）
- `packageKind`: `"guide-package"`（必填）
- `exportedAt`: ISO 8601 时间戳（必填）
- `meta`: `TripMeta` 对象（必填）
  - 必填：`id`、`title`、`destination`、`startDate`、`endDate`、`themeId`、`createdAt`、`updatedAt`
  - 可选：`subtitle`、`country`、`timezone`、`currency`、`language`、`coverImage`、`themeOverride`、`handDrawnMap`、`tags`
- `guide`: `GuideLayer` 对象（必填）
  - 可选：`overview`（整体行程导语）、`practicalTips`（实用贴士字符串数组）
  - 可选：`cities`: `TripCity[]`（向后兼容的多城市层级配置；单城市或未拆分城市时可省略）
    - 必填：`id`（须在 `guide.cities` 内唯一）、`name`
    - 可选：`localName`、`summary`、`themeId`（城市级视觉主题覆写，须为内置主题之一）、`themeOverride`（城市级配色覆写，键集同 `meta.themeOverride` 且值为非空字符串）、`handDrawnMap`（城市级手绘小地图配置，结构与边界约束同 `meta.handDrawnMap`）、`coverImage`（`ImageRef`）
    - 主题继承规则：未配置 `themeId` 与非空 `themeOverride` 时沿用行程主题；若配置了与 `meta.themeId` 不同的 `themeId`，切换底色且不继承 `meta.themeOverride`；否则将 `city.themeOverride` 叠加在 `meta.themeOverride` 之上。
  - `accommodations`: `AccommodationItem[]`（必填数组，可为空）
    - 必填：`id`、`name`、`address`、`checkInDate`、`checkOutDate`
    - 可选：`localName`、`cityId`（若填写须存在于 `guide.cities`）、`placeId`（若填写须存在于 `guide.places`）、`coordinates`、`checkInTime`、`checkOutTime`、`bookingReference`、`contactPhone`、`notes`
  - `transports`: `TransportItem[]`（必填数组，可为空）
    - 必填：`id`、`mode`（`train | flight | metro | bus | ferry | taxi | walk | car | other`）、`title`、`departurePlace`、`arrivalPlace`、`departureTime`、`arrivalTime`
    - 可选：`carrier`、`serviceNumber`、`departurePlaceId`、`arrivalPlaceId`（若填写均须存在于 `guide.places`）、`bookingReference`、`seatInfo`、`terminalOrPlatform`、`notes`
  - `places`: `Place[]`（必填数组）
    - 必填：`id`、`name`、`category`（`attraction | restaurant | hotel | transit | cafe | museum | neighborhood | shop | other`）、`summary`、`coordinates`
    - 可选：`localName`、`cityId`（若填写须存在于 `guide.cities`）、`description`、`address`、`neighborhood`、`navigationNote`、`openingHours`、`bookingInfo`、`estimatedDurationMin`、`priceRange`、`tips`、`images`、`highlights`、`recommendedDishes`、`tags`
    - `highlights`（景点内部细粒度看点 `PlaceHighlight[]`）：必填 `id`、`title`、`summary`；可选 `localName`、`locationHint`、`story`、`viewingTips`、`images`
    - `recommendedDishes`（餐厅/咖啡馆必点菜 `RecommendedDish[]`）：必填 `name`；可选 `localName`、`description`、`priceHint`
  - `days`: `GuideDay[]`（必填数组）
    - 必填：`dayNumber`（从 1 开始的整数）、`date`、`title`、`items`
    - 可选：`cityId`（若填写须存在于 `guide.cities`）、`summary`
    - `items`（`DayScheduleItem[]`）：必填 `id`、`title`；可选 `timeSlot`、`placeId`、`transportId`、`accommodationId`、`highlightIds`、`note`（引用的 `placeId` / `transportId` / `accommodationId` 须分别存在于 `guide.places` / `guide.transports` / `guide.accommodations`；若同时提供 `placeId` 与 `highlightIds`，后者须隶属于该地点的 `highlights`，否则须存在于 `guide.places[].highlights`）

**最小合法 `guide.json` 示例**：

```json
{
  "schemaVersion": "1.0.0",
  "packageKind": "guide-package",
  "exportedAt": "2026-04-18T10:00:00+08:00",
  "meta": {
    "id": "rome-vatican-2026",
    "title": "罗马与梵蒂冈步行手账",
    "destination": "罗马 · 梵蒂冈",
    "startDate": "2026-05-11",
    "endDate": "2026-05-13",
    "themeId": "italy-terracotta",
    "createdAt": "2026-04-18T10:00:00+08:00",
    "updatedAt": "2026-04-18T10:00:00+08:00"
  },
  "guide": {
    "overview": "三天步行慢游罗马与梵蒂冈。",
    "accommodations": [],
    "transports": [],
    "places": [
      {
        "id": "place-st-peters-basilica",
        "name": "圣伯多禄大教堂",
        "localName": "Basilica di San Pietro in Vaticano",
        "category": "attraction",
        "summary": "文艺复兴与巴洛克建筑巅峰。",
        "coordinates": { "lat": 41.9022, "lng": 12.4539 },
        "highlights": [
          {
            "id": "hl-bernini-baldacchino",
            "title": "贝尔尼尼青铜华盖",
            "locationHint": "大穹顶正下方主祭坛处",
            "summary": "29 米高的所罗门式螺旋青铜柱华盖。",
            "images": [
              {
                "src": "assets/bernini-baldacchino.svg",
                "alt": "贝尔尼尼青铜华盖插图"
              }
            ]
          }
        ]
      }
    ],
    "days": [
      {
        "dayNumber": 1,
        "date": "2026-05-11",
        "title": "梵蒂冈清晨",
        "items": [
          {
            "id": "d1-i1",
            "timeSlot": "08:00 - 11:00",
            "title": "参观圣伯多禄大教堂",
            "placeId": "place-st-peters-basilica",
            "highlightIds": ["hl-bernini-baldacchino"]
          }
        ]
      }
    ]
  }
}
```

---

### 3.2 旅途导出包（`trip-export`）

用于旅途中备份，或在旅途结束后完整交给任意外部 Agent 整理成回忆游记。

**目录结构约定（双友好旅行包）**：

```text
rome-vatican-2026-export.zip
├── trip.json                  # 必填：TripExportDocument 根文档（无损可再导入）
├── AGENT_DIGEST.md            # 自动生成：人类与外部 Agent 直读汇总（按日程与真实时间戳梳理）
├── HOW_TO_CURATE_MEMORY.md    # 自动生成：整理并导回回忆包的简明说明与标准提示词
├── assets/                    # 可选：原导览层静态配图、手绘底图与补充插图
│   └── bernini-baldacchino.svg
├── photos/                    # 可选：按日期、天数与地点可读命名的现场照片
│   └── 2026-05-12_day02_st-peters-basilica_01-baldacchino-morning-light.svg
└── audio/                     # 可选：按日期、天数与地点可读命名的原声语音
    └── 2026-05-12_day02_freeform_01-tiber-sunset-accordion.wav
```

> 兼容说明：导出包优先将照片与语音直接归类至 `photos/` 与 `audio/` 并写入 `journal.media[].packagePath`（避免重复拷贝）；导入器同时向后兼容早期 `media/` 目录约定。

**顶层字段（`TripExportDocument`）**：

- `schemaVersion`: `"1.0.0"`（必填）
- `packageKind`: `"trip-export"`（必填）
- `exportedAt`: ISO 8601 时间戳（必填）
- `trip`: 完整的 `TripArchive` 对象（包含 `schemaVersion`、`meta`、`guide`、`journal`，以及可选的既有 `memory`）

**现场记录层字段（`trip.journal` / `JournalLayer`）**：

- `entries`: `JournalEntry[]`
  - 必填：`id`、`text`、`mediaIds`（字符串数组，所有 ID 必须能在 `journal.media` 中找到）、`recordedAt`、`updatedAt`
  - 可选：`dayNumber`、`placeId`（绑定导览层地点，若填写须存在于 `guide.places`）、`highlightId`（绑定景点内具体看点；若同时填写 `placeId` 须隶属于该地点的 `highlights`，否则须存在于 `guide.places[].highlights`）、`adHocPlaceName`（未在导览中预设的临时新地点名称）、`coordinates`、`title`、`mood`、`tags`
- `media`: `MediaAttachment[]`
  - 必填：`id`、`kind`（`"photo" | "audio"`）、`mimeType`、`fileName`、`capturedAt`
  - 可选：`byteSize`、`durationSec`（语音时长秒数）、`width`、`height`、`caption`、`packagePath`（导出包内相对路径，如 `"photos/2026-05-12_day02_st-peters-basilica_01-baldacchino-morning-light.svg"`、`"audio/2026-05-12_day02_freeform_01-tiber-sunset-accordion.wav"`；导入器兼容旧版 `"media/..."`）

---

### 3.3 事后整理回忆导回包（`memory-import`）

外部 Agent 阅读「旅途导出包」后，将散落的现场文字、照片与语音整理成结构清晰、文字动人的精编游记，生成本包导回应用。

**目录结构约定**：

```text
rome-vatican-2026-memory.zip
├── memory.json             # 必填：MemoryImportDocument 根文档
└── assets/                 # 可选：整理过程中补充的精编插图
```

**顶层字段（`MemoryImportDocument`）**：

- `schemaVersion`: `"1.0.0"`（必填）
- `packageKind`: `"memory-import"`（必填）
- `exportedAt`: ISO 8601 时间戳（必填）
- `tripId`: 目标行程的 `meta.id`（必填，导回时严格校验与本地目标行程一致）
- `memory`: `MemoryLayer` 对象（必填）
  - 必填：`title`、`summary`、`organization`（`"by-day" | "by-theme" | "mixed"`）、`sections`（非空数组）
  - 可选：`subtitle`、`themeId`（回忆阅读模式独立视觉主题，须为内置主题之一；未填写时跟随行程/当前城市主题）、`themeOverride`（回忆级语义配色覆写）、`importMeta`（`{ importedAt, curatedBy?, sourcePackageVersion?, notes? }`）
  - `sections`（`MemorySection[]`）：
    - 必填：`id`、`title`、`paragraphs`（至少包含一段非空字符串的数组）
    - 可选：`dayNumber`（按天组织时填写）、`themeLabel`（按主题组织时填写）、`themeId`（单章节/单地点专属视觉主题，须为内置主题之一）、`themeOverride`（单章节级语义配色覆写）、`pullQuote`（金句摘录）、`placeIds`（引用既有导览地点 ID）、`journalEntryIds`（引用既有现场随笔 ID）、`featuredMediaIds`（引用既有 `journal.media[].id` 精选照片/语音）、`featuredImages`（`ImageRef[]`，若含 `mediaId` 须存在于 `journal.media`）

**非破坏性合并原则**：

- 导回 `memory-import` 时，应用通过 `mergeMemoryLayer()` 校验 `tripId` 一致性、结构合法性以及跨层引用完整性（`placeIds`、`journalEntryIds`、`featuredMediaIds` 与 `featuredImages[].mediaId` 均须指向目标行程中已存在的 ID）后，仅写入 `trip.memory`（自动补全缺省的 `importMeta.importedAt` 与 `sourcePackageVersion`）并刷新 `trip.meta.updatedAt`。
- 原始 `trip.guide`、原始 `trip.journal.entries`、原始 `trip.journal.media` 及 IndexedDB 中的所有照片/录音二进制 Blob **原封不动保留**，用户随时可以对照精编游记回看当时的原始随笔与原声录音。

---

## 4. 离线图片与音频放置规则

1. **导览插图与手绘底图**：统一放在包内 `assets/` 目录，JSON 中使用相对路径（如 `"assets/st-peters-basilica.svg"`）。内置示范行程的导览配图与手绘底图位于 `public/sample/`（页面按 `./sample/` 引用），由 PWA Service Worker 按静态资源模式（`js` / `css` / `html` / `ico` / `png` / `svg` / `webp` / `woff2` / `json`）离线预缓存。
2. **现场照片与语音**：导出时优先按日期/天数/地点归类命名至 `photos/` 与 `audio/` 目录，并在 `journal.media[]` 中通过 `packagePath`（例如 `"photos/2026-05-12_day02_st-peters-basilica_01-baldacchino-morning-light.svg"`、`"audio/2026-05-12_day02_freeform_01-tiber-sunset-accordion.wav"`）与 `id` 建立一一映射；导入器同时兼容旧版 `media/` 路径（如 `"media/tiber-sunset-accordion.wav"`）。内置示范行程的示例现场图片（SVG）与语音（PCM WAV）在首次冷启动时直接以二进制 Blob 写入本地 IndexedDB。
3. **文件命名**：建议使用 ASCII 小写字母、数字与短横线（如 `bernini-baldacchino.svg`、`day2-voice-01.webm`），避免中文或空格引起跨平台解压编码问题。
4. **格式建议**：图片推荐 `.webp` / `.jpg` / `.png` / `.svg`，语音推荐 `.webm` / `.wav` / `.m4a` / `.mp3` / `.ogg`，并在 `mimeType` 中如实声明。

---

## 5. 可直接复制给外部 Agent 的提示词模板

### 模板 A：生成「行前导览包（`guide.json`）」

```text
请帮我生成一份符合 Tour Guide Schema v1.0.0 规范的行前导览包 JSON（文件名为 guide.json）。

我的旅行信息：
- 目的地：【填写城市/国家，例如：日本京都与奈良】
- 日期：【YYYY-MM-DD 至 YYYY-MM-DD】
- 已订酒店与交通：【填写酒店名称/地址、航班或火车班次，若暂无可留空数组】
- 兴趣偏好：【例如：建筑历史、美术馆、地道小馆、步行节奏】

请严格遵守以下字段规范（不要自创或改写字段名）：
1. 顶层必须包含：schemaVersion ("1.0.0")、packageKind ("guide-package")、exportedAt (ISO 8601)、meta、guide。
2. meta 必须包含：id、title、destination、startDate、endDate、themeId（从 "italy-terracotta" | "japan-washi" | "egypt-lapis" | "modern-editorial" 中选择最契合目的地气质的一个，可按需附带 themeOverride）、createdAt、updatedAt。
3. guide 必须包含 accommodations、transports、places、days 四个数组，以及 overview 与 practicalTips；若行程横跨多城市，可附带可选的 cities 数组（每项含 id、name，及可选 themeId / themeOverride / handDrawnMap / coverImage），并在地点、日程、住宿上通过 cityId 引用。
4. places 中每个地点必须有 id、name、localName、category (attraction|restaurant|hotel|transit|cafe|museum|neighborhood|shop|other)、summary、精确的 WGS-84 coordinates ({ lat, lng })。
   - 重要大型景点请补充细粒度 highlights（每项含 id、title、locationHint、summary、story、viewingTips，可附带 assets/ 相对路径的 images）。
   - 餐厅与咖啡馆请补充 recommendedDishes（每项含 name、localName、description、priceHint）和排队/点单 tips。
5. days 中按 dayNumber (1, 2, ...) 编排每日 items，并通过 placeId / transportId / accommodationId / highlightIds 准确引用上面的 ID（若同时提供 placeId 与 highlightIds，后者须隶属于该地点的 highlights）。
6. 所有日期用 YYYY-MM-DD，所有时间戳用带时区的 ISO 8601。请直接输出完整、可被 JSON.parse 解析的纯 JSON。
```

### 模板 B：整理「旅途导出包」并生成「事后整理回忆导回包（`memory.json`）」

```text
我会把这次旅行导出的 trip.json（以及 AGENT_DIGEST.md 和现场照片/语音清单）发给你。请你作为旅行手账编辑，帮我整理生成一份符合 Tour Guide Schema v1.0.0 规范的事后整理回忆导回包 JSON（文件名为 memory.json）。

整理要求：
1. 忠于我在 journal.entries 中留下的真实感受、偶遇、时间戳与现场 GPS 坐标，把零散的现场碎片、景点背景与旅途节奏串联成温润、克制、有画面感的个人游记；若原定导览日程（guide.days）与现场随手记的时间、地点或突发状况（如暴风雪停运、火车罢工、临时改道）不一致，一律以 journal.entries 的真实记录为准，可将行程变故自然写进回忆，不要硬套原计划或编造未经历的情节。
2. 顶层必须严格包含：
   - schemaVersion: "1.0.0"
   - packageKind: "memory-import"
   - exportedAt: 当前 ISO 8601 时间戳
   - tripId: 与输入 trip.json 中 trip.meta.id 完全一致
   - memory: 对象，包含 title、subtitle、summary、organization ("by-day" | "by-theme" | "mixed")、sections (非空数组)、importMeta ({ importedAt, curatedBy, sourcePackageVersion: "1.0.0", notes })；可按需附带独立的 themeId（从 "italy-terracotta" | "japan-washi" | "egypt-lapis" | "modern-editorial" 中选择）与 themeOverride
3. sections 中每个章节包含：id、title、dayNumber 或 themeLabel、paragraphs（至少 1 段非空文字）、pullQuote（可选金句），可按需为单个地点/章节指定专属 themeId 与 themeOverride，并通过 placeIds、journalEntryIds、featuredMediaIds（以及 featuredImages[].mediaId）准确引用输入 trip.json 中原本存在的 ID（严禁修改或杜撰原始 ID）。
4. 本文件导回后将与原始导览层、原始现场笔记和照片/录音并存，不会覆盖原始数据。请直接输出完整合法的纯 JSON。
```
