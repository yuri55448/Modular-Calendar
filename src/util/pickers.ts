import { moment } from "obsidian";
import { renderMiniCalendar } from "./mini-calendar";
import { tx } from "../i18n";
/**
 * 日期欄位：可以直接輸入，也可以點快速按鈕（‹ › 前後一天、今天、明天、下週、下個月、月底），或按 📅 展開小月曆點選。
 * onChange 每次改變都會被呼叫（輸入中也是）。
 */
export function dateField(parent: HTMLElement, value: string, onChange: (v: string) => void): HTMLInputElement {
  const box = parent.createDiv({ cls: "dcal-datefield" });
  const line = box.createDiv({ cls: "dcal-form-row" });
  const field = line.createEl("input", { type: "text", attr: { placeholder: "YYYY-MM-DD" } }) as HTMLInputElement;
  field.value = value;
  const cal = box.createDiv({ cls: "dcal-mc dcal-hidden" });
  let open = false;
  const drawCal = () => renderMiniCalendar(cal, { value: field.value.trim(), onPick: (iso) => set(iso) });
  const set = (v: string) => { field.value = v; onChange(v); if (open) drawCal(); };
  field.oninput = () => onChange(field.value.trim());
  const base = () => { const m = moment(field.value.trim(), "YYYY-MM-DD", true); return m.isValid() ? m : moment(); };
  const chips = box.createDiv({ cls: "dcal-form-row" });
  const chip = (label: string, title: string, fn: () => any) => { chips.createEl("button", { cls: "dcal-chipbtn", text: label, attr: { title } }).onclick = () => set(fn().format("YYYY-MM-DD")); };
  chip("‹", tx("前一天"), () => base().subtract(1, "days"));
  chip("›", tx("後一天"), () => base().add(1, "days"));
  chip(tx("今天"), tx("今天"), () => moment());
  chip(tx("明天"), tx("明天"), () => moment().add(1, "days"));
  chip(tx("下週"), tx("7 天後"), () => moment().add(7, "days"));
  chip(tx("下個月"), tx("一個月後"), () => moment().add(1, "months"));
  chip(tx("月底"), tx("這個月的最後一天"), () => base().endOf("month"));
  chips.createEl("button", { cls: "dcal-chipbtn", text: "📅", attr: { title: tx("用小月曆選") } }).onclick = () => { open = !open; cal.toggleClass("dcal-hidden", !open); if (open) drawCal(); };
  return field;
}

/** 單一時間（HH:mm）欄位：常用時間按鈕、時間選擇器，或直接輸入 */
export function timeField(parent: HTMLElement, value: string, onChange: (v: string) => void): HTMLInputElement {
  const box = parent.createDiv({ cls: "dcal-timefield" });
  const field = box.createEl("input", { type: "text", attr: { placeholder: "HH:mm" } }) as HTMLInputElement;
  field.value = value;
  const btns: Record<string, HTMLElement> = {};
  const mark = () => { for (const [t, b] of Object.entries(btns)) b.toggleClass("is-on", field.value.trim() === t); };
  const set = (v: string) => { field.value = v; onChange(v); mark(); };
  field.oninput = () => { onChange(field.value.trim()); mark(); };
  const chips = box.createDiv({ cls: "dcal-form-row" });
  for (const t of ["06:00", "08:00", "09:00", "10:00", "12:00", "14:00", "18:00", "20:00", "22:00"]) {
    const b = chips.createEl("button", { cls: "dcal-chipbtn", text: t });
    btns[t] = b;
    b.onclick = () => set(t);
  }
  const pick = chips.createEl("input", { type: "time" }) as HTMLInputElement;
  chips.createEl("button", { cls: "dcal-chipbtn", text: tx("套用") }).onclick = () => { if (/^([01]\d|2[0-3]):[0-5]\d$/.test(pick.value)) set(pick.value); };
  mark();
  return field;
}
