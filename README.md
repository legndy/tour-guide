# Tour Guide · 个人旅行手账导览（Offline-First PWA）

离线优先的个人定制旅行导览、现场随手记录与回忆画册工具。纯静态部署、零后端依赖、数据全量保存在本机浏览器（IndexedDB），支持按目的地切换旅行手账主题，并通过开放的导览包规范与任意外部 AI Agent 协作。

## 工程结构

- `src/types/` — 版本化三层旅行档案数据模型（`TripArchive`：`guide` 导览层、`journal` 现场记录层、`memory` 回忆层）、可选多城市层级（`TripCity` 与 `cityId` 引用）、包格式契约、跨层引用完整性与运行时校验（含非破坏性回忆合并 `mergeMemoryLayer`）。
- `src/styles/` & `src/theme/` — 语义化 CSS 变量契约（`themes.css`）、响应式应用壳层样式（`layout.css`）、导览阅读与编辑界面样式（`guide.css`）、风格化地图样式（`map.css`）、随手记与灯箱/音视频控件样式（`notes.css`），以及 4 套目的地手账主题预设（`italy-terracotta`、`japan-washi`、`egypt-lapis`、`modern-editorial`），支持行程级切换、配色覆写与城市级覆写。
- `src/storage/` — 基于 IndexedDB 的行程与二进制媒体（照片/语音 Blob）本地持久化存储（支持跨时区时间戳排序、冷启动示例行程与媒体 Blob 幂等写入及删除行程时的级联媒体清理），以及解耦的远端同步适配器接口契约（`SyncAdapter` 与本地空实现 `LocalOnlySyncAdapter`）。
- `src/utils/` — 外部导航链接（Google Maps 坐标优先、地址/名称降级）与剪贴板降级复制、本地图片缩放压缩与离群媒体引用回收、随手记媒体与离线录音工具（`media.ts`：带时区 ISO 时间戳、Object URL 生命周期管理、ASCII 安全 `media/` 路径生成、照片压缩落盘与无引用随手记媒体清理、音频格式探测与 `OfflineAudioRecorder` 原生录音封装）、多城市主题继承与覆写解析、Google My Maps KML 2.2 导入导出（`kml.ts`）、地图坐标投影/按天路线构建/手绘底图解析与重叠标点分散等几何工具（`mapGeometry.ts`），以及中文标签与时间格式化。
- `src/components/` — 通用组件（图标、兼容静态路径与 IndexedDB Blob 的图片组件、弹窗/底部抽屉、提示条与本地图片选择器）、移动端底部导航/桌面端侧栏应用壳层（`layout/`：含「随手记」导航计数与全局快捷记录悬浮入口）、交互地图组件（`map/`：Leaflet 风格化瓦片视图、离线坐标简图、自定义手绘底图渲染与上传配置、标点摘要卡片、随手记角标与自由随笔点位、点选贴新点弹窗与 KML 导入导出弹窗）、随手记组件（`notes/`：通用文字/照片/语音编辑器、记录卡片、全屏照片灯箱、离线语音录制控制与互斥回放播放器、景点详情专属随手记区），以及导览编辑、多城市筛选、交通住宿表单与主题切换组件。
- `src/pages/` — 每日导览时间线、景点深度看点与餐厅详情（含轻量编辑、离线补图、在地图上定位与嵌入式「此地随手记」区）、交通与酒店管理、风格化交互地图（`MapPage.tsx`：按天路线与多城市聚焦、城市主题同步、在线瓦片/离线坐标简图/自定义手绘底图切换、点选新增地点、KML 互通、随手记数量角标与带坐标的自由随笔标记）、旅途随手记时间线（`NotesPage.tsx`：快速记录、按类型与天数筛选、按时间分组、补挂/改挂归属地点与关联跳转）、多行程总览与主题切换，以及「回忆」预留挂载槽位页。
- `src/data/sampleTrip.ts` & `public/sample/` — 内置「罗马与梵蒂冈」完整示范行程、离线手绘 SVG 配图及冷启动示例现场媒体（SVG 图像与 PCM WAV 音频）。
- `docs/package-spec.md` — 面向人类与任意外部 Agent 的开放导览包/导出包/回忆导回包完整规范与提示词模板。
- `src/App.tsx` & `src/main.tsx` — 应用主入口（注册 PWA Service Worker、冷启动幂等写入示范行程与媒体 Blob、串行化本地持久化与离群媒体清理、记忆活跃行程、挂载随手记页与全局快捷记录弹窗、提供随手记保存/删除与回忆引用删除保护、打通导览/地图/随手记之间双向跳转，并按行程/城市实时应用视觉主题）。
- `vite.config.ts` — Vite 构建与 PWA Service Worker 配置：静态资源离线预缓存，并为免费无密钥的 Esri `World_Topo_Map` 底图瓦片配置 Workbox `CacheFirst` 运行时缓存（`tour-guide-map-tiles`，上限 300 条、有效期 30 天）；断网且无缓存或瓦片异常时由地图页自动降级为离线坐标简图。

## 验证与构建命令

```bash
# 安装依赖
npm install

# 严格 TypeScript 类型检查
npm run typecheck

# 运行自动化测试套件（Vitest + fake-indexeddb）
npm test

# 生产构建（生成 dist/ 纯静态站点、PWA Manifest 与 Workbox 离线预缓存 Service Worker）
npm run build

# 预览生产构建产物
npm run preview

# 本地开发预览
npm run dev
```
