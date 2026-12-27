export const GOOGLE_CLIENT_ID_STORAGE_KEY = 'tour-guide:gdrive-client-id';
export const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
export const GIS_LOAD_TIMEOUT_MS = 10_000;
export const TOKEN_EXPIRY_BUFFER_MS = 60_000;

export type ClientIdSource = 'local' | 'env' | 'none';

export interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
}

export interface GoogleTokenClient {
  requestAccessToken(overrideConfig?: { prompt?: string; hint?: string }): void;
}

interface GoogleAccountsOAuth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    callback: (response: GoogleTokenResponse) => void;
    error_callback?: (err: { type?: string; message?: string }) => void;
  }): GoogleTokenClient;
  revoke(token: string, done?: () => void): void;
}

interface GoogleGlobal {
  accounts?: {
    oauth2?: GoogleAccountsOAuth2;
  };
}

function getGoogleGlobal(): GoogleGlobal | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { google?: GoogleGlobal }).google;
}

export function validateGoogleClientId(raw: string): { ok: boolean; normalized: string; error?: string } {
  const normalized = raw.trim();
  if (!normalized) {
    return { ok: false, normalized: '', error: '请粘贴有效的 OAuth 2.0 Web Client ID' };
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*\.apps\.googleusercontent\.com$/.test(normalized)) {
    return {
      ok: false,
      normalized,
      error: 'Client ID 格式不正确，应以 .apps.googleusercontent.com 结尾'
    };
  }
  return { ok: true, normalized };
}

