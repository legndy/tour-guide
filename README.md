# Tour Guide · 个人旅行手账导览（Offline-First PWA）

离线优先的个人定制旅行导览、现场随手记录与回忆画册工具。纯静态部署、零后端依赖、数据全量保存在本机浏览器（IndexedDB），支持按目的地切换旅行手账主题，并通过开放的导览包规范与任意外部 AI Agent 协作。

## 工程结构

- `src/types/` — 版本化三层旅行档案数据模型（`TripArchive`：`guide` 导览层、`journal` 现场记录层、`memory` 回忆层）、包格式契约、跨层引用完整性与运行时校验（含非破坏性回忆合并 `mergeMemoryLayer`）。
- `src/styles/themes.css` & `src/theme/` — 语义化 CSS 变量契约与 4 套目的地手账主题预设（`italy-terracotta`、`japan-washi`、`egypt-lapis`、`modern-editorial`），支持行程级切换与配色覆写。
- `src/storage/` — 基于 IndexedDB 的行程与二进制媒体（照片/语音 Blob）本地持久化存储（支持跨时区时间戳排序、冷启动示例行程与媒体 Blob 幂等写入及删除行程时的级联媒体清理），以及解耦的远端同步适配器接口契约（`SyncAdapter` 与本地空实现 `LocalOnlySyncAdapter`）。
- `src/data/sampleTrip.ts` & `public/sample/` — 内置「罗马与梵蒂冈」完整示范行程、离线手绘 SVG 配图及冷启动示例现场媒体（SVG 图像与 PCM WAV 音频）。
- `docs/package-spec.md` — 面向人类与任意外部 Agent 的开放导览包/导出包/回忆导回包完整规范与提示词模板。
- `src/App.tsx` & `src/main.tsx` — 最小可运行入口（注册 PWA Service Worker、冷启动幂等写入示范行程与媒体 Blob 并挂载主题变量）。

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
