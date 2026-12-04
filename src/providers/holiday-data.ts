import { HolidayEntry } from "../core/settings";
import { lazyConst, tx } from "../i18n";
/** Nager.Date 支援的部分國家／地區（沒有資料的會在下載失敗時提示） */
export const NAGER_COUNTRIES: [string, string][] = lazyConst(() => ([
  ["JP", tx("日本")], ["KR", tx("韓國")], ["SG", tx("新加坡")], ["MY", tx("馬來西亞")], ["TH", tx("泰國")], ["VN", tx("越南")],
  ["PH", tx("菲律賓")], ["ID", tx("印尼")], ["IN", tx("印度")], ["HK", tx("香港")], ["MO", tx("澳門")],
  ["US", tx("美國")], ["CA", tx("加拿大")], ["MX", tx("墨西哥")], ["BR", tx("巴西")], ["AR", tx("阿根廷")],
  ["GB", tx("英國")], ["IE", tx("愛爾蘭")], ["FR", tx("法國")], ["DE", tx("德國")], ["IT", tx("義大利")], ["ES", tx("西班牙")],
  ["PT", tx("葡萄牙")], ["NL", tx("荷蘭")], ["BE", tx("比利時")], ["CH", tx("瑞士")], ["AT", tx("奧地利")], ["SE", tx("瑞典")],
  ["NO", tx("挪威")], ["DK", tx("丹麥")], ["FI", tx("芬蘭")], ["PL", tx("波蘭")], ["CZ", tx("捷克")], ["GR", tx("希臘")],
  ["TR", tx("土耳其")], ["AU", tx("澳洲")], ["NZ", tx("紐西蘭")], ["ZA", tx("南非")], ["AE", tx("阿聯酋")], ["IL", tx("以色列")],
]));

export function sourceUrl(source: string, country: string, year: number): string | null {
  switch (source) {
    case "tw": return `https://cdn.jsdelivr.net/gh/ruyut/TaiwanCalendar/data/${year}.json`;
    case "cn": return `https://cdn.jsdelivr.net/gh/NateScarlet/holiday-cn@master/${year}.json`;
    case "jp": return `https://date.nager.at/api/v3/publicholidays/${year}/JP`;
    case "us": return `https://date.nager.at/api/v3/publicholidays/${year}/US`;
    case "other": return `https://date.nager.at/api/v3/publicholidays/${year}/${country}`;
    case "custom": return null; // 純自訂：不下載，只用使用者匯入的 JSON
    default: return null;
  }
}

export const HOLIDAY_SOURCE_LABEL: Record<string, string> = lazyConst(() => ({
  none: tx("不使用"), tw: tx("台灣"), jp: tx("日本"), us: tx("美國"), cn: tx("中國"), custom: tx("自訂義（不下載）"), other: tx("其他國家"),
}));

const p2 = (n: number) => String(n).padStart(2, "0");

/** 接受 YYYYMMDD、YYYY-MM-DD、YYYY/M/D、ISO 時間字串；回傳 YYYY-MM-DD 或 null */
export function normalizeDate(raw: string): string | null {
  const m = /^(\d{4})[-/.]?(\d{1,2})[-/.]?(\d{1,2})/.exec(raw.trim());
  if (!m) return null;
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${m[1]}-${p2(mo)}-${p2(d)}`;
}

/**
 * 把各種節慶 JSON 統一成 HolidayEntry[]。支援：
 *  1. 陣列：[{date, name|localName|title|description, isRest|isHoliday|isOffDay, isMakeupWork}]（含台灣行事曆、Nager.Date）
 *  2. 物件含 days / holidays 陣列（如 holiday-cn 的 {days:[{name,date,isOffDay}]}）
 *  3. 對照表：{"2026-10-10": "國慶日"} 或 {"2026-10-10": {name, isRest}}
 */
export function normalizeHolidayJson(json: any): HolidayEntry[] {
  let list: any[] | null = null;
  if (Array.isArray(json)) list = json;
  else if (json && Array.isArray(json.days)) list = json.days;
  else if (json && Array.isArray(json.holidays)) list = json.holidays;
  else if (json && typeof json === "object") {
    list = Object.entries(json).map(([date, v]) => (typeof v === "string" ? { date, name: v } : { date, ...(v as object) }));
  }
  if (!list) throw new Error(tx("無法辨識的 JSON 結構"));

  const out: HolidayEntry[] = [];
  for (const it of list) {
    if (!it || typeof it !== "object") continue;
    const date = normalizeDate(String(it.date ?? it.Date ?? it.day ?? ""));
    if (!date) continue;
    const name = String(it.name ?? it.localName ?? it.title ?? it.description ?? it.summary ?? "").trim();
    const weekend = [0, 6].includes(new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))).getDay());
    let isRest = true;
    let makeup = false;
    if (typeof it.isOffDay === "boolean") { isRest = it.isOffDay; makeup = !it.isOffDay; }
    else if (typeof it.isHoliday === "boolean") { isRest = it.isHoliday; makeup = !it.isHoliday && weekend; }
    else if (typeof it.isRest === "boolean") isRest = it.isRest;
    if (typeof it.isMakeupWork === "boolean") makeup = it.isMakeupWork;
    out.push({ date, name, isRest, isMakeupWork: makeup });
  }
  if (!out.length) throw new Error(tx("找不到任何有效的日期資料（每筆需要 date 欄位）"));
  return out;
}
