import { IconFeather, IconMap, IconSparkles } from '../components/common/Icons.tsx';
import type { TripArchive } from '../types/index.ts';

export type ReservedSlotKind = 'map' | 'journal' | 'memory';

export interface ReservedSlotPageProps {
  kind: ReservedSlotKind;
  trip: TripArchive;
  onReturnToGuide: () => void;
}

export function ReservedSlotPage({ kind, trip, onReturnToGuide }: ReservedSlotPageProps) {
  if (kind === 'map') {
    const coordCount = trip.guide.places.length;
    const hasHandDrawnMap = Boolean(trip.meta.handDrawnMap);

    return (
      <section className="tg-card tg-slot-card" data-testid="reserved-map-page">
        <p className="tg-eyebrow">Reserved Slot · Interactive Map</p>
        <h1 className="tg-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <IconMap size={24} />
          手绘与路线地图
        </h1>
        <p className="tg-subtitle">
          此入口与挂载位已为交互地图节点预留。当前行程已就绪 {coordCount} 个带 WGS-84 坐标的地点
          {hasHandDrawnMap
            ? `，并包含手绘底图配置「${trip.meta.handDrawnMap!.title ?? '城市手绘底图'}」`
            : ''}
          。
        </p>
        <div className="tg-slot-mount" data-slot="map-mount">
          地图画布挂载槽位（后续节点接入，当前阶段可通过地点详情一键唤起 Google Maps 导航）
        </div>
        <div className="tg-hero-actions">
          <button type="button" className="tg-btn tg-btn-primary" onClick={onReturnToGuide}>
            返回每日导览
          </button>
        </div>
      </section>
    );
  }

  if (kind === 'journal') {
    return (
      <section className="tg-card tg-slot-card" data-testid="reserved-journal-page">
        <p className="tg-eyebrow">Reserved Slot · Field Journal</p>
        <h1 className="tg-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <IconFeather size={24} />
          旅途随手记
        </h1>
        <p className="tg-subtitle">
          此入口与挂载位已为现场拍照、录音与文字随笔节点预留。当前本地档案中已有{' '}
          {trip.journal.entries.length} 条随笔记录与 {trip.journal.media.length} 份媒体索引。
        </p>
        <div className="tg-slot-mount" data-slot="journal-mount">
          随手记采集流挂载槽位（后续节点接入）
        </div>
        <div className="tg-hero-actions">
          <button type="button" className="tg-btn tg-btn-primary" onClick={onReturnToGuide}>
            返回每日导览
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="tg-card tg-slot-card" data-testid="reserved-memory-page">
      <p className="tg-eyebrow">Reserved Slot · Curated Memoir</p>
      <h1 className="tg-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <IconSparkles size={24} />
        旅途回忆画册
      </h1>
      <p className="tg-subtitle">
        此入口与挂载位已为事后精编游记阅读与回忆包导回节点预留。
        {trip.memory
          ? `当前档案已挂载回忆「${trip.memory.title}」，共 ${trip.memory.sections.length} 个章节。`
          : '当前行程尚未导回回忆层。'}
      </p>
      <div className="tg-slot-mount" data-slot="memory-mount">
        精编回忆阅读器挂载槽位（后续节点接入）
      </div>
      <div className="tg-hero-actions">
        <button type="button" className="tg-btn tg-btn-primary" onClick={onReturnToGuide}>
          返回每日导览
        </button>
      </div>
    </section>
  );
}
