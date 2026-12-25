import { useMemo, useState } from 'react';
import {
  IconArrowRight,
  IconBed,
  IconCopy,
  IconEdit,
  IconNavigation,
  IconPlus,
  IconTrain,
  IconTrash
} from '../components/common/Icons.tsx';
import { CityFilterBar } from '../components/guide/CityFilterBar.tsx';
import { AccommodationFormModal } from '../components/logistics/AccommodationFormModal.tsx';
import { TransportFormModal } from '../components/logistics/TransportFormModal.tsx';
import type { AccommodationItem, TransportItem, TripArchive } from '../types/index.ts';
import {
  TRANSPORT_MODE_LABELS,
  buildCopyTextForAccommodation,
  buildCopyTextForTransport,
  buildGoogleMapsUrl,
  copyToClipboard,
  formatWallClockDateTime,
  formatWallClockTime
} from '../utils/index.ts';

export interface LogisticsPageProps {
  trip: TripArchive;
  activeCityId: string | null;
  onSelectCity: (cityId: string | null) => void;
  onSaveAccommodation: (item: AccommodationItem) => Promise<void>;
  onDeleteAccommodation: (id: string) => Promise<void>;
  onSaveTransport: (item: TransportItem) => Promise<void>;
  onDeleteTransport: (id: string) => Promise<void>;
  onToast: (message: string) => void;
}

