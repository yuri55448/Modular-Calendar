import type { CalendarSettings } from "./settings";
import { obsidianLang } from "../i18n";
import { NAGER_COUNTRIES } from "../providers/holiday-data";

/** 依 Obsidian 介面語言分成的四類，決定「語言相關功能」（農曆、吉凶曆、假日…）的預設 */
export type LangGroup = "zh-TW" | "zh-CN" | "ja" | "other";
export const LANG_LABEL: Record<LangGroup, string> = {
  "zh-TW": "繁體中文", "zh-CN": "簡體中文", ja: "日文", other: "英文／其他語言",
};

/** 看語言的功能模塊：農曆三個（中文用）、吉凶曆（日文用）、假日三個（有假日來源的語言用） */
const LUNAR_MODULES = ["lunar-day", "festival", "solar-term"];
const HOLIDAY_MODULES = ["holiday-name", "rest-work-badge", "holiday-bg"];
export const LANG_MODULES = [...LUNAR_MODULES, "rokuyo", ...HOLIDAY_MODULES];

/** 這個語言預設要開的語言相關模塊 */
export function langModules(g: LangGroup): string[] {
  if (g === "zh-TW" || g === "zh-CN") return [...LUNAR_MODULES, ...HOLIDAY_MODULES];
  if (g === "ja") return ["rokuyo", ...HOLIDAY_MODULES];
  return [];
}

/** 依 Obsidian 的介面語言判斷（zh／zh-TW／ja／en…） */
export function detectLang(): LangGroup {
  const l = obsidianLang();
  return l === "zh-TW" ? "zh-TW" : l === "zh-CN" ? "zh-CN" : l === "ja" ? "ja" : "other";
}

/**
 * 套用語言預設。只動「語言相關」的欄位：上面那幾個模塊的開關、假日來源、星期表頭與標題格式、
 * 另一份年月日、每週起始日；其他設定（日記圓點、任務、字體…）一律不動。
 */
export function applyLangPreset(s: CalendarSettings, g: LangGroup) {
  s.langGroup = g;
  const on = new Set(langModules(g));
  s.disabledModules = [
    ...s.disabledModules.filter((id) => !LANG_MODULES.includes(id)),
    ...LANG_MODULES.filter((id) => !on.has(id)),
  ];
  if (g === "zh-TW") {
    s.holiday.source = "tw"; s.weekStart = 0; s.weekdayStyle = "zh"; s.titleFormat = "zh";
    s.showAltDate = true; s.altDate.mode = "lunar";
  } else if (g === "zh-CN") {
    s.holiday.source = "cn"; s.weekStart = 1; s.weekdayStyle = "zh"; s.titleFormat = "zh";
    s.showAltDate = true; s.altDate.mode = "lunar";
  } else if (g === "ja") {
    s.holiday.source = "jp"; s.weekStart = 0; s.weekdayStyle = "ja"; s.titleFormat = "zh";
    s.showAltDate = true; s.altDate.mode = "national";   // 和曆（令和…）
  } else {
    s.holiday.source = "none"; s.weekStart = 0; s.weekdayStyle = "en3"; s.titleFormat = "intl";
    s.showAltDate = false;
  }
}

/** 設定頁「顯示全部功能」關閉時：這個語言用不到、而且現在也沒開的語言相關模塊，在模塊清單裡收起來 */
export function hiddenLangModules(s: CalendarSettings, g: LangGroup): Set<string> {
  if (s.showAllFeatures) return new Set();
  const rel = new Set(langModules(g));
  return new Set(LANG_MODULES.filter((id) => !rel.has(id) && s.disabledModules.includes(id)));
}

// ───────── 國家／地區 ─────────
/** 可選的國家／地區：台灣、中國有自己的假日資料，其餘用 Nager.Date */
export const REGION_CODES: string[] = ["TW", "CN", ...NAGER_COUNTRIES.map(([c]) => c)];
const MONDAY_START = new Set(["CN", "GB", "IE", "FR", "DE", "IT", "ES", "PT", "NL", "BE", "CH", "AT", "SE", "NO", "DK", "FI", "PL", "CZ", "GR", "TR", "AU", "NZ", "ZA"]);

/** 國家 → 格式與內容的分組：台灣／香港／澳門＝繁體中文，中國＝簡體中文，日本＝日文，其餘＝英文 */
export function regionGroup(code: string): LangGroup {
  if (code === "TW" || code === "HK" || code === "MO") return "zh-TW";
  if (code === "CN") return "zh-CN";
  if (code === "JP") return "ja";
  return "other";
}
/** 預設（auto）：依 Obsidian 的語言判斷國家 */
export function autoRegion(): string {
  const g = detectLang();
  return g === "zh-TW" ? "TW" : g === "zh-CN" ? "CN" : g === "ja" ? "JP" : "none";
}
/** 目前採用的國家（設定是 auto 時依 Obsidian 的語言） */
export function effectiveRegion(s: CalendarSettings): string {
  return s.region && s.region !== "auto" ? s.region : autoRegion();
}
export function effectiveLang(s: CalendarSettings): LangGroup { return regionGroup(effectiveRegion(s)); }

/** 套用國家預設（setting＝auto 或國碼或 none）：語言相關模塊、假日來源與國家、星期表頭與標題格式、另一份年月日、每週起始日 */
export function applyRegionSetting(s: CalendarSettings, setting: string) {
  s.region = setting;
  const code = effectiveRegion(s);
  applyLangPreset(s, regionGroup(code));
  if (code === "none") s.holiday.source = "none";
  else if (code === "TW") s.holiday.source = "tw";
  else if (code === "CN") s.holiday.source = "cn";
  else if (code === "JP") s.holiday.source = "jp";
  else if (code === "US") { s.holiday.source = "us"; s.holiday.country = "US"; }
  else { s.holiday.source = "other"; s.holiday.country = code; }
  // 有假日來源就打開假日三個模塊（農曆／吉凶曆則依語言分組）
  if (s.holiday.source !== "none") s.disabledModules = s.disabledModules.filter((id) => !HOLIDAY_MODULES.includes(id));
  s.weekStart = MONDAY_START.has(code) ? 1 : 0;
  // 休／班徽章的縮寫：中文用「休／班」，日文「休／出」，其他語言「Off／Work」
  const g = regionGroup(code);
  setRestWorkLabels(s, g === "ja" ? "休" : g === "other" ? "Off" : "休", g === "ja" ? "出" : g === "other" ? "Work" : "班");
}

/** 預設的休／班縮寫；使用者自己改過的（不在這裡面）不會被國家預設覆蓋 */
const DEFAULT_REST_WORK_LABELS = new Set(["休", "班", "出", "Off", "Work"]);

/** 換休／班徽章的縮寫，顏色、底色優先序等依標籤名稱存的設定一併搬過去 */
export function setRestWorkLabels(s: CalendarSettings, rest: string, work: string) {
  const rw = s.restWorkBadge;
  const rename = (old: string, nv: string) => {
    if (old === nv || !DEFAULT_REST_WORK_LABELS.has(old)) return old;
    rw.badgeColors[nv] = rw.badgeColors[old] ?? { color: "", opacity: 100, bgColor: "", bgOpacity: 20 };
    delete rw.badgeColors[old];
    rw.bgPriority = rw.bgPriority.map((x) => (x === old ? nv : x));
    return nv;
  };
  rw.restLabel = rename(rw.restLabel, rest);
  rw.workLabel = rename(rw.workLabel, work);
}
