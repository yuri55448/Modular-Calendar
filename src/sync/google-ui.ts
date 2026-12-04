import { App, Modal, Notice, moment } from "obsidian";
import type { Moment } from "moment";
import type ModularCalendarPlugin from "../main";
import { dateField, timeField } from "../util/pickers";
import { EVENT_COLORS, EVENT_COLOR_NAMES, itemToDraft } from "./google/api";
import { RepeatForm, WEEKDAYS, WEEKDAY_LABEL, defaultRepeat, describeRRule, parseRRule, toRRule } from "./google/rrule";
import type { RemoteCalendar, RemoteDraft, RemoteItem, RemoteKind } from "./types";
import { lazyConst, tx, sx } from "../i18n";
const KIND_LABEL: Record<RemoteKind, string> = lazyConst(() => ({ event: tx("活動"), task: tx("工作"), birthday: tx("生日") }));
const REMINDERS: [string, number | null][] = lazyConst(() => ([[tx("使用日曆的預設提醒"), null], [tx("不提醒"), -1], [tx("活動開始時"), 0], [tx("10 分鐘前"), 10], [tx("30 分鐘前"), 30], [tx("1 小時前"), 60], [tx("1 天前"), 1440]]));

/**
 * 新增／編輯 Google 活動、工作、生日：欄位與邏輯照 Google 日曆——
 * 活動：標題、全天、起訖日期時間、重複（每天／週／月／年、每隔幾、週幾、結束方式）、地點、說明、提醒、顏色、選哪個日曆；
 * 工作：標題、到期日、說明、選哪個工作清單、已完成；
 * 生日：標題、日期（每年重複的全天活動，只能建立在主要日曆）。
 */
export class GoogleItemModal extends Modal {
  kind: RemoteKind;
  d: RemoteDraft;
  rep: RepeatForm | null = null;
  /** 重複規則是這個表單表達不了的（保持原樣，不能在這裡改） */
  rawRule = "";
  scope: "this" | "series" = "this";
  private body!: HTMLElement;
  errBox!: HTMLElement;
  private busy = false;
  private item?: RemoteItem;

  constructor(app: App, private plugin: ModularCalendarPlugin, o: { date?: Moment; kind?: RemoteKind; item?: RemoteItem }) {
    super(app);
    const m = this.plugin.sync!;
    this.item = o.item;
    if (o.item) {
      this.kind = o.item.kind;
      this.d = itemToDraft(o.item);
      if (o.item.recurrence.length) {
        this.rep = parseRRule(o.item.recurrence[0]);
        if (!this.rep) this.rawRule = o.item.recurrence[0];
      }
    } else {
      this.kind = o.kind ?? "event";
      const date = (o.date ?? moment()).format("YYYY-MM-DD");
      const def = m.g.defaults;
      this.d = { kind: this.kind, calendarId: "", title: "", description: "", location: "", allDay: false, start: this.kind === "event" ? `${date} 09:00` : date, end: this.kind === "event" ? `${date} 10:00` : date, recurrence: [], reminderMin: def.reminderMin, colorId: "", done: false };
      this.d.calendarId = this.defaultList(this.kind);
    }
  }

  private writable(kind: RemoteKind): RemoteCalendar[] {
    const m = this.plugin.sync!;
    return kind === "task" ? m.taskLists : m.calendars.filter((c) => !c.readOnly);
  }

  private defaultList(kind: RemoteKind): string {
    const m = this.plugin.sync!;
    const list = this.writable(kind);
    if (kind === "task") return list.find((l) => l.id === m.g.defaults.taskListId)?.id ?? list[0]?.id ?? "";
    if (kind === "birthday") return list.find((c) => c.primary)?.id ?? list[0]?.id ?? "";
    return list.find((c) => c.id === m.g.defaults.calendarId)?.id ?? list.find((c) => c.primary)?.id ?? list[0]?.id ?? "";
  }

