import { moment } from "obsidian";
import { EN, JA } from "./strings";
import { toSimplified } from "./zh-cn";

/**
 * 介面語言。鍵＝繁體中文原文（可含 {0}、{1} 佔位符；「§」後面是語境標記，只用來分辨同字不同義，顯示時不會出現）。
 *  - 繁體中文：直接用原文
 *  - 簡體中文：由繁體原文轉換
 *  - 日文／英文：內建翻譯表
 *  - 導入的語言：沒有翻譯的句子預設用英文
 *
 * 目前的語言存在 localStorage（模塊載入時就要知道語言，那時外掛設定還沒讀進來）。
 */
export type BuiltinLang = "zh-TW" | "zh-CN" | "ja" | "en";
export const BUILTIN_LANGS: BuiltinLang[] = ["zh-TW", "zh-CN", "ja", "en"];
export const BUILTIN_LABEL: Record<BuiltinLang, string> = { "zh-TW": "繁體中文", "zh-CN": "简体中文", ja: "日本語", en: "English" };

/** 設定值：auto＝跟隨 Obsidian；內建語言代碼；pack:名稱＝導入的語言 */
export type UiLangSetting = string;
export type LangPack = { language: string; strings: Record<string, string> };

const LS_LANG = "modular-calendar-ui-lang";
const LS_PACK = "modular-calendar-ui-pack";

type Active = { kind: BuiltinLang } | { kind: "pack"; name: string; strings: Record<string, string> };

/** 目前的介面語言（外掛所有文字都用它：設定頁、指令、月曆畫面的按鈕與標籤、選單、對話框、提示訊息） */
let settingsActive: Active = { kind: "en" };

/** Obsidian 的介面語言（localStorage 的 language：zh／zh-TW／ja／en…，沒有再看 moment 的語系） */
export function obsidianLang(): BuiltinLang {
  let raw = "";
  try { raw = window.localStorage.getItem("language") ?? ""; } catch { /* 讀不到就用 moment */ }
  if (!raw) raw = moment.locale() ?? "";
  const l = raw.toLowerCase().replace("_", "-");
  if (l.startsWith("ja")) return "ja";
  if (l === "zh-tw" || l === "zh-hk" || l === "zh-hant") return "zh-TW";
  if (l.startsWith("zh")) return "zh-CN";
  return "en";
}

/** 套用設定語言（介面語言）。pack 是導入的語言內容（設定是 pack:名稱 時才需要） */
export function setUiLanguage(setting: UiLangSetting, pack?: LangPack | null) {
  let next: Active;
  if (setting.startsWith("pack:") && pack) next = { kind: "pack", name: pack.language, strings: pack.strings };
  else if ((BUILTIN_LANGS as string[]).includes(setting)) next = { kind: setting as BuiltinLang };
  else next = { kind: obsidianLang() };
  settingsActive = next;
  try {
    window.localStorage.setItem(LS_LANG, setting);
    if (next.kind === "pack") window.localStorage.setItem(LS_PACK, JSON.stringify({ language: next.name, strings: next.strings }));
    else window.localStorage.removeItem(LS_PACK);
  } catch { /* 存不了就下次重新讀設定 */ }
}

/** 模塊載入時先讀上次存的語言，設定還沒讀進來之前也不會是錯的語言 */
function initFromCache() {
  try {
    const s = window.localStorage.getItem(LS_LANG) ?? "auto";
    let pack: LangPack | null = null;
    if (s.startsWith("pack:")) { const raw = window.localStorage.getItem(LS_PACK); if (raw) pack = JSON.parse(raw) as LangPack; }
    setUiLanguage(s, pack);
  } catch { settingsActive = { kind: obsidianLang() }; }
}
initFromCache();

export function currentLangKind(): string { return settingsActive.kind === "pack" ? `pack:${settingsActive.name}` : settingsActive.kind; }

const strip = (k: string) => { const i = k.indexOf("§"); return i < 0 ? k : k.slice(0, i); };

function lookupIn(a: Active, key: string): string {
  switch (a.kind) {
    case "zh-TW": return strip(key);
    case "zh-CN": return toSimplified(strip(key));
    case "ja": return JA[key] ?? EN[key] ?? strip(key);
    case "en": return EN[key] ?? strip(key);
    default: return a.strings[key] ?? EN[key] ?? strip(key);   // 導入的語言：沒翻譯就用英文
  }
}

/** 查翻譯（不含參數代入） */
export function lookup(key: string): string { return lookupIn(settingsActive, key); }

const fill = (s: string, args: unknown[]) =>
  args.length ? s.replace(/\{(\d+)\}/g, (m, i) => (args[Number(i)] !== undefined ? String(args[Number(i)]) : m)) : s;

/** 取得介面文字；{0}、{1} 換成後面的參數 */
export function tx(key: string, ...args: unknown[]): string { return fill(lookup(key), args); }
/** 同 tx（舊名稱，保留給已經用 sx 的檔案） */
export const sx = tx;

/**
 * 最上層常數（模塊載入時就算出來的物件／陣列）裡的文字：包成會在每次取用時重新計算的代理，
 * 這樣語言切換後，裡面的文字也是新的語言。
 */
export function lazyConst<T extends object>(build: () => T): T {
  const target = (Array.isArray(build()) ? [] : {}) as T;
  return new Proxy(target, {
    get: (_t, p) => { const v = Reflect.get(build(), p); return typeof v === "function" ? v.bind(build()) : v; },
    has: (_t, p) => Reflect.has(build(), p),
    ownKeys: () => Reflect.ownKeys(build()),
    getOwnPropertyDescriptor: (_t, p) => { const d = Reflect.getOwnPropertyDescriptor(build(), p); return d ? { ...d, configurable: true } : d; },
    getPrototypeOf: () => Reflect.getPrototypeOf(build()),
  });
}

/** 目前語言的完整翻譯表（導出用）：鍵＝繁體原文，值＝目前語言的文字 */
export function exportStrings(which: "en" | "current"): LangPack {
  const out: Record<string, string> = {};
  for (const k of Object.keys(EN)) out[k] = which === "en" ? EN[k] : lookupIn(settingsActive, k);
  return { language: which === "en" ? "English" : currentLabel(), strings: out };
}
function currentLabel(): string {
  return settingsActive.kind === "pack" ? settingsActive.name : BUILTIN_LABEL[settingsActive.kind];
}

/** 檢查導入的 JSON 是不是語言檔，回傳語言檔內容；格式不對回傳錯誤訊息 */
export function parseLangPack(text: string, fallbackName: string): LangPack | string {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (e) { return `JSON ${(e as Error).message}`; }
  const o = raw as { language?: unknown; strings?: unknown };
  if (!o || typeof o !== "object" || !o.strings || typeof o.strings !== "object") return 'missing "strings"';
  const strings: Record<string, string> = {};
  for (const [k, v] of Object.entries(o.strings as Record<string, unknown>)) if (typeof v === "string") strings[k] = v;
  const name = typeof o.language === "string" && o.language.trim() ? o.language.trim() : fallbackName;
  return { language: name, strings };
}

/** 國家／地區名稱（設定語言）：用系統的地區名稱，沒有就用翻譯表 */
export function countryName(code: string, zhName = ""): string {
  const k = settingsActive.kind;
  const loc = k === "zh-TW" ? "zh-TW" : k === "zh-CN" ? "zh-CN" : k === "ja" ? "ja" : "en";
  try {
    const n = new Intl.DisplayNames([loc], { type: "region" }).of(code);
    if (n) return n;
  } catch { /* 用翻譯表 */ }
  return zhName ? lookupIn(settingsActive, zhName) : code;
}
