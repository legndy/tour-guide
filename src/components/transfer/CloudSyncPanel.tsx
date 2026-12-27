import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BACKUP_FOLDER_NAME,
  GoogleDriveSyncAdapter,
  getBatchPullCandidates,
  getBatchUploadCandidates,
  getSyncStateLabel,
  isAbortError,
  mapSyncErrorToMessage,
  validateGoogleClientId
} from '../../services/sync/index.ts';
import type { TripSyncRow, TripSyncState } from '../../services/sync/index.ts';
import {
  checkPersistentStorageStatus,
  getStorageQuotaEstimate,
  requestPersistentStorage
} from '../../storage/index.ts';
import type {
  PersistentStorageResult,
  StorageQuotaEstimate,
  SyncAdapter,
  SyncTransferProgress
} from '../../storage/index.ts';
import type { TripArchive } from '../../types/index.ts';
import { formatByteSize } from '../../utils/index.ts';
import {
  IconAlertTriangle,
  IconCheck,
  IconCloud,
  IconDownload,
  IconRefresh,
  IconUpload,
  IconWifiOff
} from '../common/Icons.tsx';

export interface CloudSyncPanelProps {
  trips: readonly TripArchive[];
  syncAdapter: SyncAdapter;
  onTripsSynced: () => Promise<void>;
  onToast: (message: string) => void;
}

interface FeedbackState {
  kind: 'ok' | 'error' | 'info';
  message: string;
}

function formatShortTime(iso?: string): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 16).replace('T', ' ');
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

function maskClientId(clientId: string): string {
  if (clientId.length <= 36) return clientId;
  return `${clientId.slice(0, 12)}…${clientId.slice(-28)}`;
}

function getPhaseLabel(phase: SyncTransferProgress['phase']): string {
  switch (phase) {
    case 'packing':
      return '正在打包 ZIP…';
    case 'uploading':
      return '正在上传…';
    case 'downloading':
      return '正在下载…';
    case 'importing':
      return '正在校验并导入…';
  }
}

function getStateBadgeClass(state: TripSyncState): string {
  switch (state) {
    case 'synced':
      return 'tg-sync-state-badge tg-sync-state-synced';
    case 'conflict':
      return 'tg-sync-state-badge tg-sync-state-conflict';
    case 'local-only':
    case 'local-newer':
      return 'tg-sync-state-badge tg-sync-state-local';
    case 'cloud-only':
    case 'cloud-newer':
      return 'tg-sync-state-badge tg-sync-state-cloud';
  }
}

