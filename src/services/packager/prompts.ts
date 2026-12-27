import { CURRENT_SCHEMA_VERSION, THEME_IDS } from '../../types/index.ts';
import type { TripArchive } from '../../types/index.ts';

/**
 * Single source of truth for copyable Agent prompt templates.
 * Kept strictly aligned with `docs/package-spec.md` Section 5 (templates A & B).
 */
export const GUIDE_AGENT_PROMPT = `请帮我生成一份符合 Tour Guide Schema v${CURRENT_SCHEMA_VERSION} 规范的行前导览包 JSON（文件名为 guide.json）。

我的旅行信息：
- 目的地：【填写城市/国家，例如：日本京都与奈良】
- 日期：【YYYY-MM-DD 至 YYYY-MM-DD】
- 已订酒店与交通：【填写酒店名称/地址、航班或火车班次，若暂无可留空数组】
- 兴趣偏好：【例如：建筑历史、美术馆、地道小馆、步行节奏】

请严格遵守以下字段规范（不要自创或改写字段名）：
1. 顶层必须包含：schemaVersion ("${CURRENT_SCHEMA_VERSION}")、packageKind ("guide-package")、exportedAt (ISO 8601)、meta、guide。
2. meta 必须包含：id、title、destination、startDate、endDate、themeId（从 ${THEME_IDS.map((t) => `"${t}"`).join(' | ')} 中选择最契合目的地气质的一个，可按需附带 themeOverride）、createdAt、updatedAt。
3. guide 必须包含 accommodations、transports、places、days 四个数组，以及 overview 与 practicalTips；若行程横跨多城市，可附带可选的 cities 数组（每项含 id、name，及可选 themeId / themeOverride / handDrawnMap / coverImage），并在地点、日程、住宿上通过 cityId 引用。
4. places 中每个地点必须有 id、name、localName、category (attraction|restaurant|hotel|transit|cafe|museum|neighborhood|shop|other)、summary、精确的 WGS-84 coordinates ({ lat, lng })。
   - 重要大型景点请补充细粒度 highlights（每项含 id、title、locationHint、summary、story、viewingTips，可附带 assets/ 相对路径的 images）。
   - 餐厅与咖啡馆请补充 recommendedDishes（每项含 name、localName、description、priceHint）和排队/点单 tips。
5. days 中按 dayNumber (1, 2, ...) 编排每日 items，并通过 placeId / transportId / accommodationId / highlightIds 准确引用上面的 ID（若同时提供 placeId 与 highlightIds，后者须隶属于该地点的 highlights）。
6. 所有日期用 YYYY-MM-DD，所有时间戳用带时区的 ISO 8601。请直接输出完整、可被 JSON.parse 解析的纯 JSON。`;

export const MEMORY_AGENT_PROMPT = `我会把这次旅行导出的 trip.json（以及 AGENT_DIGEST.md 和现场照片/语音清单）发给你。请你作为旅行手账编辑，帮我整理生成一份符合 Tour Guide Schema v${CURRENT_SCHEMA_VERSION} 规范的事后整理回忆导回包 JSON（文件名为 memory.json）。

整理要求：
1. 忠于我在 journal.entries 中留下的真实感受、偶遇、时间戳与现场 GPS 坐标，把零散的现场碎片、景点背景与旅途节奏串联成温润、克制、有画面感的个人游记；若原定导览日程（guide.days）与现场随手记的时间、地点或突发状况（如暴风雪停运、火车罢工、临时改道）不一致，一律以 journal.entries 的真实记录为准，可将行程变故自然写进回忆，不要硬套原计划或编造未经历的情节。
2. 顶层必须严格包含：
   - schemaVersion: "${CURRENT_SCHEMA_VERSION}"
   - packageKind: "memory-import"
   - exportedAt: 当前 ISO 8601 时间戳
   - tripId: 与输入 trip.json 中 trip.meta.id 完全一致
   - memory: 对象，包含 title、subtitle、summary、organization ("by-day" | "by-theme" | "mixed")、sections (非空数组)、importMeta ({ importedAt, curatedBy, sourcePackageVersion: "${CURRENT_SCHEMA_VERSION}", notes })；可按需附带独立的 themeId（从 ${THEME_IDS.map((t) => `"${t}"`).join(' | ')} 中选择）与 themeOverride
3. sections 中每个章节包含：id、title、dayNumber 或 themeLabel、paragraphs（至少 1 段非空文字）、pullQuote（可选金句），可按需为单个地点/章节指定专属 themeId 与 themeOverride，并通过 placeIds、journalEntryIds、featuredMediaIds（以及 featuredImages[].mediaId）准确引用输入 trip.json 中原本存在的 ID（严禁修改或杜撰原始 ID）。
4. 本文件导回后将与原始导览层、原始现场笔记和照片/录音并存，不会覆盖原始数据。请直接输出完整合法的纯 JSON。`;

/** Build the concise guide bundled inside exported ZIPs so any external Agent can return a valid memory package. */
export function buildMemoryCurateReadmeMarkdown(trip: TripArchive, exportedAt: string): string {
  return `# 整理并导回回忆包说明（HOW_TO_CURATE_MEMORY）

> 本文件随 Tour Guide 导出旅行包自动生成（Schema v${CURRENT_SCHEMA_VERSION}，导出时间：\`${exportedAt}\`）。
> 目标行程：**${trip.meta.title}**（\`tripId\`: \`${trip.meta.id}\`）

## 这个压缩包里有什么？

- \`AGENT_DIGEST.md\`：面向人类与外部 AI Agent 直读的旅行汇总（含按天日程、景点/餐厅详情、按真实时间戳排序的现场随笔，以及每张照片/每段语音的包内相对路径）。
- \`trip.json\`：完整、无损、可重新导回 Tour Guide 恢复整趟行程的结构化备份（\`packageKind: "trip-export"\`）。
- \`photos/\`：按日期、天数与地点清晰命名的现场照片。
- \`audio/\`：按日期、天数与地点清晰命名的原声语音备忘。
- \`assets/\`：导览层配图与自定义手绘底图（若有）。

## 怎么让外部 Agent 帮你整理游记？

1. 把本压缩包解压后，将 \`AGENT_DIGEST.md\`（以及需要引用的 \`photos/\`、\`audio/\` 或 \`trip.json\`）发给你喜欢的任意 AI Agent。
2. 直接把下方提示词粘贴给它，让它产出一份合法的 \`memory.json\`（如需附带新插图，可把 \`memory.json\` 与 \`assets/\` 一同打成 ZIP）。
3. 回到 Tour Guide 的「导入 / 导出」或「回忆」页面，点击 **「导回 Agent 整理回忆」**，选择该 \`memory.json\` 或 ZIP。
4. 导回过程是**非破坏性合并**：只会新增或更新「回忆层」，你的原始导览、原始现场随笔、照片与原声录音都会完整保留。

## 给 Agent 的标准整理提示词（与界面同源）

\`\`\`text
${MEMORY_AGENT_PROMPT}
\`\`\`

## 当前行程关键校验提醒

- \`tripId\` 必须严格填写为：\`${trip.meta.id}\`
- 可引用 \`placeIds\` 数量：${trip.guide.places.length}
- 可引用 \`journalEntryIds\` 数量：${trip.journal.entries.length}
- 可引用 \`featuredMediaIds\` 数量：${trip.journal.media.length}
- 若导回后想继续润色，随时可生成新版 \`memory.json\` 再次导回覆盖回忆版本（仍不会影响原始记录）。
`;
}
