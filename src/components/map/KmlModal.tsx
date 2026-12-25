import { useMemo, useState } from 'react';
import type { ChangeEvent } from 'react';
import type { Place, TripArchive } from '../../types/index.ts';
import type { KmlExportGroupBy, KmlParseResult } from '../../utils/index.ts';
import {
  PLACE_CATEGORY_LABELS,
  buildKmlFileName,
  downloadKmlFile,
  exportTripToKml,
  findDuplicatePlaceMatches,
  parseKmlToPlaces
} from '../../utils/index.ts';
import { IconDownload, IconUpload } from '../common/Icons.tsx';
import { Modal } from '../common/Modal.tsx';

export interface KmlModalProps {
  trip: TripArchive;
  activeCityId: string | null;
  onImportPlaces: (
    places: Place[],
    options: { dayNumber: number | null; cityId: string | null }
  ) => Promise<void>;
  onToast: (message: string) => void;
  onClose: () => void;
}

export function KmlModal({
  trip,
  activeCityId,
  onImportPlaces,
  onToast,
  onClose
}: KmlModalProps) {
  const [groupBy, setGroupBy] = useState<KmlExportGroupBy>('day');
  const [parseResult, setParseResult] = useState<KmlParseResult | null>(null);
  const [targetDayValue, setTargetDayValue] = useState<string>('');
  const [targetCityId, setTargetCityId] = useState<string>(activeCityId ?? '');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importing, setImporting] = useState(false);

  const cities = trip.guide.cities ?? [];
  const validPlaceCount = trip.guide.places.length;

  const duplicatePlaceIds = useMemo(() => {
    if (!parseResult || !parseResult.ok) return new Set<string>();
    return findDuplicatePlaceMatches(parseResult.places, trip.guide.places, 80);
  }, [parseResult, trip.guide.places]);

  const importablePlaces = useMemo(() => {
    if (!parseResult || !parseResult.ok) return [];
    if (!skipDuplicates || duplicatePlaceIds.size === 0) return parseResult.places;
    return parseResult.places.filter((p) => !duplicatePlaceIds.has(p.id));
  }, [parseResult, skipDuplicates, duplicatePlaceIds]);

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (/\.kmz$/i.test(file.name)) {
      setParseResult({
        ok: false,
        error: '暂不支持直接读取压缩后的 KMZ 文件，请先解压出内部的 .kml 文件再导入。',
        skipped: []
      });
      return;
    }

    try {
      const text = await file.text();
      const result = parseKmlToPlaces(text, {
        existingPlaceIds: trip.guide.places.map((p) => p.id)
      });
      setParseResult(result);
    } catch {
      setParseResult({
        ok: false,
        error: '读取 KML 文件失败，请确认文件编码为 UTF-8 且未损坏。',
        skipped: []
      });
    }
  }

  async function handleConfirmImport() {
    if (!parseResult || !parseResult.ok) return;
    if (importablePlaces.length === 0) {
      onToast('所选 KML 地点均已存在于当前行程，无需重复导入');
      return;
    }
    setImporting(true);
    try {
      const dayNumber = targetDayValue ? Number(targetDayValue) : null;
      await onImportPlaces(importablePlaces, {
        dayNumber,
        cityId: targetCityId || null
      });
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '导入 KML 地点失败');
    } finally {
      setImporting(false);
    }
  }

  function handleExport() {
    if (validPlaceCount === 0) {
      onToast('当前行程没有可导出的地点坐标');
      return;
    }
    const kml = exportTripToKml(trip, { groupBy });
    const fileName = buildKmlFileName(trip.meta.title);
    downloadKmlFile(fileName, kml);
    onToast(`已导出 ${validPlaceCount} 个地点为 ${fileName}`);
  }

  return (
    <Modal title="Google My Maps（KML）导入与导出" onClose={onClose} testId="kml-modal">
      <div className="tg-form-stack">
        {/* Import section */}
        <section className="tg-kml-section" aria-label="导入 KML">
          <strong style={{ fontSize: 'var(--tg-text-sm)' }}>导入 Google My Maps 标点（.kml）</strong>
          <p className="tg-meta-note">
            支持标准 KML 2.2 与 Google My Maps 导出文件，自动解析点坐标、名称、描述与分类，跳过折线/区域等非点要素。
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <label className="tg-btn tg-btn-soft tg-btn-sm tg-upload-label">
              <IconUpload size={15} />
              <span>选择 .kml 文件</span>
              <input
                type="file"
                accept=".kml,application/vnd.google-earth.kml+xml,text/xml,application/xml"
                className="tg-file-input-hidden"
                onChange={(e) => void handleFileSelect(e)}
                data-testid="kml-import-input"
              />
            </label>
          </div>

          {parseResult && !parseResult.ok && (
            <p className="tg-form-error" data-testid="kml-import-error">
              {parseResult.error}
            </p>
          )}

          {parseResult && parseResult.ok && (
            <div className="tg-form-stack" style={{ gap: 8 }} data-testid="kml-import-preview">
              <p className="tg-meta-note" style={{ color: 'var(--tg-text-primary)', fontWeight: 500 }}>
                解析成功{parseResult.documentName ? `「${parseResult.documentName}」` : ''}：
                共识别 <strong>{parseResult.places.length}</strong> 个有效地点
                {parseResult.skipped.length > 0
                  ? `（已跳过 ${parseResult.skipped.length} 项非点或无效记录）`
                  : ''}
              </p>

              <div className="tg-kml-preview">
                {parseResult.places.map((p) => {
                  const isDup = duplicatePlaceIds.has(p.id);
                  return (
                    <div key={p.id} className="tg-kml-preview-item">
                      <span style={{ fontWeight: 500 }}>
                        {p.name}
                        {isDup && (
                          <span className="tg-meta-note" style={{ marginLeft: 6 }}>
                            （已存在）
                          </span>
                        )}
                      </span>
                      <span className="tg-badge">{PLACE_CATEGORY_LABELS[p.category]}</span>
                    </div>
                  );
                })}
              </div>

              {duplicatePlaceIds.size > 0 && (
                <label
                  className="tg-meta-note"
                  style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}
                  data-testid="kml-duplicate-toggle-label"
                >
                  <input
                    type="checkbox"
                    checked={skipDuplicates}
                    onChange={(e) => setSkipDuplicates(e.target.checked)}
                    data-testid="kml-skip-duplicates-checkbox"
                  />
                  <span>
                    检测到 {duplicatePlaceIds.size} 个同名且位置相近（80m 内）的已有地点，自动跳过避免重复
                  </span>
                </label>
              )}

              <div className="tg-form-row tg-form-row-2">
                <label className="tg-field" htmlFor="kml-target-day">
                  <span className="tg-field-label">可选：加入行程日</span>
                  <select
                    id="kml-target-day"
                    className="tg-select"
                    value={targetDayValue}
                    onChange={(e) => setTargetDayValue(e.target.value)}
                  >
                    <option value="">仅导入到地图地点</option>
                    {trip.guide.days.map((d) => (
                      <option key={d.dayNumber} value={String(d.dayNumber)}>
                        第 {d.dayNumber} 天 · {d.date}
                      </option>
                    ))}
                  </select>
                </label>

                {cities.length > 1 && (
                  <label className="tg-field" htmlFor="kml-target-city">
                    <span className="tg-field-label">所属城市</span>
                    <select
                      id="kml-target-city"
                      className="tg-select"
                      value={targetCityId}
                      onChange={(e) => setTargetCityId(e.target.value)}
                    >
                      <option value="">不指定城市</option>
                      {cities.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="tg-btn tg-btn-primary tg-btn-sm"
                  onClick={() => void handleConfirmImport()}
                  disabled={importing || importablePlaces.length === 0}
                  data-testid="kml-confirm-import-btn"
                >
                  {importing
                    ? '导入中…'
                    : importablePlaces.length === 0
                      ? '无新增地点可导入'
                      : `确认导入 ${importablePlaces.length} 个地点`}
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Export section */}
        <section className="tg-kml-section" aria-label="导出 KML">
          <strong style={{ fontSize: 'var(--tg-text-sm)' }}>导出当前行程为 KML</strong>
          <p className="tg-meta-note">
            当前行程共 {validPlaceCount} 个带 WGS-84 坐标的地点，导出后可直接导入 Google My Maps 查看与编辑。
          </p>

          <div className="tg-map-segmented" role="group" aria-label="KML 分组方式">
            <button
              type="button"
              className="tg-map-seg-btn"
              aria-pressed={groupBy === 'day'}
              onClick={() => setGroupBy('day')}
            >
              按天分组
            </button>
            <button
              type="button"
              className="tg-map-seg-btn"
              aria-pressed={groupBy === 'category'}
              onClick={() => setGroupBy('category')}
            >
              按分类分组
            </button>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="tg-btn tg-btn-primary tg-btn-sm"
              onClick={handleExport}
              data-testid="kml-export-btn"
            >
              <IconDownload size={15} />
              导出 .kml 文件
            </button>
          </div>
        </section>

        <div className="tg-form-actions">
          <button type="button" className="tg-btn tg-btn-ghost" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </Modal>
  );
}
