import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  PackageError,
  computeTripStorageStats,
  exportTripToZip,
  importGuideOrBackupPackage,
  importMemoryIntoTrip,
  parseUploadedPackage,
  triggerBlobDownload
} from '../../services/packager/index.ts';
import type {
  ImportConflictMode,
  ParsedPackage,
  TripStorageStats
} from '../../services/packager/index.ts';
import type { SyncAdapter, TripStorage } from '../../storage/index.ts';
import type { TripArchive } from '../../types/index.ts';
import { formatByteSize } from '../../utils/index.ts';
import {
  IconArrowLeft,
  IconCheck,
  IconCloud,
  IconCopy,
  IconDownload,
  IconSparkles,
  IconUpload
} from '../common/Icons.tsx';
import { Modal } from '../common/Modal.tsx';
import { AgentSpecPanel } from './AgentSpecPanel.tsx';
import type { AgentSpecTab } from './AgentSpecPanel.tsx';
import { CloudSyncPanel } from './CloudSyncPanel.tsx';

export type TransferModalInitialView = 'main' | 'spec-guide' | 'spec-memory' | 'sync';

export interface TransferModalProps {
  activeTrip: TripArchive;
  trips: readonly TripArchive[];
  storage: TripStorage;
  syncAdapter: SyncAdapter;
  initialView?: TransferModalInitialView;
  onTripImported: (trip: TripArchive, message: string) => Promise<void>;
  onMemoryMerged: (trip: TripArchive, message: string) => Promise<void>;
  onTripsSynced?: () => Promise<void>;
  onOpenMemoryTab?: () => void;
  onToast: (message: string) => void;
  onClose: () => void;
}

interface FeedbackState {
  kind: 'ok' | 'error';
  message: string;
}

/**
 * Unified Transfer Hub modal (`导入导览包 / 备份`、`导出双友好旅行包`、`导回 Agent 整理回忆`、
 * `复制给 Agent 的生成规范` & reserved `SyncAdapter` status slot).
 */