function readLocalClientId(): string {
  try {
    if (typeof localStorage === 'undefined') return '';
    return (localStorage.getItem(GOOGLE_CLIENT_ID_STORAGE_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

function readEnvClientId(): string {
  try {
    return (import.meta.env?.VITE_GOOGLE_CLIENT_ID ?? '').trim();
  } catch {
    return '';
  }
}

/**
 * Resolve configured OAuth Web Client ID with privacy-first priority:
 * 1. User-pasted value saved only in local browser `localStorage['tour-guide:gdrive-client-id']`
 * 2. Optional build-time fallback `import.meta.env.VITE_GOOGLE_CLIENT_ID`
 */
export function getConfiguredGoogleClientIdInfo(): { clientId: string; source: ClientIdSource } {
  const local = readLocalClientId();
  if (local) return { clientId: local, source: 'local' };
  const env = readEnvClientId();
  if (env) return { clientId: env, source: 'env' };
  return { clientId: '', source: 'none' };
}

export function getConfiguredGoogleClientId(): string {
  return getConfiguredGoogleClientIdInfo().clientId;
}

export function saveCustomGoogleClientId(rawClientId: string): string {
  const check = validateGoogleClientId(rawClientId);
  if (!check.ok) {
    throw new Error(check.error ?? 'Client ID 格式不正确');
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(GOOGLE_CLIENT_ID_STORAGE_KEY, check.normalized);
    }
  } catch {
    throw new Error('无法写入本机浏览器存储，请检查是否处于无痕/受限模式');
  }
  return check.normalized;
}

export function clearCustomGoogleClientId(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(GOOGLE_CLIENT_ID_STORAGE_KEY);
    }
  } catch {
    // Ignore restricted storage errors
  }
}

export function isNavigatorOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

export interface GoogleTokenState {
  accessToken: string | null;
  expiresAt: number;
  isValid: boolean;
}

export interface GoogleIdentityManagerOptions {
  scriptUrl?: string;
  timeoutMs?: number;
  scope?: string;
  getClientId?: () => string;
  isOnline?: () => boolean;
}

/**
 * Lazy-loading Google Identity Services (GIS) manager.
 * - Never injects external scripts on app startup or while offline.
 * - Preloads GIS when the Cloud Sync tab opens online so the user click on
 *   "连接 Google Drive" calls `tokenClient.requestAccessToken()` synchronously
 *   inside the user gesture (avoiding Android Chrome popup blockers).
 * - Stores OAuth access tokens strictly in memory (never in localStorage).
 */
export class GoogleIdentityManager {
  private readonly scriptUrl: string;
  private readonly timeoutMs: number;
  private readonly scope: string;
  private readonly getClientIdFn: () => string;
  private readonly isOnlineFn: () => boolean;

  private scriptPromise: Promise<void> | null = null;
  private scriptLoaded = false;
  private tokenClient: GoogleTokenClient | null = null;
  private tokenClientId = '';
  private accessToken: string | null = null;
  private expiresAt = 0;
  private pendingResolve: ((token: string) => void) | null = null;
  private pendingReject: ((err: Error) => void) | null = null;
  private requireAccountSelect = false;

  constructor(options: GoogleIdentityManagerOptions = {}) {
    this.scriptUrl = options.scriptUrl ?? GIS_SCRIPT_URL;
    this.timeoutMs = options.timeoutMs ?? GIS_LOAD_TIMEOUT_MS;
    this.scope = options.scope ?? GOOGLE_DRIVE_SCOPE;
    this.getClientIdFn = options.getClientId ?? getConfiguredGoogleClientId;
    this.isOnlineFn = options.isOnline ?? isNavigatorOnline;
  }

  private hasGisOAuth2(): boolean {
    return Boolean(getGoogleGlobal()?.accounts?.oauth2?.initTokenClient);
  }

  private ensureTokenClient(clientId: string): GoogleTokenClient | null {
    const oauth2 = getGoogleGlobal()?.accounts?.oauth2;
    if (!oauth2?.initTokenClient || !clientId) return null;

    if (this.tokenClient && this.tokenClientId === clientId) {
      return this.tokenClient;
    }

    this.tokenClientId = clientId;
    this.tokenClient = oauth2.initTokenClient({
      client_id: clientId,
      scope: this.scope,
      callback: (response) => this.handleTokenResponse(response),
      error_callback: (err) => this.handleTokenError(err)
    });
    return this.tokenClient;
  }

  private handleTokenResponse(response: GoogleTokenResponse): void {
    const resolve = this.pendingResolve;
    const reject = this.pendingReject;
    this.pendingResolve = null;
    this.pendingReject = null;

    if (response.error) {
      const msg =
        response.error === 'access_denied'
          ? '已取消 Google Drive 授权'
          : `Google 授权失败：${response.error_description || response.error}`;
      reject?.(new Error(msg));
      return;
    }

    if (!response.access_token) {
      reject?.(new Error('Google 未返回有效的访问令牌，请重试'));
      return;
    }

    const expiresInSec = Number(response.expires_in ?? 3600);
    const ttlMs = Number.isFinite(expiresInSec) && expiresInSec > 0 ? expiresInSec * 1000 : 3600_000;
    this.accessToken = response.access_token;
    this.expiresAt = Date.now() + ttlMs;
    this.requireAccountSelect = false;
    resolve?.(response.access_token);
  }

  private handleTokenError(err: { type?: string; message?: string }): void {
    const reject = this.pendingReject;
    this.pendingResolve = null;
    this.pendingReject = null;

    const errType = err?.type ?? '';
    if (errType === 'popup_closed') {
      reject?.(new Error('授权窗口已关闭，未完成连接'));
      return;
    }
    if (errType === 'popup_failed_to_open') {
      reject?.(new Error('浏览器拦截了 Google 授权弹窗，请允许此站点弹窗后再试'));
      return;
    }
    reject?.(new Error(err?.message || '无法完成 Google 登录授权，请检查网络或 Client ID 配置'));
  }

  /** Lazily load GIS script when online and pre-initialize the token client if a Client ID exists. */
  async preload(): Promise<boolean> {
    if (!this.isOnlineFn()) {
      return false;
    }
    if (this.hasGisOAuth2()) {
      this.scriptLoaded = true;
      const clientId = this.getClientIdFn();
      if (clientId) this.ensureTokenClient(clientId);
      return true;
    }
    if (typeof document === 'undefined') {
      return false;
    }
    if (!this.scriptPromise) {
      this.scriptPromise = this.injectScript().then(
        () => {
          this.scriptLoaded = true;
        },
        (err) => {
          this.scriptPromise = null;
          throw err;
        }
      );
    }
    await this.scriptPromise;
    const clientId = this.getClientIdFn();
    if (clientId) this.ensureTokenClient(clientId);
    return true;
  }

  private injectScript(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(
        `script[src="${this.scriptUrl}"]`
      );
      if (existing && this.hasGisOAuth2()) {
        resolve();
        return;
      }

      const script = existing ?? document.createElement('script');
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        script.removeEventListener('load', onLoad);
        script.removeEventListener('error', onError);
        if (!existing) {
          script.remove();
        }
        reject(new Error('无法加载 Google 登录组件（连接超时），请检查网络或代理设置'));
      }, this.timeoutMs);

      const onLoad = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        script.removeEventListener('load', onLoad);
        script.removeEventListener('error', onError);
        if (!this.hasGisOAuth2()) {
          reject(new Error('Google 登录组件加载不完整，请刷新页面后重试'));
          return;
        }
        resolve();
      };

      const onError = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        script.removeEventListener('load', onLoad);
        script.removeEventListener('error', onError);
        script.remove();
        reject(new Error('无法加载 Google 登录组件，请检查网络或代理设置'));
      };

      script.addEventListener('load', onLoad);
      script.addEventListener('error', onError);

      if (!existing) {
        script.src = this.scriptUrl;
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }
    });
  }

  isScriptLoaded(): boolean {
    return this.scriptLoaded || this.hasGisOAuth2();
  }

  getTokenState(): GoogleTokenState {
    const valid = Boolean(this.accessToken) && Date.now() < this.expiresAt - TOKEN_EXPIRY_BUFFER_MS;
    return {
      accessToken: valid ? this.accessToken : null,
      expiresAt: this.expiresAt,
      isValid: valid
    };
  }

  getValidAccessToken(): string | null {
    return this.getTokenState().accessToken;
  }

  hasExpiredToken(): boolean {
    return Boolean(this.accessToken) && Date.now() >= this.expiresAt - TOKEN_EXPIRY_BUFFER_MS;
  }

  invalidateToken(): void {
    this.accessToken = null;
    this.expiresAt = 0;
  }

  resetClient(): void {
    this.tokenClient = null;
    this.tokenClientId = '';
    this.invalidateToken();
  }

  /**
   * Request an OAuth Access Token.
   * When GIS is already preloaded (normal flow after opening Cloud Sync tab online),
   * `tokenClient.requestAccessToken()` runs synchronously inside the user gesture.
   */
  requestAccessToken(options: { forceConsent?: boolean } = {}): Promise<string> {
    if (!this.isOnlineFn()) {
      return Promise.reject(new Error('当前处于离线状态，无法连接 Google Drive'));
    }
    const clientId = this.getClientIdFn();
    if (!clientId) {
      return Promise.reject(new Error('尚未配置 Google OAuth Client ID，请先在下方填写并保存'));
    }

    const triggerSync = (client: GoogleTokenClient): Promise<string> => {
      if (this.pendingReject) {
        this.pendingReject(new Error('已发起新的授权请求'));
        this.pendingResolve = null;
        this.pendingReject = null;
      }
      return new Promise<string>((resolve, reject) => {
        this.pendingResolve = resolve;
        this.pendingReject = reject;
        const prompt = options.forceConsent
          ? 'consent'
          : this.requireAccountSelect
            ? 'select_account'
            : '';
        try {
          client.requestAccessToken({ prompt });
        } catch (err) {
          this.pendingResolve = null;
          this.pendingReject = null;
          reject(err instanceof Error ? err : new Error('调用 Google 授权弹窗失败'));
        }
      });
    };

    const readyClient = this.ensureTokenClient(clientId);
    if (readyClient) {
      return triggerSync(readyClient);
    }

    return this.preload().then(() => {
      const client = this.ensureTokenClient(clientId);
      if (!client) {
        throw new Error('Google 登录组件未就绪，请检查网络或刷新重试');
      }
      return triggerSync(client);
    });
  }

  signOut(): Promise<void> {
    const token = this.accessToken;
    this.accessToken = null;
    this.expiresAt = 0;
    this.requireAccountSelect = true;
    if (!token) {
      return Promise.resolve();
    }
    const oauth2 = getGoogleGlobal()?.accounts?.oauth2;
    if (!oauth2?.revoke) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      try {
        oauth2.revoke(token, () => resolve());
      } catch {
        resolve();
      }
    });
  }
}
