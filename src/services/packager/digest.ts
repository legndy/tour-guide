import { CURRENT_SCHEMA_VERSION } from '../../types/index.ts';
import type { JournalEntry, MediaAttachment, Place, TripArchive } from '../../types/index.ts';
import {
  PLACE_CATEGORY_LABELS,
  TRANSPORT_MODE_LABELS,
  formatByteSize,
  formatMediaDuration
} from '../../utils/index.ts';

export interface AgentDigestContext {
  exportedAt: string;
  /** Exact relative path inside the ZIP for each `journal.media[].id`. */
  mediaPathById: ReadonlyMap<string, string>;
  /** Any media IDs declared in metadata whose binary Blob was missing locally at export time. */
  missingMediaIds?: readonly string[];
}

function compareTimestamps(a: string, b: string): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
    return ta - tb;
  }
  return a.localeCompare(b);
}

function escapeTableCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function resolvePlaceLabel(place: Place | undefined, entry: JournalEntry): string {
  if (place) {
    return place.localName ? `${place.name} (${place.localName})` : place.name;
  }
  if (entry.adHocPlaceName?.trim()) {
    return `临时地点：${entry.adHocPlaceName.trim()}`;
  }
  return '自由随笔（未绑定地点）';
}

/**
 * Generate `AGENT_DIGEST.md` — a dual-friendly (human + external AI Agent) Markdown digest
 * organized by both itinerary days/places and chronological field journal timestamps,
 * with exact relative ZIP paths for every photo and audio recording.
 */