export function CloudSyncPanel({
  trips,
  syncAdapter,
  onTripsSynced,
  onToast
}: CloudSyncPanelProps) {
  const driveAdapter =
    syncAdapter instanceof GoogleDriveSyncAdapter ? syncAdapter : null;

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  );
  const [clientIdInfo, setClientIdInfo] = useState(() =>
    driveAdapter ? driveAdapter.getClientIdInfo() : { clientId: '', source: 'none' as const }
  );
  const [editingClientId, setEditingClientId] = useState<boolean>(
    () => !driveAdapter?.getClientIdInfo().clientId
  );
  const [clientIdInput, setClientIdInput] = useState<string>(
    () => driveAdapter?.getClientIdInfo().clientId ?? ''
  );
  const [clientIdError, setClientIdError] = useState<string | null>(null);

  const [isConnected, setIsConnected] = useState<boolean>(() =>
    driveAdapter ? driveAdapter.isAuthenticated() : false
  );
  const [connecting, setConnecting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [rows, setRows] = useState<TripSyncRow[]>([]);
  const [activeTransfer, setActiveTransfer] = useState<SyncTransferProgress | null>(null);
  const [batchLabel, setBatchLabel] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [preloadWarning, setPreloadWarning] = useState<string | null>(null);

  const [persistStatus, setPersistStatus] = useState<PersistentStorageResult | null>(null);
  const [quotaEstimate, setQuotaEstimate] = useState<StorageQuotaEstimate | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([checkPersistentStorageStatus(), getStorageQuotaEstimate()]).then(
      ([persist, quota]) => {
        if (cancelled) return;
        setPersistStatus(persist);
        setQuotaEstimate(quota);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [trips]);

  const reloadRows = useCallback(async () => {
    if (!driveAdapter) return;
    const nextRows = await driveAdapter.listSyncRows();
    if (mountedRef.current) {
      setRows(nextRows);
      setIsConnected(driveAdapter.isAuthenticated());
    }
  }, [driveAdapter]);

  useEffect(() => {
    void reloadRows();
  }, [reloadRows, trips]);

  // Preload GIS script lazily when online so clicking "连接 Google Drive" runs synchronously.
  useEffect(() => {
    if (!driveAdapter || !isOnline || !clientIdInfo.clientId) {
      setPreloadWarning(null);
      return;
    }
    let cancelled = false;
    void driveAdapter.preloadScript().then(
      () => {
        if (!cancelled) setPreloadWarning(null);
      },
      (err) => {
        if (!cancelled) setPreloadWarning(mapSyncErrorToMessage(err));
      }
    );
    return () => {
      cancelled = true;
    };
  }, [driveAdapter, isOnline, clientIdInfo.clientId]);

  const batchUploadCandidates = useMemo(() => getBatchUploadCandidates(rows), [rows]);
  const batchPullCandidates = useMemo(() => getBatchPullCandidates(rows), [rows]);
  const conflictCount = useMemo(
    () => rows.filter((r) => r.state === 'conflict').length,
    [rows]
  );

  const isBusy = connecting || refreshing || activeTransfer !== null || batchLabel !== null;

  if (!driveAdapter) {
    return (
      <div className="tg-transfer-stack" data-testid="cloud-sync-unsupported">
        <section className="tg-transfer-card">
          <div className="tg-transfer-card-head">
            <IconCloud size={18} />
            <h3 className="tg-transfer-card-title">{syncAdapter.displayName}</h3>
          </div>
          <p className="tg-transfer-card-desc">
            当前同步适配器（<code>{syncAdapter.provider}</code>）未启用 Google Drive 手动同步界面。
          </p>
        </section>
      </div>
    );
  }

  const accountInfo = driveAdapter.getAccountInfo();

  async function handleRequestPersist() {
    const res = await requestPersistentStorage();
    setPersistStatus(res);
    if (res.persisted) {
      onToast('已开启浏览器持久存储保护');
    } else if (res.supported) {
      setFeedback({
        kind: 'info',
        message: '浏览器暂未授予永久存储标记（常见于桌面浏览器低频站点），建议仍定期备份 ZIP 到 Google Drive。'
      });
    }
  }

  function handleSaveClientId() {
    const check = validateGoogleClientId(clientIdInput);
    if (!check.ok) {
      setClientIdError(check.error ?? 'Client ID 格式不正确');
      return;
    }
    try {
      driveAdapter!.saveClientId(check.normalized);
      const updated = driveAdapter!.getClientIdInfo();
      setClientIdInfo(updated);
      setClientIdInput(updated.clientId);
      setClientIdError(null);
      setEditingClientId(false);
      setIsConnected(false);
      setFeedback({
        kind: 'ok',
        message: '已将 OAuth Client ID 仅保存到当前浏览器 localStorage，未上传到任何服务器。'
      });
      onToast('已保存 Google Client ID');
      void reloadRows();
    } catch (err) {
      setClientIdError(err instanceof Error ? err.message : '保存失败');
    }
  }

  function handleClearClientId() {
    driveAdapter!.clearClientId();
    const updated = driveAdapter!.getClientIdInfo();
    setClientIdInfo(updated);
    setClientIdInput(updated.clientId);
    setClientIdError(null);
    setEditingClientId(!updated.clientId);
    setIsConnected(false);
    setFeedback({
      kind: 'info',
      message: updated.source === 'env'
        ? '已清除本机覆写，恢复使用构建环境变量中的 Client ID。'
        : '已清除本机保存的 Google Client ID。'
    });
    void reloadRows();
  }

  async function handleConnect() {
    setConnecting(true);
    setFeedback(null);
    try {
      const result = await driveAdapter!.connect();
      if (!mountedRef.current) return;
      if (result.ok) {
        setPreloadWarning(null);
        await reloadRows();
        if (!mountedRef.current) return;
        setIsConnected(true);
        setConnecting(false);
        setFeedback({ kind: 'ok', message: result.message ?? '已连接 Google Drive' });
        onToast('已连接 Google Drive');
      } else {
        setIsConnected(false);
        setFeedback({ kind: 'error', message: result.message ?? '连接失败，请重试' });
      }
    } catch (err) {
      if (mountedRef.current) {
        setFeedback({ kind: 'error', message: mapSyncErrorToMessage(err) });
      }
    } finally {
      if (mountedRef.current) setConnecting(false);
    }
  }

  async function handleDisconnect() {
    abortControllerRef.current?.abort();
    await driveAdapter!.disconnect();
    if (!mountedRef.current) return;
    setIsConnected(false);
    setFeedback({ kind: 'info', message: '已断开 Google Drive 连接（本机行程与云端备份均保留）' });
    await reloadRows();
  }

  async function handleRefresh() {
    setRefreshing(true);
    setFeedback(null);
    try {
      await driveAdapter!.refreshRemoteManifest();
      await reloadRows();
      setFeedback({ kind: 'ok', message: '已刷新云端备份列表' });
    } catch (err) {
      if (mountedRef.current) {
        setIsConnected(driveAdapter!.isAuthenticated());
        setFeedback({ kind: 'error', message: mapSyncErrorToMessage(err) });
      }
    } finally {
      if (mountedRef.current) setRefreshing(false);
    }
  }

  function handleCancelTransfer() {
    abortControllerRef.current?.abort();
  }

  async function handleUploadSingle(row: TripSyncRow, forceOverwrite = false) {
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setFeedback(null);
    setActiveTransfer({
      tripId: row.tripId,
      phase: 'packing',
      loadedBytes: 0,
      totalBytes: 0,
      percent: 0
    });
    try {
      const uploaded = await driveAdapter!.uploadTrip(row.tripId, {
        forceOverwrite,
        signal: controller.signal,
        onProgress: (p) => {
          if (mountedRef.current) setActiveTransfer(p);
        }
      });
      await reloadRows();
      const sizeStr = uploaded.byteSize ? `（${formatByteSize(uploaded.byteSize)}）` : '';
      const msg = `已上传「${row.title}」到 ${BACKUP_FOLDER_NAME}${sizeStr}`;
      setFeedback({ kind: 'ok', message: msg });
      onToast(`已备份「${row.title}」`);
    } catch (err) {
      if (mountedRef.current) {
        setIsConnected(driveAdapter!.isAuthenticated());
        setFeedback({
          kind: isAbortError(err) ? 'info' : 'error',
          message: mapSyncErrorToMessage(err)
        });
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (mountedRef.current) setActiveTransfer(null);
    }
  }

  async function handleDownloadSingle(row: TripSyncRow, mode: 'overwrite' | 'new') {
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setFeedback(null);
    setActiveTransfer({
      tripId: row.tripId,
      phase: 'downloading',
      loadedBytes: 0,
      totalBytes: row.remoteEntry?.byteSize ?? 0,
      percent: 0
    });
    try {
      const result = await driveAdapter!.downloadTrip(row.tripId, {
        mode,
        signal: controller.signal,
        onProgress: (p) => {
          if (mountedRef.current) setActiveTransfer(p);
        }
      });
      await onTripsSynced();
      await reloadRows();
      const actionText = result.importedAsNewCopy
        ? `已将云端「${row.title}」另存为新副本「${result.trip.meta.title}」`
        : result.replacedExisting
          ? `已用云端版本覆盖本机「${row.title}」`
          : `已从云端拉取「${row.title}」`;
      setFeedback({ kind: 'ok', message: actionText });
      onToast(actionText);
    } catch (err) {
      if (mountedRef.current) {
        setIsConnected(driveAdapter!.isAuthenticated());
        setFeedback({
          kind: isAbortError(err) ? 'info' : 'error',
          message: mapSyncErrorToMessage(err)
        });
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (mountedRef.current) setActiveTransfer(null);
    }
  }

  async function handleBatchUpload() {
    if (batchUploadCandidates.length === 0) return;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setFeedback(null);
    let doneCount = 0;

    try {
      for (let i = 0; i < batchUploadCandidates.length; i += 1) {
        const row = batchUploadCandidates[i];
        if (controller.signal.aborted) break;
        setBatchLabel(`正在批量上传 (${i + 1}/${batchUploadCandidates.length})：${row.title}`);
        setActiveTransfer({
          tripId: row.tripId,
          phase: 'packing',
          loadedBytes: 0,
          totalBytes: 0,
          percent: 0
        });
        await driveAdapter!.uploadTrip(row.tripId, {
          signal: controller.signal,
          onProgress: (p) => {
            if (mountedRef.current) setActiveTransfer(p);
          }
        });
        doneCount += 1;
        await reloadRows();
      }
      const msg =
        doneCount === batchUploadCandidates.length
          ? `批量上传完成，共备份 ${doneCount} 项行程到 Google Drive`
          : `已停止批量上传（已完成 ${doneCount}/${batchUploadCandidates.length} 项）`;
      setFeedback({ kind: 'ok', message: msg });
      onToast(msg);
    } catch (err) {
      if (mountedRef.current) {
        setIsConnected(driveAdapter!.isAuthenticated());
        const detail = mapSyncErrorToMessage(err);
        setFeedback({
          kind: isAbortError(err) ? 'info' : 'error',
          message:
            doneCount > 0
              ? `${detail}（已完成前 ${doneCount} 项，账本已保存，可重试续传）`
              : detail
        });
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (mountedRef.current) {
        setActiveTransfer(null);
        setBatchLabel(null);
      }
    }
  }

  async function handleBatchPull() {
    if (batchPullCandidates.length === 0) return;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setFeedback(null);
    let doneCount = 0;

    try {
      for (let i = 0; i < batchPullCandidates.length; i += 1) {
        const row = batchPullCandidates[i];
        if (controller.signal.aborted) break;
        setBatchLabel(`正在批量拉取 (${i + 1}/${batchPullCandidates.length})：${row.title}`);
        setActiveTransfer({
          tripId: row.tripId,
          phase: 'downloading',
          loadedBytes: 0,
          totalBytes: row.remoteEntry?.byteSize ?? 0,
          percent: 0
        });
        await driveAdapter!.downloadTrip(row.tripId, {
          mode: 'new',
          signal: controller.signal,
          onProgress: (p) => {
            if (mountedRef.current) setActiveTransfer(p);
          }
        });
        doneCount += 1;
        await onTripsSynced();
        await reloadRows();
      }
      const msg =
        doneCount === batchPullCandidates.length
          ? `批量拉取完成，已恢复 ${doneCount} 项云端行程`
          : `已停止批量拉取（已完成 ${doneCount}/${batchPullCandidates.length} 项）`;
      setFeedback({ kind: 'ok', message: msg });
      onToast(msg);
    } catch (err) {
      if (mountedRef.current) {
        setIsConnected(driveAdapter!.isAuthenticated());
        const detail = mapSyncErrorToMessage(err);
        setFeedback({
          kind: isAbortError(err) ? 'info' : 'error',
          message:
            doneCount > 0
              ? `${detail}（已完成前 ${doneCount} 项，可继续拉取剩余行程）`
              : detail
        });
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (mountedRef.current) {
        setActiveTransfer(null);
        setBatchLabel(null);
      }
    }
  }

  return (
    <div className="tg-transfer-stack" data-testid="cloud-sync-panel">
      {/* Offline banner */}
      {!isOnline && (
        <div className="tg-sync-offline-banner" role="status" data-testid="sync-offline-banner">
          <IconWifiOff size={16} />
          <span>当前处于离线状态。本机行程、照片与语音仍可正常阅读与编辑，联网后再连接 Google Drive。</span>
        </div>
      )}

      {/* Local Persistent Storage badge */}
      <section className="tg-transfer-stats" aria-label="本机存储保护状态" data-testid="sync-persistence-bar">
        <div className="tg-transfer-stats-row">
          <span className="tg-badge">
            持久存储保护：
            {persistStatus?.persisted
              ? '已开启'
              : persistStatus?.supported
                ? '未开启'
                : '浏览器不支持'}
          </span>
          {quotaEstimate && (
            <span className="tg-badge tg-badge-mono">
              本机占用 {formatByteSize(quotaEstimate.usageBytes) || '0 B'}
            </span>
          )}
          {persistStatus?.supported && !persistStatus.persisted && (
            <button
              type="button"
              className="tg-btn tg-btn-ghost tg-btn-sm"
              onClick={() => void handleRequestPersist()}
              data-testid="request-persist-btn"
            >
              申请持久保护
            </button>
          )}
        </div>
        <p className="tg-transfer-reminder">
          安全策略：本机删除行程<strong>不会</strong>删除 Google Drive 里的云端 ZIP 备份；仅使用最小权限{' '}
          <code>drive.file</code>，无法访问你网盘里的其他文件。
        </p>
      </section>

      {/* Client ID configuration card (privacy-first local paste) */}
      <section className="tg-transfer-card" aria-label="Google OAuth Client ID 配置" data-testid="sync-client-id-card">
        <div className="tg-sync-slot-head">
          <div className="tg-transfer-card-head">
            <IconCloud size={18} />
            <h3 className="tg-transfer-card-title">OAuth Client ID 配置</h3>
          </div>
          {clientIdInfo.source !== 'none' && (
            <span className="tg-badge tg-badge-mono">
              {clientIdInfo.source === 'local' ? '仅存本机浏览器' : '构建环境变量'}
            </span>
          )}
        </div>

        {!editingClientId && clientIdInfo.clientId ? (
          <div className="tg-sync-client-summary">
            <code className="tg-sync-client-code" data-testid="sync-client-id-value">
              {maskClientId(clientIdInfo.clientId)}
            </code>
            <div className="tg-transfer-card-actions" style={{ paddingTop: 0 }}>
              <button
                type="button"
                className="tg-btn tg-btn-ghost tg-btn-sm"
                disabled={isBusy}
                onClick={() => {
                  setClientIdInput(clientIdInfo.clientId);
                  setClientIdError(null);
                  setEditingClientId(true);
                }}
                data-testid="sync-edit-client-id-btn"
              >
                修改
              </button>
              {clientIdInfo.source === 'local' && (
                <button
                  type="button"
                  className="tg-btn tg-btn-ghost tg-btn-sm"
                  disabled={isBusy}
                  onClick={handleClearClientId}
                  data-testid="sync-clear-client-id-btn"
                >
                  清除
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="tg-sync-client-editor">
            <p className="tg-transfer-card-desc">
              隐私优先：推荐直接粘贴你自己的 Google OAuth 2.0 Web Client ID（仅保存于当前浏览器{' '}
              <code>localStorage</code>，公开仓库与部署包不含任何个人 Client ID）。
            </p>
            <input
              type="text"
              className="tg-sync-input"
              placeholder="例如：1234567890-abcdef.apps.googleusercontent.com"
              value={clientIdInput}
              onChange={(e) => {
                setClientIdInput(e.target.value);
                if (clientIdError) setClientIdError(null);
              }}
              autoComplete="off"
              spellCheck={false}
              aria-label="Google OAuth Web Client ID"
              data-testid="sync-client-id-input"
            />
            {clientIdError && (
              <p className="tg-sync-inline-error" role="alert" data-testid="sync-client-id-error">
                {clientIdError}
              </p>
            )}
            <div className="tg-transfer-card-actions">
              <button
                type="button"
                className="tg-btn tg-btn-primary tg-btn-sm"
                onClick={handleSaveClientId}
                data-testid="sync-save-client-id-btn"
              >
                保存 Client ID
              </button>
              {clientIdInfo.clientId && (
                <button
                  type="button"
                  className="tg-btn tg-btn-ghost tg-btn-sm"
                  onClick={() => {
                    setClientIdInput(clientIdInfo.clientId);
                    setClientIdError(null);
                    setEditingClientId(false);
                  }}
                >
                  取消
                </button>
              )}
            </div>
            <details className="tg-sync-guide-details">
              <summary>如何免费获取自己的 Client ID？（5 分钟一次性配置）</summary>
              <ol className="tg-sync-guide-list">
                <li>在 Google Cloud Console 创建项目并启用 <strong>Google Drive API</strong>。</li>
                <li>配置 OAuth Consent Screen：选 <strong>External</strong>、保持 <strong>Testing</strong> 状态，仅添加你自己的邮箱为 Test User。</li>
                <li>在 Data Access 中仅勾选 <code>.../auth/drive.file</code> 最小权限。</li>
                <li>创建 OAuth Client ID（类型选 <strong>Web application</strong>），添加当前站点域名到 Authorized JavaScript origins。</li>
                <li>复制生成的 <code>*.apps.googleusercontent.com</code> 粘贴到上方保存即可（详见 <code>docs/google-drive-sync-setup.md</code>）。</li>
              </ol>
            </details>
          </div>
        )}
      </section>

      {/* Connection card */}
      <section className="tg-transfer-card" aria-label="Google Drive 连接状态" data-testid="sync-connection-card">
        {isConnected ? (
          <>
            <div className="tg-sync-slot-head">
              <div className="tg-transfer-card-head">
                <IconCheck size={18} />
                <h3 className="tg-transfer-card-title">
                  {accountInfo?.email || accountInfo?.displayName || '已连接 Google Drive'}
                </h3>
              </div>
              <span className="tg-badge tg-badge-secondary">云端目录：{BACKUP_FOLDER_NAME}</span>
            </div>
            <p className="tg-transfer-card-desc">
              {accountInfo?.quotaLimitBytes
                ? `网盘空间：已用 ${formatByteSize(accountInfo.quotaUsedBytes ?? 0) || '0 B'} / 共 ${formatByteSize(accountInfo.quotaLimitBytes)}`
                : '已建立临时授权会话（Access Token 仅驻留内存，关闭页面自动失效）。'}
            </p>
            <div className="tg-transfer-card-actions">
              <button
                type="button"
                className="tg-btn tg-btn-sm"
                disabled={!isOnline || isBusy}
                onClick={() => void handleRefresh()}
                data-testid="sync-refresh-btn"
              >
                <IconRefresh size={14} />
                <span>{refreshing ? '刷新中…' : '刷新云端列表'}</span>
              </button>
              <button
                type="button"
                className="tg-btn tg-btn-ghost tg-btn-sm"
                onClick={() => void handleDisconnect()}
                data-testid="sync-disconnect-btn"
              >
                断开连接
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="tg-transfer-card-head">
              <IconCloud size={18} />
              <h3 className="tg-transfer-card-title">手动连接 Google Drive</h3>
            </div>
            <p className="tg-transfer-card-desc">
              应用启动与离线浏览时<strong>不会</strong>加载任何 Google 脚本；仅在你打开本页并点击连接时才会发起授权。
            </p>
            {preloadWarning && (
              <p className="tg-sync-inline-error" role="status">
                {preloadWarning}
              </p>
            )}
            <div className="tg-transfer-card-actions">
              <button
                type="button"
                className="tg-btn tg-btn-primary"
                disabled={!isOnline || !clientIdInfo.clientId || isBusy}
                onClick={() => void handleConnect()}
                data-testid="sync-connect-btn"
              >
                <IconCloud size={16} />
                <span>{connecting ? '正在连接…' : '连接 Google Drive'}</span>
              </button>
            </div>
          </>
        )}
      </section>

      {feedback && (
        <p
          className={`tg-transfer-feedback ${
            feedback.kind === 'ok'
              ? 'tg-transfer-feedback-ok'
              : feedback.kind === 'error'
                ? 'tg-transfer-feedback-error'
                : 'tg-sync-feedback-info'
          }`}
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          data-testid="sync-feedback"
        >
          {feedback.message}
        </p>
      )}

      {/* Batch action bar */}
      {isConnected && (
        <section className="tg-sync-batch-bar" aria-label="批量手动同步操作" data-testid="sync-batch-bar">
          <div className="tg-transfer-card-actions" style={{ paddingTop: 0 }}>
            <button
              type="button"
              className="tg-btn tg-btn-primary tg-btn-sm"
              disabled={!isOnline || isBusy || batchUploadCandidates.length === 0}
              onClick={() => void handleBatchUpload()}
              data-testid="sync-batch-upload-btn"
            >
              <IconUpload size={14} />
              <span>一键上传全部本机更新 ({batchUploadCandidates.length})</span>
            </button>
            <button
              type="button"
              className="tg-btn tg-btn-soft tg-btn-sm"
              disabled={!isOnline || isBusy || batchPullCandidates.length === 0}
              onClick={() => void handleBatchPull()}
              data-testid="sync-batch-pull-btn"
            >
              <IconDownload size={14} />
              <span>一键拉取全部云端新行程 ({batchPullCandidates.length})</span>
            </button>
            {activeTransfer && (
              <button
                type="button"
                className="tg-btn tg-btn-ghost tg-btn-sm"
                onClick={handleCancelTransfer}
                data-testid="sync-cancel-btn"
              >
                取消
              </button>
            )}
          </div>
          {batchLabel && (
            <p className="tg-transfer-reminder" data-testid="sync-batch-status">
              {batchLabel}
            </p>
          )}
          {conflictCount > 0 && (
            <p className="tg-sync-conflict-hint" data-testid="sync-conflict-summary">
              <IconAlertTriangle size={14} />
              <span>有 {conflictCount} 项行程双端有差异，批量操作已自动跳过，请在下方手动选择处理方式。</span>
            </p>
          )}
        </section>
      )}

      {/* Trip sync status list */}
      <section className="tg-sync-list" aria-label="行程同步状态列表" data-testid="sync-trip-list">
        {rows.length === 0 ? (
          <p className="tg-transfer-reminder">暂无行程可同步。</p>
        ) : (
          rows.map((row) => {
            const isRowActive = activeTransfer?.tripId === row.tripId;
            return (
              <article
                key={row.tripId}
                className={`tg-sync-row ${row.isSampleTrip ? 'tg-sync-row-sample' : ''}`}
                data-testid={`sync-row-${row.tripId}`}
                data-sync-state={row.state}
              >
                <div className="tg-sync-row-head">
                  <div className="tg-sync-row-title-wrap">
                    <h4 className="tg-sync-row-title">{row.title}</h4>
                    <span className="tg-sync-row-meta">
                      {row.destination ? `${row.destination} · ` : ''}
                      {row.startDate || '未知日期'}
                    </span>
                  </div>
                  <div className="tg-sync-row-badges">
                    {row.isSampleTrip && (
                      <span
                        className="tg-badge"
                        data-testid={`sync-sample-badge-${row.tripId}`}
                      >
                        内置示范 · 默认跳过批量备份
                      </span>
                    )}
                    <span
                      className={getStateBadgeClass(row.state)}
                      data-testid={`sync-state-${row.tripId}`}
                    >
                      {getSyncStateLabel(row.state)}
                    </span>
                  </div>
                </div>

                <div className="tg-sync-row-compare">
                  <span>
                    本机：
                    {row.localTrip
                      ? `${formatShortTime(row.localTrip.meta.updatedAt)} · ${row.localEntryCount ?? 0} 随笔 / ${row.localMediaCount ?? 0} 媒体`
                      : '无'}
                  </span>
                  <span>
                    云端：
                    {row.remoteEntry
                      ? `${formatShortTime(row.remoteEntry.updatedAt)} · ${formatByteSize(row.remoteEntry.byteSize ?? 0) || '—'}`
                      : '未备份'}
                  </span>
                </div>

                {isRowActive && activeTransfer && (
                  <div className="tg-sync-progress" data-testid={`sync-progress-${row.tripId}`}>
                    <div className="tg-sync-progress-head">
                      <span>{getPhaseLabel(activeTransfer.phase)}</span>
                      <span>
                        {activeTransfer.totalBytes > 0
                          ? `${formatByteSize(activeTransfer.loadedBytes) || '0 B'} / ${formatByteSize(activeTransfer.totalBytes)} (${activeTransfer.percent}%)`
                          : ''}
                      </span>
                    </div>
                    <div className="tg-sync-progress-track">
                      <div
                        className="tg-sync-progress-fill"
                        style={{ width: `${Math.max(4, activeTransfer.percent)}%` }}
                      />
                    </div>
                  </div>
                )}

                {isConnected && row.state === 'conflict' && (
                  <div
                    className="tg-sync-conflict-actions"
                    data-testid={`sync-conflict-actions-${row.tripId}`}
                  >
                    <p className="tg-sync-conflict-hint">
                      <IconAlertTriangle size={14} />
                      <span>本机与云端内容不一致，请手动选择处理方式（不会静默覆盖）：</span>
                    </p>
                    <div className="tg-transfer-card-actions" style={{ paddingTop: 0 }}>
                      <button
                        type="button"
                        className="tg-btn tg-btn-danger tg-btn-sm"
                        disabled={!isOnline || isBusy}
                        onClick={() => void handleUploadSingle(row, true)}
                        data-testid={`sync-resolve-push-${row.tripId}`}
                      >
                        本机覆盖云端
                      </button>
                      <button
                        type="button"
                        className="tg-btn tg-btn-danger tg-btn-sm"
                        disabled={!isOnline || isBusy}
                        onClick={() => void handleDownloadSingle(row, 'overwrite')}
                        data-testid={`sync-resolve-pull-${row.tripId}`}
                      >
                        云端覆盖本机
                      </button>
                      <button
                        type="button"
                        className="tg-btn tg-btn-sm"
                        disabled={!isOnline || isBusy}
                        onClick={() => void handleDownloadSingle(row, 'new')}
                        data-testid={`sync-resolve-copy-${row.tripId}`}
                      >
                        云端另存为副本
                      </button>
                    </div>
                  </div>
                )}

                {isConnected && row.state !== 'conflict' && (
                  <div className="tg-transfer-card-actions" style={{ paddingTop: 2 }}>
                    {(row.state === 'local-only' || row.state === 'local-newer') && (
                      <button
                        type="button"
                        className={row.isSampleTrip ? 'tg-btn tg-btn-ghost tg-btn-sm' : 'tg-btn tg-btn-primary tg-btn-sm'}
                        disabled={!isOnline || isBusy}
                        onClick={() => void handleUploadSingle(row)}
                        data-testid={`sync-upload-${row.tripId}`}
                      >
                        <IconUpload size={14} />
                        <span>{row.isSampleTrip ? '单独上传示范行程' : '上传到云端'}</span>
                      </button>
                    )}
                    {(row.state === 'cloud-only' || row.state === 'cloud-newer') && (
                      <button
                        type="button"
                        className="tg-btn tg-btn-soft tg-btn-sm"
                        disabled={!isOnline || isBusy}
                        onClick={() =>
                          void handleDownloadSingle(row, row.localTrip ? 'overwrite' : 'new')
                        }
                        data-testid={`sync-pull-${row.tripId}`}
                      >
                        <IconDownload size={14} />
                        <span>从云端拉取</span>
                      </button>
                    )}
                    {row.state === 'synced' && (
                      <button
                        type="button"
                        className="tg-btn tg-btn-ghost tg-btn-sm"
                        disabled={!isOnline || isBusy}
                        onClick={() => void handleUploadSingle(row, true)}
                        data-testid={`sync-reupload-${row.tripId}`}
                      >
                        <IconUpload size={14} />
                        <span>重新上传</span>
                      </button>
                    )}
                    {isRowActive && (
                      <button
                        type="button"
                        className="tg-btn tg-btn-ghost tg-btn-sm"
                        onClick={handleCancelTransfer}
                      >
                        取消
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}
