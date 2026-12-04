import { moment } from "obsidian";
import { lazyConst, tx } from "../../i18n";
/** Google 日曆表單用的重複設定（對應 RRULE 常用的子集合）；其他複雜的規則原樣保留、只顯示不編輯 */
export interface RepeatForm {
  freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  interval: number;
  /** 每週：MO TU WE TH FR SA SU */
  byDay: string[];
  /** 每月：day＝每月同一天；nth＝每月第幾個星期幾（例如第二個週二，用 BYDAY=2TU） */
  monthMode: "day" | "nth";
  end: { mode: "never" | "until" | "count"; until: string; count: number };
}

export const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
export const WEEKDAY_LABEL: Record<string, string> = lazyConst(() => ({ MO: tx("一§wd"), TU: tx("二§wd"), WE: tx("三§wd"), TH: tx("四§wd"), FR: tx("五§wd"), SA: tx("六§wd"), SU: tx("日§wd") }));

export const defaultRepeat = (): RepeatForm => ({ freq: "WEEKLY", interval: 1, byDay: [], monthMode: "day", end: { mode: "never", until: "", count: 10 } });

/** 轉成 RRULE 字串；allDay＝這個活動是全天（UNTIL 要用日期格式，不然用 UTC 時間格式） */
export function toRRule(r: RepeatForm, o: { allDay: boolean; start: string }): string {
  const parts = [`FREQ=${r.freq}`];
  if (r.interval > 1) parts.push(`INTERVAL=${r.interval}`);
  if (r.freq === "WEEKLY" && r.byDay.length) parts.push(`BYDAY=${WEEKDAYS.filter((d) => r.byDay.includes(d)).join(",")}`);
  if (r.freq === "MONTHLY" && r.monthMode === "nth") {
    const d = moment(o.start.slice(0, 10), "YYYY-MM-DD");
    const n = Math.ceil(d.date() / 7);
    parts.push(`BYDAY=${n}${WEEKDAYS[(d.day() + 6) % 7]}`);
  }
  if (r.end.mode === "count" && r.end.count >= 1) parts.push(`COUNT=${Math.floor(r.end.count)}`);
  if (r.end.mode === "until" && /^\d{4}-\d{2}-\d{2}$/.test(r.end.until)) {
    parts.push(`UNTIL=${o.allDay ? r.end.until.replace(/-/g, "") : moment(`${r.end.until} 23:59:59`, "YYYY-MM-DD HH:mm:ss").utc().format("YYYYMMDD[T]HHmmss[Z]")}`);
  }
  return `RRULE:${parts.join(";")}`;
}

/** 解析 RRULE；遇到這個表單表達不了的內容（BYMONTHDAY 多值、BYSETPOS…）回傳 null */
export function parseRRule(rule: string): RepeatForm | null {
  const m = /^RRULE:(.+)$/i.exec(rule.trim());
  if (!m) return null;
  const kv: Record<string, string> = {};
  for (const p of m[1].split(";")) { const [k, v] = p.split("="); if (k && v !== undefined) kv[k.toUpperCase()] = v; }
  const allowed = new Set(["FREQ", "INTERVAL", "BYDAY", "COUNT", "UNTIL", "WKST"]);
  if (Object.keys(kv).some((k) => !allowed.has(k))) return null;
  if (!["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(kv.FREQ)) return null;
  const out = defaultRepeat();
  out.freq = kv.FREQ as RepeatForm["freq"];
  out.interval = Math.max(1, Number(kv.INTERVAL) || 1);
  if (kv.BYDAY) {
    if (out.freq === "WEEKLY") {
      const days = kv.BYDAY.split(",");
      if (!days.every((d) => WEEKDAYS.includes(d))) return null;
      out.byDay = days;
    } else if (out.freq === "MONTHLY" && /^-?\d[A-Z]{2}$/.test(kv.BYDAY)) out.monthMode = "nth";
    else return null;
  }
  if (kv.COUNT) out.end = { mode: "count", until: "", count: Number(kv.COUNT) || 1 };
  else if (kv.UNTIL) {
    const u = kv.UNTIL;
    const d = /^\d{8}$/.test(u) ? moment(u, "YYYYMMDD") : moment.utc(u, "YYYYMMDD[T]HHmmss[Z]").local();
    out.end = { mode: "until", until: d.format("YYYY-MM-DD"), count: 10 };
  }
  return out;
}

/** 一行中文摘要，顯示在表單與清單裡 */
export function describeRRule(rule: string): string {
  const r = parseRRule(rule);
  if (!r) return tx("自訂重複規則");
  // 單數（每天）與複數（每 2 天）各自一個語境標記，英文才會是 day／days
  const unit1 = { DAILY: tx("天§u1"), WEEKLY: tx("週§u1"), MONTHLY: tx("月§u1"), YEARLY: tx("年§u1") }[r.freq];
  const unitN = { DAILY: tx("天§un"), WEEKLY: tx("週§un"), MONTHLY: tx("月§un"), YEARLY: tx("年§un") }[r.freq];
  let s = r.interval > 1 ? tx("每 {0} {1}", r.interval, unitN) : tx("每{0}", unit1);
  if (r.freq === "WEEKLY" && r.byDay.length) s += tx("（週{0}）", r.byDay.map((d) => WEEKDAY_LABEL[d]).join("、"));
  if (r.freq === "MONTHLY" && r.monthMode === "nth") s += tx("（每月第幾個星期幾）");
  if (r.end.mode === "count") s += tx("，共 {0} 次", r.end.count);
  if (r.end.mode === "until") s += tx("，到 {0}", r.end.until);
  return s;
}