export function buildAgentDigestMarkdown(trip: TripArchive, context: AgentDigestContext): string {
  const lines: string[] = [];
  const placesById = new Map(trip.guide.places.map((p) => [p.id, p]));
  const mediaById = new Map(trip.journal.media.map((m) => [m.id, m]));
  const citiesById = new Map((trip.guide.cities ?? []).map((c) => [c.id, c]));

  lines.push(`# ${trip.meta.title}`);
  lines.push('');
  if (trip.meta.subtitle) {
    lines.push(`> ${trip.meta.subtitle}`);
    lines.push('');
  }

  // Overview metadata block
  lines.push('## 1. 行程档案概览');
  lines.push('');
  lines.push(`- **tripId（导回回忆包必须完全一致）**：\`${trip.meta.id}\``);
  lines.push(`- **规范版本**：\`Tour Guide Schema v${CURRENT_SCHEMA_VERSION}\``);
  lines.push(`- **导出时间**：\`${context.exportedAt}\``);
  lines.push(`- **目的地**：${trip.meta.destination}${trip.meta.country ? `（${trip.meta.country}）` : ''}`);
  lines.push(`- **日期**：\`${trip.meta.startDate}\` 至 \`${trip.meta.endDate}\``);
  if (trip.meta.timezone) lines.push(`- **时区**：\`${trip.meta.timezone}\``);
  if (trip.meta.currency) lines.push(`- **货币**：\`${trip.meta.currency}\``);
  lines.push(`- **视觉主题**：\`${trip.meta.themeId}\``);
  lines.push(
    `- **档案统计**：${trip.guide.days.length} 天日程 · ${trip.guide.places.length} 个地点 · ${trip.journal.entries.length} 条现场随笔 · ${trip.journal.media.filter((m) => m.kind === 'photo').length} 张照片 · ${trip.journal.media.filter((m) => m.kind === 'audio').length} 段语音`
  );
  if (trip.meta.tags?.length) {
    lines.push(`- **标签**：${trip.meta.tags.map((t) => `\`${t}\``).join(' ')}`);
  }
  if (trip.guide.overview) {
    lines.push('');
    lines.push(trip.guide.overview);
  }
  if (trip.guide.practicalTips?.length) {
    lines.push('');
    lines.push('### 实用贴士');
    lines.push('');
    for (const tip of trip.guide.practicalTips) {
      lines.push(`- ${tip}`);
    }
  }
  if (trip.guide.cities && trip.guide.cities.length > 0) {
    lines.push('');
    lines.push('### 城市层级');
    lines.push('');
    for (const city of trip.guide.cities) {
      const themeTag = city.themeId ? ` · 主题 \`${city.themeId}\`` : '';
      lines.push(
        `- **${city.name}**${city.localName ? ` (${city.localName})` : ''}（\`cityId\`: \`${city.id}\`${themeTag}）${city.summary ? `：${city.summary}` : ''}`
      );
    }
  }
  lines.push('');

  // Logistics
  if (trip.guide.accommodations.length > 0 || trip.guide.transports.length > 0) {
    lines.push('## 2. 住宿与交通');
    lines.push('');
    if (trip.guide.accommodations.length > 0) {
      lines.push('### 住宿');
      lines.push('');
      for (const acc of trip.guide.accommodations) {
        const cityLabel = acc.cityId ? citiesById.get(acc.cityId)?.name : undefined;
        lines.push(
          `- **${acc.name}**${cityLabel ? ` [${cityLabel}]` : ''}（\`${acc.checkInDate}\` → \`${acc.checkOutDate}\`）— ${acc.address}${acc.bookingReference ? ` · 预订号：\`${acc.bookingReference}\`` : ''}`
        );
        if (acc.notes) lines.push(`  - 备注：${acc.notes}`);
      }
      lines.push('');
    }
    if (trip.guide.transports.length > 0) {
      lines.push('### 交通');
      lines.push('');
      for (const tr of trip.guide.transports) {
        const modeLabel = TRANSPORT_MODE_LABELS[tr.mode] ?? tr.mode;
        const service = [tr.carrier, tr.serviceNumber].filter(Boolean).join(' ');
        lines.push(
          `- **[${modeLabel}] ${tr.title}**${service ? `（${service}）` : ''}：${tr.departurePlace}（\`${tr.departureTime}\`）→ ${tr.arrivalPlace}（\`${tr.arrivalTime}\`）${tr.bookingReference ? ` · PNR：\`${tr.bookingReference}\`` : ''}`
        );
        if (tr.notes) lines.push(`  - 备注：${tr.notes}`);
      }
      lines.push('');
    }
  }

  // Day-by-day schedule & places
  lines.push('## 3. 按日程与地点导览视角');
  lines.push('');
  const sortedDays = [...trip.guide.days].sort((a, b) => a.dayNumber - b.dayNumber);
  const visitedPlaceIds = new Set<string>();

  for (const day of sortedDays) {
    const cityLabel = day.cityId ? citiesById.get(day.cityId)?.name : undefined;
    lines.push(`### 第 ${day.dayNumber} 天（${day.date}）${cityLabel ? ` · ${cityLabel}` : ''} — ${day.title}`);
    lines.push('');
    if (day.summary) {
      lines.push(day.summary);
      lines.push('');
    }
    if (day.items.length === 0) {
      lines.push('- （当日暂无预设日程子项）');
      lines.push('');
      continue;
    }
    for (const item of day.items) {
      const slot = item.timeSlot ? `\`${item.timeSlot}\` ` : '';
      const place = item.placeId ? placesById.get(item.placeId) : undefined;
      if (place) visitedPlaceIds.add(place.id);
      const placeRef = place
        ? ` · \`placeId\`: \`${place.id}\`（${PLACE_CATEGORY_LABELS[place.category] ?? place.category}）`
        : '';
      lines.push(`- ${slot}**${item.title}**${placeRef}`);
      if (item.note) lines.push(`  - 行程备注：${item.note}`);
      if (item.highlightIds?.length && place?.highlights?.length) {
        const names = item.highlightIds
          .map((hid) => place.highlights?.find((h) => h.id === hid)?.title)
          .filter(Boolean);
        if (names.length > 0) {
          lines.push(`  - 重点看点：${names.join('、')}`);
        }
      }
    }
    lines.push('');
  }

  lines.push('### 地点与美食索引（供回忆章节引用 `placeIds`）');
  lines.push('');
  for (const place of trip.guide.places) {
    const cat = PLACE_CATEGORY_LABELS[place.category] ?? place.category;
    const tag = visitedPlaceIds.has(place.id) ? '' : '（未排入日程）';
    lines.push(
      `- **${place.name}**${place.localName ? ` (${place.localName})` : ''} · \`placeId\`: \`${place.id}\` · [${cat}]${tag} · 坐标 \`${place.coordinates.lat.toFixed(5)}, ${place.coordinates.lng.toFixed(5)}\``
    );
    lines.push(`  - 简介：${place.summary}`);
    if (place.highlights?.length) {
      for (const hl of place.highlights) {
        lines.push(`  - 看点 \`${hl.id}\`：**${hl.title}** — ${hl.summary}`);
      }
    }
    if (place.recommendedDishes?.length) {
      lines.push(
        `  - 必点菜：${place.recommendedDishes.map((d) => (d.localName ? `${d.name} (${d.localName})` : d.name)).join('、')}`
      );
    }
  }
  lines.push('');

  // Chronological journal entries
  lines.push('## 4. 现场随手记真实时间线（供整理游记与引用 `journalEntryIds`）');
  lines.push('');
  const sortedEntries = [...trip.journal.entries].sort((a, b) =>
    compareTimestamps(a.recordedAt, b.recordedAt)
  );

  if (sortedEntries.length === 0) {
    lines.push('（当前行程尚无现场随笔记录。）');
    lines.push('');
  } else {
    for (const entry of sortedEntries) {
      const place = entry.placeId ? placesById.get(entry.placeId) : undefined;
      const highlight =
        place && entry.highlightId
          ? place.highlights?.find((h) => h.id === entry.highlightId)
          : undefined;
      const heading = entry.title?.trim() || '现场记录';
      const dayLabel = entry.dayNumber !== undefined ? `第 ${entry.dayNumber} 天` : '未分天';
      lines.push(`### ${entry.recordedAt} · ${dayLabel} · ${heading}`);
      lines.push('');
      lines.push(`- \`journalEntryId\`: \`${entry.id}\``);
      lines.push(
        `- **位置**：${resolvePlaceLabel(place, entry)}${entry.placeId ? `（\`placeId\`: \`${entry.placeId}\`）` : ''}${highlight ? ` / 看点：${highlight.title}（\`${highlight.id}\`）` : ''}`
      );
      if (entry.coordinates) {
        lines.push(
          `- **现场坐标**：\`${entry.coordinates.lat.toFixed(5)}, ${entry.coordinates.lng.toFixed(5)}\``
        );
      }
      if (entry.mood) lines.push(`- **心情**：${entry.mood}`);
      if (entry.tags?.length) lines.push(`- **标签**：${entry.tags.join('、')}`);
      lines.push('');
      lines.push(entry.text || '（纯媒体记录，无文字正文）');
      lines.push('');

      if (entry.mediaIds.length > 0) {
        lines.push('**关联媒体（包内精确相对路径）**：');
        lines.push('');
        for (const mId of entry.mediaIds) {
          const media = mediaById.get(mId);
          const relPath = context.mediaPathById.get(mId) ?? media?.packagePath ?? `（缺失：${mId}）`;
          if (media) {
            const kindLabel = media.kind === 'photo' ? '照片' : '语音';
            const extra =
              media.kind === 'audio' && media.durationSec !== undefined
                ? `时长 ${formatMediaDuration(media.durationSec)}`
                : media.width && media.height
                  ? `${media.width}×${media.height}`
                  : '';
            const sizeText = media.byteSize !== undefined ? formatByteSize(media.byteSize) : '';
            const metaParts = [kindLabel, extra, sizeText, `\`${media.capturedAt}\``].filter(Boolean);
            lines.push(
              `- [${kindLabel}] \`${relPath}\`（\`mediaId\`: \`${media.id}\` · ${metaParts.join(' · ')}）${media.caption ? ` — ${media.caption}` : ''}`
            );
          } else {
            lines.push(`- \`${relPath}\`（\`mediaId\`: \`${mId}\`）`);
          }
        }
        lines.push('');
      }
    }
  }

  // Complete media manifest table
  lines.push('## 5. 包内媒体文件总清单（供引用 `featuredMediaIds`）');
  lines.push('');
  if (trip.journal.media.length === 0) {
    lines.push('（无现场照片或语音附件。）');
    lines.push('');
  } else {
    lines.push('| mediaId | 类型 | 拍摄/录制时间 | 包内相对路径 | 规格 | 说明 |');
    lines.push('| :--- | :--- | :--- | :--- | :--- | :--- |');
    const sortedMedia: MediaAttachment[] = [...trip.journal.media].sort((a, b) =>
      compareTimestamps(a.capturedAt, b.capturedAt)
    );
    for (const m of sortedMedia) {
      const relPath = context.mediaPathById.get(m.id) ?? m.packagePath ?? '（缺失）';
      const typeLabel = m.kind === 'photo' ? '照片' : '语音';
      const spec =
        m.kind === 'audio' && m.durationSec !== undefined
          ? `${formatMediaDuration(m.durationSec)}${m.byteSize ? ` / ${formatByteSize(m.byteSize)}` : ''}`
          : [m.width && m.height ? `${m.width}×${m.height}` : '', m.byteSize ? formatByteSize(m.byteSize) : '']
              .filter(Boolean)
              .join(' / ') || '-';
      lines.push(
        `| \`${m.id}\` | ${typeLabel} | \`${m.capturedAt}\` | \`${relPath}\` | ${escapeTableCell(spec)} | ${escapeTableCell(m.caption || m.fileName)} |`
      );
    }
    lines.push('');
  }

  if (context.missingMediaIds && context.missingMediaIds.length > 0) {
    lines.push(
      `> **提示**：导出时以下 ${context.missingMediaIds.length} 份媒体未在本地 IndexedDB 找到二进制文件：${context.missingMediaIds.map((id) => `\`${id}\``).join('、')}。`
    );
    lines.push('');
  }

  // Existing curated memory overview
  if (trip.memory) {
    lines.push('## 6. 已有精编回忆摘要');
    lines.push('');
    lines.push(`- **标题**：${trip.memory.title}`);
    if (trip.memory.subtitle) lines.push(`- **副标题**：${trip.memory.subtitle}`);
    lines.push(`- **组织方式**：\`${trip.memory.organization}\` · 共 ${trip.memory.sections.length} 章`);
    lines.push(`- **摘要**：${trip.memory.summary}`);
    if (trip.memory.importMeta) {
      lines.push(
        `- **最近导入**：\`${trip.memory.importMeta.importedAt}\`${trip.memory.importMeta.curatedBy ? `（${trip.memory.importMeta.curatedBy}）` : ''}`
      );
    }
    lines.push('');
  }

  lines.push('---');
  lines.push('');
  lines.push(
    '如需整理生成可导回 Tour Guide 的精编游记，请阅读同目录下的 **`HOW_TO_CURATE_MEMORY.md`**，并确保输出的 `memory.json` 中 `tripId` 严格等于 `' +
      `\`${trip.meta.id}\`` +
      '`。'
  );
  lines.push('');

  return lines.join('\n');
}