export function TransferModal({
  activeTrip,
  trips,
  storage,
  syncAdapter,
  initialView = 'main',
  onTripImported,
  onMemoryMerged,
  onTripsSynced,
  onOpenMemoryTab,
  onToast,
  onClose
}: TransferModalProps) {
  const [view, setView] = useState<'main' | 'spec' | 'sync'>(
    initialView === 'sync' ? 'sync' : initialView === 'main' ? 'main' : 'spec'
  );
  const [specTab, setSpecTab] = useState<AgentSpecTab>(
    initialView === 'spec-memory' ? 'memory' : 'guide'
  );
  const [stats, setStats] = useState<TripStorageStats | null>(null);
  const [busyAction, setBusyAction] = useState<'export' | 'import' | 'memory' | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [pendingImport, setPendingImport] = useState<{
    parsed: ParsedPackage;
    existingTitle: string;
    targetTripId: string;
  } | null>(null);

  const importInputRef = useRef<HTMLInputElement | null>(null);
  const memoryInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    void computeTripStorageStats(activeTrip, storage).then((result) => {
      if (!cancelled) setStats(result);
    });
    return () => {
      cancelled = true;
    };
  }, [activeTrip, storage]);

  async function handleExportZip() {
    setBusyAction('export');
    setFeedback(null);
    setPendingImport(null);
    try {
      const result = await exportTripToZip(activeTrip, storage);
      triggerBlobDownload(result.blob, result.fileName);
      const sizeText = formatByteSize(result.stats.totalBytes);
      const missingNote =
        result.stats.missingMediaIds.length > 0
          ? `（提示：有 ${result.stats.missingMediaIds.length} 份媒体未在本机找到原文件）`
          : '';
      const msg = `已导出「${result.fileName}」（${sizeText}）：含 ${result.stats.photoCount} 张照片、${result.stats.audioCount} 段语音、${result.stats.assetCount} 份配图及 AGENT_DIGEST.md${missingNote}`;
      setFeedback({ kind: 'ok', message: msg });
      onToast('已生成双友好旅行包 ZIP');
    } catch (err) {
      const msg =
        err instanceof PackageError
          ? err.message
          : `导出失败：${err instanceof Error ? err.message : '未知错误'}`;
      setFeedback({ kind: 'error', message: msg });
    } finally {
      setBusyAction(null);
    }
  }

  async function executeTripImport(parsed: ParsedPackage, mode: ImportConflictMode) {
    setBusyAction('import');
    setFeedback(null);
    try {
      const result = await importGuideOrBackupPackage(parsed, storage, { mode });
      const parts = [
        `${result.trip.guide.days.length} 天日程`,
        `${result.trip.guide.places.length} 个地点`
      ];
      if (result.restoredPhotoCount > 0) parts.push(`${result.restoredPhotoCount} 张照片`);
      if (result.restoredAudioCount > 0) parts.push(`${result.restoredAudioCount} 段语音`);
      if (result.restoredAssetCount > 0) parts.push(`${result.restoredAssetCount} 份离线配图`);

      const prefix = result.replacedExisting
        ? `已覆盖更新「${result.trip.meta.title}」`
        : result.importedAsNewCopy
          ? `已作为新行程导入「${result.trip.meta.title}」`
          : `已导入「${result.trip.meta.title}」`;
      const missingNote =
        result.missingMediaIds.length > 0
          ? `（有 ${result.missingMediaIds.length} 份媒体文件未在包内找到）`
          : '';
      const msg = `${prefix}（${parts.join('、')}）${missingNote}`;

      setPendingImport(null);
      setFeedback({ kind: 'ok', message: msg });
      await onTripImported(result.trip, msg);
    } catch (err) {
      const msg =
        err instanceof PackageError
          ? err.message
          : `导入失败：${err instanceof Error ? err.message : '未知错误'}`;
      setFeedback({ kind: 'error', message: msg });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleImportFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBusyAction('import');
    setFeedback(null);
    setPendingImport(null);
    try {
      const parsed = await parseUploadedPackage(file, file.name, file.type);
      if (parsed.kind === 'memory-import') {
        throw new PackageError(
          'WRONG_KIND_FOR_ACTION',
          '检测到这是事后整理回忆包（memory-import），请改用下方「导回 Agent 整理回忆」入口以非破坏性合并到当前行程。'
        );
      }

      const incomingId =
        parsed.kind === 'trip-export' ? parsed.document.trip.meta.id : parsed.document.meta.id;
      const existing = trips.find((t) => t.meta.id === incomingId);
      if (existing) {
        setPendingImport({
          parsed,
          existingTitle: existing.meta.title,
          targetTripId: existing.meta.id
        });
        setBusyAction(null);
        return;
      }

      await executeTripImport(parsed, 'new');
    } catch (err) {
      const msg =
        err instanceof PackageError
          ? err.message
          : `读取导入包失败：${err instanceof Error ? err.message : '未知错误'}`;
      setFeedback({ kind: 'error', message: msg });
      setBusyAction(null);
    }
  }

  async function handleMemoryFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBusyAction('memory');
    setFeedback(null);
    setPendingImport(null);
    try {
      const parsed = await parseUploadedPackage(file, file.name, file.type);
      const result = await importMemoryIntoTrip(parsed, activeTrip, storage);
      const actionLabel = result.updatedExistingMemory ? '已更新精编回忆版本' : '已导回精编回忆';
      const chapterCount = result.trip.memory?.sections.length ?? 0;
      const assetNote =
        result.restoredAssetCount > 0 ? `，附带 ${result.restoredAssetCount} 张新插图` : '';
      const msg = `${actionLabel}「${result.trip.memory?.title ?? ''}」（共 ${chapterCount} 章${assetNote}），所有原始导览、随笔、照片与录音均已完整保留。`;
      setFeedback({ kind: 'ok', message: msg });
      await onMemoryMerged(result.trip, msg);
    } catch (err) {
      const msg =
        err instanceof PackageError
          ? err.message
          : `导回回忆包失败：${err instanceof Error ? err.message : '未知错误'}`;
      setFeedback({ kind: 'error', message: msg });
    } finally {
      setBusyAction(null);
    }
  }

  const totalSizeLabel = stats ? formatByteSize(stats.totalBytes) || '0 B' : '计算中…';

  return (
    <Modal
      title={
        view === 'spec'
          ? '复制给 Agent 的生成规范'
          : view === 'sync'
            ? 'Google Drive 云同步'
            : '旅行包导入与导出'
      }
      onClose={onClose}
      testId="import-export-modal"
    >
      {view === 'spec' ? (
        <div className="tg-transfer-stack">
          <div>
            <button
              type="button"
              className="tg-btn tg-btn-ghost tg-btn-sm"
              onClick={() => setView('main')}
              data-testid="spec-back-btn"
            >
              <IconArrowLeft size={15} />
              <span>返回导入导出</span>
            </button>
          </div>
          <AgentSpecPanel
            initialTab={specTab}
            tripId={activeTrip.meta.id}
            onToast={onToast}
          />
        </div>
      ) : (
        <div className="tg-transfer-stack">
          <div className="tg-spec-tabs" role="tablist" aria-label="导入导出与云同步切换">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'main'}
              className="tg-spec-tab-btn"
              onClick={() => setView('main')}
              data-testid="transfer-tab-local"
            >
              本地导入导出
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'sync'}
              className="tg-spec-tab-btn"
              onClick={() => setView('sync')}
              data-testid="transfer-tab-sync"
            >
              Google Drive 云同步
            </button>
          </div>

          {view === 'sync' ? (
            <CloudSyncPanel
              trips={trips}
              syncAdapter={syncAdapter}
              onTripsSynced={async () => {
                await onTripsSynced?.();
              }}
              onToast={onToast}
            />
          ) : (
            <>
          {/* Hidden file pickers */}
          <input
            ref={importInputRef}
            type="file"
            accept=".zip,.json,application/zip,application/json"
            onChange={(e) => void handleImportFileChange(e)}
            style={{ display: 'none' }}
            data-testid="import-package-input"
          />
          <input
            ref={memoryInputRef}
            type="file"
            accept=".zip,.json,application/zip,application/json"
            onChange={(e) => void handleMemoryFileChange(e)}
            style={{ display: 'none' }}
            data-testid="import-memory-input"
          />

          {/* Local data footprint & backup reminder */}
          <section className="tg-transfer-stats" aria-label="本地数据体量" data-testid="transfer-storage-stats">
            <div className="tg-transfer-stats-row">
              <span className="tg-badge tg-badge-accent">当前：{activeTrip.meta.title}</span>
              <span className="tg-badge">{stats ? `${stats.entryCount} 条随笔` : '—'}</span>
              <span className="tg-badge">{stats ? `${stats.photoCount} 张照片` : '—'}</span>
              <span className="tg-badge">{stats ? `${stats.audioCount} 段语音` : '—'}</span>
              <span className="tg-badge tg-badge-mono">本地媒体 {totalSizeLabel}</span>
            </div>
            <p className="tg-transfer-reminder">
              数据全量保存在本机浏览器 IndexedDB 中。建议在旅途告一段落或清理浏览器数据前，定期导出 ZIP 旅行包留档备份。
            </p>
          </section>

          {feedback && (
            <p
              className={`tg-transfer-feedback ${
                feedback.kind === 'ok' ? 'tg-transfer-feedback-ok' : 'tg-transfer-feedback-error'
              }`}
              role={feedback.kind === 'error' ? 'alert' : 'status'}
              data-testid="transfer-feedback"
            >
              {feedback.message}
            </p>
          )}

          {pendingImport && (
            <div className="tg-transfer-conflict-box" data-testid="import-conflict-dialog">
              <p className="tg-transfer-conflict-title">
                检测到本机已存在同 ID 行程「{pendingImport.existingTitle}」
              </p>
              <p className="tg-transfer-card-desc">
                你可以作为独立新行程导入（自动隔离媒体 ID，不影响现有行程），或直接覆盖更新既有行程。
              </p>
              <div className="tg-transfer-card-actions">
                <button
                  type="button"
                  className="tg-btn tg-btn-primary tg-btn-sm"
                  disabled={busyAction !== null}
                  onClick={() => void executeTripImport(pendingImport.parsed, 'new')}
                  data-testid="import-conflict-new-btn"
                >
                  作为新行程导入
                </button>
                <button
                  type="button"
                  className="tg-btn tg-btn-danger tg-btn-sm"
                  disabled={busyAction !== null}
                  onClick={() => void executeTripImport(pendingImport.parsed, 'overwrite')}
                  data-testid="import-conflict-overwrite-btn"
                >
                  覆盖更新既有行程
                </button>
                <button
                  type="button"
                  className="tg-btn tg-btn-ghost tg-btn-sm"
                  onClick={() => setPendingImport(null)}
                >
                  取消
                </button>
              </div>
            </div>
          )}

          {/* Action 1: Export dual-friendly ZIP */}
          <section className="tg-transfer-card" aria-label="导出双友好旅行包">
            <div className="tg-transfer-card-head">
              <IconDownload size={18} />
              <h3 className="tg-transfer-card-title">导出旅行包（备份与 Agent 整理）</h3>
            </div>
            <p className="tg-transfer-card-desc">
              一键生成自包含 ZIP：含无损可再导入的 <code>trip.json</code>、按时间线与地点整理的{' '}
              <code>AGENT_DIGEST.md</code>、归类命名的 <code>photos/</code> 与 <code>audio/</code>，以及{' '}
              <code>HOW_TO_CURATE_MEMORY.md</code> 整理说明。
            </p>
            <div className="tg-transfer-card-actions">
              <button
                type="button"
                className="tg-btn tg-btn-primary"
                disabled={busyAction !== null}
                onClick={() => void handleExportZip()}
                data-testid="export-trip-zip-btn"
              >
                <IconDownload size={16} />
                <span>{busyAction === 'export' ? '正在打包…' : '导出旅行包 (ZIP)'}</span>
              </button>
            </div>
          </section>

          {/* Action 2: Import guide package or full backup */}
          <section className="tg-transfer-card" aria-label="导入导览包或备份">
            <div className="tg-transfer-card-head">
              <IconUpload size={18} />
              <h3 className="tg-transfer-card-title">导入导览包 / 备份</h3>
            </div>
            <p className="tg-transfer-card-desc">
              支持 <code>guide-package</code>（行前导览包）与 <code>trip-export</code>（完整备份），接受 ZIP 压缩包或纯 JSON 文件，自动还原多城市结构、主题覆写、手绘底图与离线照片/语音。
            </p>
            <div className="tg-transfer-card-actions">
              <button
                type="button"
                className="tg-btn"
                disabled={busyAction !== null}
                onClick={() => importInputRef.current?.click()}
                data-testid="import-package-btn"
              >
                <IconUpload size={16} />
                <span>{busyAction === 'import' ? '正在解析导入…' : '选择导览包 / 备份'}</span>
              </button>
            </div>
          </section>

          {/* Action 3: Non-destructive memory merge */}
          <section className="tg-transfer-card" aria-label="导回 Agent 整理回忆">
            <div className="tg-transfer-card-head">
              <IconSparkles size={18} />
              <h3 className="tg-transfer-card-title">导回 Agent 整理回忆</h3>
            </div>
            <p className="tg-transfer-card-desc">
              选择外部 Agent 产出的 <code>memory.json</code> 或回忆包 ZIP。采用<strong>非破坏性合并</strong>：绝不修改或删除原有导览、原始现场随笔、照片与原声录音，支持多次导回更新版本。
            </p>
            <div className="tg-transfer-card-actions">
              <button
                type="button"
                className="tg-btn tg-btn-soft"
                disabled={busyAction !== null}
                onClick={() => memoryInputRef.current?.click()}
                data-testid="import-memory-btn"
              >
                <IconSparkles size={16} />
                <span>{busyAction === 'memory' ? '正在校验合并…' : '导回回忆包 (ZIP/JSON)'}</span>
              </button>
              {activeTrip.memory && onOpenMemoryTab && (
                <button
                  type="button"
                  className="tg-btn tg-btn-ghost tg-btn-sm"
                  onClick={() => {
                    onClose();
                    onOpenMemoryTab();
                  }}
                >
                  <IconCheck size={14} />
                  <span>前往阅读回忆</span>
                </button>
              )}
            </div>
          </section>

          {/* Action 4: Copyable Agent spec drawer trigger */}
          <section className="tg-transfer-card" aria-label="Agent 生成规范">
            <div className="tg-transfer-card-head">
              <IconCopy size={18} />
              <h3 className="tg-transfer-card-title">复制给 Agent 的生成规范</h3>
            </div>
            <p className="tg-transfer-card-desc">
              直接复制与 <code>docs/package-spec.md</code> 同源的「行前导览包提示词」与「事后回忆整理提示词」，不绑定任何特定模型平台。
            </p>
            <div className="tg-transfer-card-actions">
              <button
                type="button"
                className="tg-btn tg-btn-sm"
                onClick={() => {
                  setSpecTab('guide');
                  setView('spec');
                }}
                data-testid="open-spec-guide-btn"
              >
                行前导览包规范
              </button>
              <button
                type="button"
                className="tg-btn tg-btn-sm"
                onClick={() => {
                  setSpecTab('memory');
                  setView('spec');
                }}
                data-testid="open-spec-memory-btn"
              >
                事后回忆包规范
              </button>
            </div>
          </section>

          {/* Cloud Sync Adapter Status Slot */}
          <button
            type="button"
            className="tg-sync-slot tg-sync-slot-btn"
            onClick={() => setView('sync')}
            aria-label="打开 Google Drive 云同步面板"
            data-testid="cloud-sync-slot"
          >
            <div className="tg-sync-slot-head">
              <h4 className="tg-sync-slot-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <IconCloud size={14} />
                <span>云同步：{syncAdapter.displayName}</span>
              </h4>
              <span className="tg-badge tg-badge-mono">{syncAdapter.provider}</span>
            </div>
            <p className="tg-sync-slot-desc">
              基于 <code>SyncAdapter</code> 接口的纯前端直连手动同步：点击进入管理 Google Drive 备份、版本差异对比与多端恢复。
            </p>
          </button>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