export function LogisticsPage({
  trip,
  activeCityId,
  onSelectCity,
  onSaveAccommodation,
  onDeleteAccommodation,
  onSaveTransport,
  onDeleteTransport,
  onToast
}: LogisticsPageProps) {
  const [accModal, setAccModal] = useState<AccommodationItem | 'new' | null>(null);
  const [trModal, setTrModal] = useState<TransportItem | 'new' | null>(null);

  const cities = trip.guide.cities ?? [];
  const hasMultiCity = cities.length > 1;
  const placesById = useMemo(
    () => new Map(trip.guide.places.map((p) => [p.id, p])),
    [trip.guide.places]
  );

  const accommodations = useMemo(() => {
    if (!hasMultiCity || !activeCityId) return trip.guide.accommodations;
    return trip.guide.accommodations.filter(
      (a) => !a.cityId || a.cityId === activeCityId
    );
  }, [hasMultiCity, activeCityId, trip.guide.accommodations]);

  async function handleCopy(text: string, label: string) {
    const ok = await copyToClipboard(text);
    onToast(ok ? `已复制${label}` : '复制失败，请手动选取');
  }

  async function handleDeleteAccommodation(id: string) {
    try {
      await onDeleteAccommodation(id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '删除住宿条目失败');
    }
  }

  async function handleDeleteTransport(id: string) {
    try {
      await onDeleteTransport(id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '删除交通班次失败');
    }
  }

  return (
    <div data-testid="logistics-page">
      <div className="tg-card">
        <p className="tg-eyebrow">Logistics · Stay & Transit</p>
        <h1 className="tg-title">交通与酒店</h1>
        <p className="tg-subtitle">
          集中查看住宿地址、预订号与城际交通班次；支持一键复制给打车/值机或直接唤起地图导航。
        </p>
      </div>

      <CityFilterBar cities={cities} activeCityId={activeCityId} onSelectCity={onSelectCity} />

      {/* Accommodations */}
      <section style={{ marginBottom: 'var(--tg-space-6)' }} aria-label="酒店住宿">
        <div className="tg-section-header">
          <h2 className="tg-section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <IconBed size={20} />
            酒店住宿（{accommodations.length}）
          </h2>
          <button
            type="button"
            className="tg-btn tg-btn-sm tg-btn-primary"
            onClick={() => setAccModal('new')}
            data-testid="add-accommodation-btn"
          >
            <IconPlus size={15} />
            新增酒店
          </button>
        </div>

        {accommodations.length === 0 ? (
          <div className="tg-empty-state">
            <p className="tg-subtitle">还没有录入住宿信息。</p>
          </div>
        ) : (
          accommodations.map((acc) => {
            const linkedPlace = acc.placeId ? placesById.get(acc.placeId) : undefined;
            const navUrl = buildGoogleMapsUrl({
              coordinates: acc.coordinates ?? linkedPlace?.coordinates,
              address: acc.address,
              name: acc.name
            });

            return (
              <article
                key={acc.id}
                className="tg-card tg-logistics-card"
                data-testid={`accommodation-card-${acc.id}`}
              >
                <div className="tg-logistics-header">
                  <div>
                    <h3 className="tg-stop-title">{acc.name}</h3>
                    {acc.localName && acc.localName !== acc.name && (
                      <p className="tg-stop-local">{acc.localName}</p>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="tg-icon-btn"
                      onClick={() => setAccModal(acc)}
                      aria-label={`编辑 ${acc.name}`}
                    >
                      <IconEdit size={15} />
                    </button>
                    <button
                      type="button"
                      className="tg-icon-btn"
                      onClick={() => void handleDeleteAccommodation(acc.id)}
                      aria-label={`删除 ${acc.name}`}
                      data-testid={`delete-accommodation-${acc.id}`}
                    >
                      <IconTrash size={15} />
                    </button>
                  </div>
                </div>

                <div className="tg-detail-info-grid" style={{ margin: 0 }}>
                  <div className="tg-info-cell">
                    <span className="tg-info-label">入住</span>
                    <span className="tg-info-value">
                      {acc.checkInDate} {acc.checkInTime ?? ''}
                    </span>
                  </div>
                  <div className="tg-info-cell">
                    <span className="tg-info-label">退房</span>
                    <span className="tg-info-value">
                      {acc.checkOutDate} {acc.checkOutTime ?? ''}
                    </span>
                  </div>
                  <div className="tg-info-cell" style={{ gridColumn: '1 / -1' }}>
                    <span className="tg-info-label">地址</span>
                    <span className="tg-info-value">{acc.address}</span>
                  </div>
                </div>

                <div className="tg-ref-row">
                  {acc.bookingReference && (
                    <button
                      type="button"
                      className="tg-btn tg-btn-sm tg-btn-soft"
                      onClick={() => void handleCopy(acc.bookingReference!, '预订确认号')}
                    >
                      <IconCopy size={13} />
                      预订号：{acc.bookingReference}
                    </button>
                  )}
                  {acc.contactPhone && (
                    <button
                      type="button"
                      className="tg-btn tg-btn-sm"
                      onClick={() => void handleCopy(acc.contactPhone!, '联系电话')}
                    >
                      电话：{acc.contactPhone}
                    </button>
                  )}
                </div>

                {acc.notes && <p className="tg-stop-note">{acc.notes}</p>}

                <div className="tg-card-actions">
                  {navUrl && (
                    <a
                      href={navUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="tg-btn tg-btn-sm tg-btn-primary"
                    >
                      <IconNavigation size={14} />
                      Google Maps 导航
                    </a>
                  )}
                  <button
                    type="button"
                    className="tg-btn tg-btn-sm"
                    onClick={() =>
                      void handleCopy(buildCopyTextForAccommodation(acc), '酒店完整信息')
                    }
                  >
                    <IconCopy size={14} />
                    复制酒店信息
                  </button>
                </div>
              </article>
            );
          })
        )}
      </section>

      {/* Transports */}
      <section aria-label="交通班次">
        <div className="tg-section-header">
          <h2 className="tg-section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <IconTrain size={20} />
            交通班次（{trip.guide.transports.length}）
          </h2>
          <button
            type="button"
            className="tg-btn tg-btn-sm tg-btn-primary"
            onClick={() => setTrModal('new')}
            data-testid="add-transport-btn"
          >
            <IconPlus size={15} />
            新增交通
          </button>
        </div>

        {trip.guide.transports.length === 0 ? (
          <div className="tg-empty-state">
            <p className="tg-subtitle">还没有录入航班或火车信息。</p>
          </div>
        ) : (
          trip.guide.transports.map((tr) => {
            const depPlace = tr.departurePlaceId ? placesById.get(tr.departurePlaceId) : undefined;
            const arrPlace = tr.arrivalPlaceId ? placesById.get(tr.arrivalPlaceId) : undefined;
            const depNavUrl = buildGoogleMapsUrl({
              coordinates: depPlace?.coordinates,
              address: depPlace?.address,
              name: tr.departurePlace
            });
            const arrNavUrl = buildGoogleMapsUrl({
              coordinates: arrPlace?.coordinates,
              address: arrPlace?.address,
              name: tr.arrivalPlace
            });

            return (
              <article
                key={tr.id}
                className="tg-card tg-logistics-card"
                data-testid={`transport-card-${tr.id}`}
              >
                <div className="tg-logistics-header">
                  <div>
                    <div className="tg-stop-meta">
                      <span className="tg-badge tg-badge-accent">
                        {TRANSPORT_MODE_LABELS[tr.mode]}
                      </span>
                      {tr.serviceNumber && (
                        <span className="tg-badge tg-badge-mono">{tr.serviceNumber}</span>
                      )}
                      {tr.carrier && <span className="tg-badge">{tr.carrier}</span>}
                    </div>
                    <h3 className="tg-stop-title">{tr.title}</h3>
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="tg-icon-btn"
                      onClick={() => setTrModal(tr)}
                      aria-label={`编辑 ${tr.title}`}
                    >
                      <IconEdit size={15} />
                    </button>
                    <button
                      type="button"
                      className="tg-icon-btn"
                      onClick={() => void handleDeleteTransport(tr.id)}
                      aria-label={`删除 ${tr.title}`}
                      data-testid={`delete-transport-${tr.id}`}
                    >
                      <IconTrash size={15} />
                    </button>
                  </div>
                </div>

                <div className="tg-route-line">
                  <div className="tg-route-node">
                    <span className="tg-route-time">{formatWallClockTime(tr.departureTime)}</span>
                    <span className="tg-route-date">
                      {formatWallClockDateTime(tr.departureTime).split(' ')[0]}
                    </span>
                    <span className="tg-route-place">{tr.departurePlace}</span>
                  </div>
                  <div className="tg-route-connector" aria-hidden="true">
                    <IconArrowRight size={20} />
                  </div>
                  <div className="tg-route-node tg-route-node-end">
                    <span className="tg-route-time">{formatWallClockTime(tr.arrivalTime)}</span>
                    <span className="tg-route-date">
                      {formatWallClockDateTime(tr.arrivalTime).split(' ')[0]}
                    </span>
                    <span className="tg-route-place">{tr.arrivalPlace}</span>
                  </div>
                </div>

                <div className="tg-ref-row">
                  {tr.bookingReference && (
                    <button
                      type="button"
                      className="tg-btn tg-btn-sm tg-btn-soft"
                      onClick={() => void handleCopy(tr.bookingReference!, '预订号 / PNR')}
                    >
                      <IconCopy size={13} />
                      PNR：{tr.bookingReference}
                    </button>
                  )}
                  {tr.seatInfo && <span className="tg-badge">座位：{tr.seatInfo}</span>}
                  {tr.terminalOrPlatform && (
                    <span className="tg-badge">{tr.terminalOrPlatform}</span>
                  )}
                </div>

                {tr.notes && <p className="tg-stop-note">{tr.notes}</p>}

                <div className="tg-card-actions">
                  {depNavUrl && (
                    <a
                      href={depNavUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="tg-btn tg-btn-sm tg-btn-primary"
                    >
                      <IconNavigation size={14} />
                      导航至出发站
                    </a>
                  )}
                  {arrNavUrl && (
                    <a
                      href={arrNavUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="tg-btn tg-btn-sm"
                    >
                      <IconNavigation size={14} />
                      到达站
                    </a>
                  )}
                  <button
                    type="button"
                    className="tg-btn tg-btn-sm tg-btn-ghost"
                    onClick={() =>
                      void handleCopy(buildCopyTextForTransport(tr), '交通班次信息')
                    }
                  >
                    <IconCopy size={14} />
                    复制班次
                  </button>
                </div>
              </article>
            );
          })
        )}
      </section>

      {accModal && (
        <AccommodationFormModal
          initial={accModal === 'new' ? undefined : accModal}
          defaultCheckInDate={trip.meta.startDate}
          cities={cities}
          defaultCityId={activeCityId}
          onSave={async (item) => {
            await onSaveAccommodation(item);
            setAccModal(null);
            onToast(accModal === 'new' ? '已新增酒店住宿' : '已保存住宿修改');
          }}
          onClose={() => setAccModal(null)}
        />
      )}

      {trModal && (
        <TransportFormModal
          initial={trModal === 'new' ? undefined : trModal}
          defaultDate={trip.meta.startDate}
          onSave={async (item) => {
            await onSaveTransport(item);
            setTrModal(null);
            onToast(trModal === 'new' ? '已新增交通班次' : '已保存交通修改');
          }}
          onClose={() => setTrModal(null)}
        />
      )}
    </div>
  );
}