  // 開始／結束拆成日期與時間（表單的欄位），存檔時再合併
  private part(which: "start" | "end", p: "date" | "time"): string {
    const v = this.d[which];
    return p === "date" ? v.slice(0, 10) : v.slice(11, 16);
  }
  private setPart(which: "start" | "end", p: "date" | "time", val: string) {
    const date = p === "date" ? val : this.part(which, "date");
    const time = p === "time" ? val : this.part(which, "time");
    this.d[which] = this.d.allDay || this.kind !== "event" ? date : `${date} ${time}`;
  }

  onOpen() {
    this.modalEl.addClass("dcal-resizable");
    this.titleEl.setText(`${this.item ? tx("編輯") : tx("新增")} Google ${KIND_LABEL[this.kind]}`);
    this.contentEl.addClass("dcal-form");
    this.body = this.contentEl.createDiv();
    this.errBox = this.contentEl.createDiv({ cls: "dcal-hint is-warn" });
    this.render();
  }

  /** 依目前的種類、全天、重複選項重畫整個表單（欄位內容都存在 this.d，不會因為重畫而遺失） */
  render() {
    const b = this.body;
    b.empty();
    const label = (t: string) => b.createEl("div", { cls: "dcal-form-label", text: t });
    const row = (t: string) => { label(t); return b.createDiv({ cls: "dcal-form-row" }); };
    const input = (t: string, value: string, on: (v: string) => void, placeholder = "") => {
      label(t);
      const i = b.createEl("input", { cls: "dcal-namefield", type: "text", attr: { placeholder } }) as HTMLInputElement;
      i.value = value; i.oninput = () => on(i.value);
      return i;
    };
    const select = (t: string, opts: [string, string][], value: string, on: (v: string) => void, disabled = false) => {
      label(t);
      const s = b.createEl("select", { cls: "dcal-namefield" }) as HTMLSelectElement;
      for (const [v, l] of opts) s.createEl("option", { text: l, attr: { value: v } });
      s.value = value; s.onchange = () => on(s.value); if (disabled) s.disabled = true;
      return s;
    };

    // 種類（新增時才能選）
    if (!this.item) {
      const k = select(tx("種類"), [["event", tx("活動")], ["task", tx("工作")], ["birthday", tx("生日")]], this.kind, (v) => {
        this.kind = v as RemoteKind; this.d.kind = this.kind;
        this.d.calendarId = this.defaultList(this.kind);
        const date = this.part("start", "date");
        this.d.start = this.kind === "event" && !this.d.allDay ? `${date} ${this.part("start", "time") || "09:00"}` : date;
        this.d.end = this.kind === "event" && !this.d.allDay ? `${this.part("end", "date") || date} ${this.part("end", "time") || "10:00"}` : (this.part("end", "date") || date);
        this.titleEl.setText(tx("新增 Google {0}", KIND_LABEL[this.kind]));
        this.render();
      });
      k.addClass("dcal-g-kind");
    }
    input(tx("標題"), this.d.title, (v) => { this.d.title = v; }, this.kind === "task" ? tx("例如：寄信給老王") : this.kind === "birthday" ? tx("例如：小明") : tx("新增活動標題"));

    // 日曆／工作清單
    const lists = this.writable(this.kind);
    const readOnlyEdit = !!this.item;
    select(this.kind === "task" ? tx("工作清單") : tx("日曆"), lists.length ? lists.map((c) => [c.id, c.name] as [string, string]) : [["", tx("（沒有可用的，請先到設定載入日曆）")]], this.d.calendarId, (v) => { this.d.calendarId = v; }, readOnlyEdit || this.kind === "birthday");

    // 日期時間
    if (this.kind === "event") {
      const ad = b.createDiv({ cls: "dcal-form-row" });
      const cb = ad.createEl("input", { type: "checkbox" }) as HTMLInputElement;
      (cb as any).checked = this.d.allDay;
      ad.createSpan({ text: tx(" 全天") });
      cb.onchange = () => {
        this.d.allDay = !!(cb as any).checked;
        const sd = this.part("start", "date"), ed = this.part("end", "date") || sd;
        this.d.start = this.d.allDay ? sd : `${sd} ${this.part("start", "time") || "09:00"}`;
        this.d.end = this.d.allDay ? ed : `${ed} ${this.part("end", "time") || "10:00"}`;
        this.render();
      };
    }
    dateField(row(this.kind === "task" ? tx("到期日") : this.kind === "birthday" ? tx("日期") : tx("開始日期")), this.part("start", "date"), (v) => this.setPart("start", "date", v));
    if (this.kind === "event" && !this.d.allDay) timeField(row(tx("開始時間")), this.part("start", "time"), (v) => this.setPart("start", "time", v));
    if (this.kind === "event") {
      dateField(row(tx("結束日期")), this.part("end", "date"), (v) => this.setPart("end", "date", v));
      if (!this.d.allDay) timeField(row(tx("結束時間")), this.part("end", "time"), (v) => this.setPart("end", "time", v));
    }

    // 重複（只有活動；重複活動的其中一次不能在這裡改規則）
    if (this.kind === "event") this.renderRepeat(b, label);
    if (this.kind === "birthday") b.createEl("div", { cls: "dcal-form-help", text: tx("生日會每年重複（全天活動），只能建立在主要日曆。") });

    if (this.kind === "event") input(tx("地點"), this.d.location, (v) => { this.d.location = v; }, tx("新增地點"));
    label(tx("說明"));
    const ta = b.createEl("textarea", { cls: "dcal-namefield", attr: { rows: "3" } }) as HTMLTextAreaElement;
    ta.value = this.d.description; ta.oninput = () => { this.d.description = ta.value; };

    if (this.kind === "event") {
      select(tx("提醒"), REMINDERS.map(([l, v]) => [String(v), l] as [string, string]), String(this.d.reminderMin), (v) => { this.d.reminderMin = v === "null" ? null : Number(v); });
      select(tx("顏色"), [["", tx("日曆的預設顏色")], ...Object.keys(EVENT_COLORS).map((k) => [k, EVENT_COLOR_NAMES[k]] as [string, string])], this.d.colorId, (v) => { this.d.colorId = v; });
    }
    if (this.kind === "task") {
      const dn = b.createDiv({ cls: "dcal-form-row" });
      const cb = dn.createEl("input", { type: "checkbox" }) as HTMLInputElement;
      (cb as any).checked = this.d.done;
      dn.createSpan({ text: tx(" 已完成") });
      cb.onchange = () => { this.d.done = !!(cb as any).checked; };
    }

    // 按鈕
    const btns = b.createDiv({ cls: "dcal-modal-btns" });
    if (this.item) {
      if (this.item.link) btns.createEl("button", { text: tx("在 Google 開啟") }).onclick = () => { window.open(this.item!.link); };
      const del = btns.createEl("button", { text: this.item.recurringEventId ? tx("刪除這一次") : tx("刪除"), cls: "mod-warning" });
      del.onclick = () => { void this.remove(false); };
      if (this.item.recurringEventId) btns.createEl("button", { text: tx("刪除整個系列"), cls: "mod-warning" }).onclick = () => { void this.remove(true); };
    }
    const ok = btns.createEl("button", { text: this.item ? tx("儲存") : tx("建立"), cls: "mod-cta" });
    ok.onclick = () => { void this.submit(); };
    btns.createEl("button", { text: tx("取消") }).onclick = () => this.close();
  }

