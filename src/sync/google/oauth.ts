import { App, requestUrl } from "obsidian";
import type { GoogleSettings } from "../../core/settings";
import { tx } from "../../i18n";
/**
 * Google OAuth 2.0（桌面應用程式用戶端＋PKCE）。
 * 流程：產生授權連結 → 使用者在瀏覽器登入並同意 → 瀏覽器會被導向 http://127.0.0.1:42813/?code=…（沒有程式在聽，頁面會顯示連不上，這是正常的），
 * 使用者把網址列的網址整段貼回設定頁 → 用 code 換取存取權杖與更新權杖。
 * 這樣不需要在本機開伺服器，所以手機版也能用。
 * 權杖只存在這台裝置的 localStorage，不寫進會被同步的 data.json。
 */
export type Http = (req: { url: string; method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ status: number; json: any; text: string }>;

export const defaultHttp: Http = async (req) => {
  const r = await requestUrl({ url: req.url, method: req.method ?? "GET", headers: req.headers, body: req.body, throw: false });
  let json: any = null;
  try { json = r.json; } catch { json = null; }
  return { status: r.status, json, text: r.text };
};

export const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
export const REDIRECT_URI = "http://127.0.0.1:42813";
export const SCOPE_CALENDAR = "https://www.googleapis.com/auth/calendar";
export const SCOPE_TASKS = "https://www.googleapis.com/auth/tasks";

export class AuthError extends Error {}

export interface Tokens { accessToken: string; refreshToken: string; /** 到期時間（毫秒） */ expiresAt: number; scope: string; }

/** 依勾選的服務決定要求哪些權限 */
export function scopesFor(g: GoogleSettings): string {
  const out: string[] = [];
  if (g.services.calendar) out.push(SCOPE_CALENDAR);
  if (g.services.tasks) out.push(SCOPE_TASKS);
  return out.join(" ");
}

const b64url = (bytes: Uint8Array) => {
  let s = "";
  bytes.forEach((b) => { s += String.fromCharCode(b); });
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export function randomString(bytes = 48): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return b64url(a);
}

export async function challengeOf(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return b64url(new Uint8Array(digest));
}

/** 產生授權連結（verifier／state 要留著等貼回網址時驗證） */
export async function buildAuthUrl(g: GoogleSettings): Promise<{ url: string; verifier: string; state: string }> {
  if (!g.clientId.trim()) throw new AuthError(tx("請先填入 Client ID"));
  const scope = scopesFor(g);
  if (!scope) throw new AuthError(tx("請至少勾選一項要連動的服務（日曆或工作）"));
  const verifier = randomString(48);
  const state = randomString(16);
  const q = new URLSearchParams({
    client_id: g.clientId.trim(), redirect_uri: REDIRECT_URI, response_type: "code", scope,
    code_challenge: await challengeOf(verifier), code_challenge_method: "S256",
    access_type: "offline", prompt: "consent", state,
  });
  return { url: `${AUTH_URL}?${q.toString()}`, verifier, state };
}

/** 從使用者貼回的網址（或單純的 code）取出授權碼，並驗證 state */
export function parseRedirect(pasted: string, expectedState: string): string {
  const text = pasted.trim();
  if (!text) throw new AuthError(tx("請貼上授權後瀏覽器網址列的網址"));
  if (!/^https?:\/\//i.test(text)) return text;                    // 直接貼了 code
  let url: URL;
  try { url = new URL(text); } catch { throw new AuthError(tx("這不是有效的網址，請整段複製瀏覽器網址列的內容")); }
  const err = url.searchParams.get("error");
  if (err) throw new AuthError(err === "access_denied" ? tx("你在 Google 的頁面上按了拒絕") : tx("Google 回報錯誤：{0}", err));
  const code = url.searchParams.get("code");
  if (!code) throw new AuthError(tx("網址裡找不到 code，請確認複製的是授權完成後的網址"));
  const state = url.searchParams.get("state");
  if (state && expectedState && state !== expectedState) throw new AuthError(tx("授權的 state 不符：請重新按「取得授權連結」再試一次（不要用舊的連結）"));
  return code;
}

const form = (o: Record<string, string>) => new URLSearchParams(o).toString();
const FORM = { "Content-Type": "application/x-www-form-urlencoded" };

function tokensFrom(json: any, fallbackRefresh = ""): Tokens {
  if (!json?.access_token) throw new AuthError(json?.error_description || json?.error || tx("Google 沒有回傳存取權杖"));
  return {
    accessToken: String(json.access_token),
    refreshToken: String(json.refresh_token ?? fallbackRefresh),
    expiresAt: Date.now() + Math.max(60, Number(json.expires_in) || 3600) * 1000,
    scope: String(json.scope ?? ""),
  };
}

export async function exchangeCode(http: Http, g: GoogleSettings, code: string, verifier: string): Promise<Tokens> {
  const r = await http({ url: TOKEN_URL, method: "POST", headers: FORM, body: form({
    code, client_id: g.clientId.trim(), client_secret: g.clientSecret.trim(), redirect_uri: REDIRECT_URI, grant_type: "authorization_code", code_verifier: verifier,
  }) });
  if (r.status >= 400) throw new AuthError(r.json?.error_description || r.json?.error || tx("換取權杖失敗（HTTP {0}）", r.status));
  const t = tokensFrom(r.json);
  if (!t.refreshToken) throw new AuthError(tx("Google 沒有給更新權杖：請到 Google 帳戶的「第三方存取權」移除這個應用程式後重新授權"));
  return t;
}

export async function refreshTokens(http: Http, g: GoogleSettings, t: Tokens): Promise<Tokens> {
  const r = await http({ url: TOKEN_URL, method: "POST", headers: FORM, body: form({
    client_id: g.clientId.trim(), client_secret: g.clientSecret.trim(), refresh_token: t.refreshToken, grant_type: "refresh_token",
  }) });
  if (r.status >= 400) {
    const reason = r.json?.error === "invalid_grant" ? tx("授權已失效（可能超過 7 天、被撤銷或密碼已更改），請重新綁定帳號") : r.json?.error_description || r.json?.error || tx("更新權杖失敗（HTTP {0}）", r.status);
    throw new AuthError(reason);
  }
  return tokensFrom(r.json, t.refreshToken);
}

/** 權杖存在這台裝置的 localStorage（優先用 Obsidian 提供的 app.saveLocalStorage，它會依 vault 分開存） */
export class TokenStore {
  private key = "modular-calendar-google-tokens";
  constructor(private app: App) {}
  load(): Tokens | null {
    const a = this.app as any;
    let raw: unknown = null;
    try { raw = typeof a.loadLocalStorage === "function" ? a.loadLocalStorage(this.key) : globalThis.localStorage?.getItem(this.key); } catch { raw = null; }
    if (!raw) return null;
    try { const t = typeof raw === "string" ? JSON.parse(raw) : raw; return t?.refreshToken ? (t as Tokens) : null; } catch { return null; }
  }
  save(t: Tokens | null) {
    const a = this.app as any;
    try {
      if (typeof a.saveLocalStorage === "function") a.saveLocalStorage(this.key, t ?? null);
      else if (t) globalThis.localStorage?.setItem(this.key, JSON.stringify(t));
      else globalThis.localStorage?.removeItem(this.key);
    } catch { /* 存不了就算了，下次要重新授權 */ }
  }
}

/** 綁定、取得有效的存取權杖（快到期就自動更新）、解除綁定 */
export class GoogleAuth {
  private store: TokenStore;
  private tokens: Tokens | null;
  private pending: { verifier: string; state: string } | null = null;

  constructor(app: App, private getSettings: () => GoogleSettings, private http: Http = defaultHttp) {
    this.store = new TokenStore(app);
    this.tokens = this.store.load();
  }

  isConnected(): boolean { return !!this.tokens?.refreshToken; }
  grantedScope(): string { return this.tokens?.scope ?? ""; }

  /** 第一步：回傳要在瀏覽器開啟的授權連結 */
  async begin(): Promise<string> {
    const { url, verifier, state } = await buildAuthUrl(this.getSettings());
    this.pending = { verifier, state };
    return url;
  }

  /** 第二步：使用者把授權後的網址貼回來 */
  async finish(pasted: string): Promise<void> {
    if (!this.pending) throw new AuthError(tx("請先按「取得授權連結」"));
    const code = parseRedirect(pasted, this.pending.state);
    const t = await exchangeCode(this.http, this.getSettings(), code, this.pending.verifier);
    this.pending = null;
    this.tokens = t;
    this.store.save(t);
  }

  /** 取得有效的存取權杖；force＝不管有沒有到期都重新更新（API 回 401 時用） */
  async accessToken(force = false): Promise<string> {
    if (!this.tokens) throw new AuthError(tx("尚未綁定 Google 帳號"));
    if (force || Date.now() > this.tokens.expiresAt - 60_000) {
      try { this.tokens = await refreshTokens(this.http, this.getSettings(), this.tokens); this.store.save(this.tokens); }
      catch (e) {
        if (/授權已失效/.test((e as Error).message)) { this.tokens = null; this.store.save(null); }
        throw e;
      }
    }
    return this.tokens.accessToken;
  }

  /** 解除綁定：通知 Google 撤銷權杖，並清掉本機的權杖 */
  async disconnect(): Promise<void> {
    const t = this.tokens;
    this.tokens = null;
    this.store.save(null);
    if (t) { try { await this.http({ url: `${REVOKE_URL}?${form({ token: t.refreshToken || t.accessToken })}`, method: "POST", headers: FORM }); } catch { /* 撤銷失敗不影響本機登出 */ } }
  }
}