  private renderRepeat(b: HTMLElement, label: (t: string) => HTMLElement) {
    const instance = !!this.item?.recurringEventId;
    if (instance) {
      label(tx("重複"));
      b.createEl("div", { cls: "dcal-form-help", text: tx("這是重複活動的其中一次。") });
      const s = b.createEl("select", { cls: "dcal-namefield" }) as HTMLSelectElement;
      s.createEl("option", { text: tx("只修改這一次（日期、時間、所有欄位）"), attr: { value: "this" } });
      s.createEl("option", { text: tx("整個系列（只更新標題、說明、地點）"), attr: { value: "series" } });
      s.value = this.scope; s.onchange = () => { this.scope = s.value as "this" | "series"; };
      return;
    }
    if (this.rawRule) {
      label(tx("重複"));
      b.createEl("div", { cls: "dcal-form-help", text: tx("自訂的重複規則（這個表單不能編輯，會保持原樣）：{0}", this.rawRule) });
      return;
    }
    label(tx("重複"));
    const row = b.createDiv({ cls: "dcal-form-row" });
    const sel = row.createEl("select") as HTMLSelectElement;
    for (const [v, l] of [["none", tx("不重複")], ["DAILY", tx("每天")], ["WEEKLY", tx("每週")], ["MONTHLY", tx("每月")], ["YEARLY", tx("每年")]]) sel.createEl("option", { text: l, attr: { value: v } });
    sel.value = this.rep ? this.rep.freq : "none";
    sel.onchange = () => {
      if (sel.value === "none") this.rep = null;
      else { this.rep = this.rep ?? defaultRepeat(); this.rep.freq = sel.value as RepeatForm["freq"]; if (this.rep.freq === "WEEKLY" && !this.rep.byDay.length) this.rep.byDay = [WEEKDAYS[(moment(this.part("start", "date"), "YYYY-MM-DD").day() + 6) % 7]]; }
      this.render();
    };
    if (!this.rep) return;
    const r = this.rep;
    row.createSpan({ text: tx("每隔") });
    const n = row.createEl("input", { cls: "dcal-narrow", type: "text", attr: { type: "number", min: "1" } }) as HTMLInputElement;
    n.value = String(r.interval); n.oninput = () => { r.interval = Math.max(1, Number(n.value) || 1); };
    row.createSpan({ text: { DAILY: tx("天§un"), WEEKLY: tx("週§un"), MONTHLY: tx("個月"), YEARLY: tx("年§un") }[r.freq] });
    if (r.freq === "WEEKLY") {
      label(tx("星期"));
      const w = b.createDiv({ cls: "dcal-form-row" });
      for (const d of WEEKDAYS) {
        const btn = w.createEl("button", { cls: r.byDay.includes(d) ? "dcal-chipbtn is-on" : "dcal-chipbtn", text: WEEKDAY_LABEL[d] });
        btn.onclick = () => { const i = r.byDay.indexOf(d); if (i >= 0) r.byDay.splice(i, 1); else r.byDay.push(d); btn.toggleClass("is-on", i < 0); };
      }
    }
    if (r.freq === "MONTHLY") {
      const ms = b.createEl("select", { cls: "dcal-namefield" }) as HTMLSelectElement;
      ms.createEl("option", { text: tx("每月的同一天"), attr: { value: "day" } });
      ms.createEl("option", { text: tx("每月的同一個星期幾（例如第二個週二）"), attr: { value: "nth" } });
      ms.value = r.monthMode; ms.onchange = () => { r.monthMode = ms.value as "day" | "nth"; };
    }
    label(tx("結束"));
    const e = b.createDiv({ cls: "dcal-form-row" });
    const es = e.createEl("select") as HTMLSelectElement;
    for (const [v, l] of [["never", tx("永不")], ["until", tx("在指定日期")], ["count", tx("重複幾次後")]]) es.createEl("option", { text: l, attr: { value: v } });
    es.value = r.end.mode;
    es.onchange = () => { r.end.mode = es.value as RepeatForm["end"]["mode"]; if (r.end.mode === "until" && !r.end.until) r.end.until = this.part("start", "date"); this.render(); };
    if (r.end.mode === "until") dateField(e, r.end.until, (v) => { r.end.until = v; });
    if (r.end.mode === "count") {
      const c = e.createEl("input", { cls: "dcal-narrow", type: "text", attr: { type: "number", min: "1" } }) as HTMLInputElement;
      c.value = String(r.end.count); c.oninput = () => { r.end.count = Math.max(1, Number(c.value) || 1); };
      e.createSpan({ text: tx("次") });
    }
    b.createEl("div", { cls: "dcal-form-summary", text: tx("重複：{0}", describeRRule(toRRule(r, { allDay: this.d.allDay, start: this.d.start }))) });
  }

  /** 檢查表單，沒問題回傳 null */
  validate(): string | null {
    const d = this.d;
    if (!d.title.trim()) return tx("請輸入標題");
    if (!d.calendarId) return this.kind === "task" ? tx("沒有可用的工作清單") : tx("沒有可用的日曆");
    const ymd = /^\d{4}-\d{2}-\d{2}$/, ymdhm = /^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$/;
    const timed = this.kind === "event" && !d.allDay;
    if (!(timed ? ymdhm : ymd).test(d.start)) return timed ? tx("開始日期或時間格式不正確（日期 YYYY-MM-DD、時間 HH:mm）") : tx("日期格式不正確（YYYY-MM-DD）");
    if (this.kind === "event") {
      if (!(timed ? ymdhm : ymd).test(d.end)) return timed ? tx("結束日期或時間格式不正確") : tx("結束日期格式不正確（YYYY-MM-DD）");
      const f = timed ? "YYYY-MM-DD HH:mm" : "YYYY-MM-DD";
      if (moment(d.end, f).isBefore(moment(d.start, f))) return tx("結束時間不能早於開始時間");
    }
    if (this.rep?.end.mode === "until" && !ymd.test(this.rep.end.until)) return tx("重複的結束日期格式不正確（YYYY-MM-DD）");
    return null;
  }

  private draftToSend(): RemoteDraft {
    const d = { ...this.d, kind: this.kind, title: this.d.title.trim() };
    if (this.kind !== "event") { d.allDay = true; d.end = d.start.slice(0, 10); d.recurrence = []; }
    else if (this.rep) d.recurrence = [toRRule(this.rep, { allDay: d.allDay, start: d.start })];
    else if (this.rawRule) d.recurrence = [this.rawRule];
    else d.recurrence = [];
    return d;
  }

  async submit(): Promise<boolean> {
    if (this.busy) return false;
    const err = this.validate();
    if (err) { this.errBox.setText(`⚠ ${err}`); return false; }
    this.errBox.setText("");
    const m = this.plugin.sync!;
    this.busy = true;
    try {
      const draft = this.draftToSend();
      if (this.item) {
        if (this.item.recurringEventId && this.scope === "series") await m.updateSeries(this.item, draft);
        else await m.update(this.item, draft);
      } else await m.create(draft);
      new Notice(`${this.item ? tx("已更新") : tx("已建立")} Google ${KIND_LABEL[this.kind]}`);
      this.close();
      return true;
    } catch (e) {
      const msg = tx("Google 回應：{0}", (e as Error).message);
      this.errBox.setText(msg);
      new Notice(msg);
      return false;
    } finally { this.busy = false; }
  }

  async remove(series: boolean): Promise<void> {
    if (!this.item || this.busy) return;
    const m = this.plugin.sync!;
    this.busy = true;
    try {
      if (series) await m.removeSeries(this.item); else await m.remove(this.item);
      new Notice(sx("已刪除 Google {0}", KIND_LABEL[this.kind]));
      this.close();
    } catch (e) {
      const msg = tx("Google 回應：{0}", (e as Error).message);
      this.errBox.setText(msg);
      new Notice(msg);
    } finally { this.busy = false; }
  }
}
