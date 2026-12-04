import type { App } from "obsidian";
import { moment } from "obsidian";
import type { CalendarSettings, GoogleSettings } from "../core/settings";
import { BIRTHDAY_CALENDAR, GoogleApi } from "./google/api";
import { GoogleAuth, Http, defaultHttp } from "./google/oauth";
import type { Mirror } from "./mirror";
import type { RemoteCalendar, RemoteDraft, RemoteItem, SyncRange } from "./types";
import { tx } from "../i18n";
/** 管理器需要的外部能力（外掛本身實作；測試時用假的） */
export interface SyncHost {
  app: App;
  settings: CalendarSettings;
  saveSettings(): Promise<void>;
  refreshViews(): Promise<void>;
}

const MAX_CACHED = 4000;
const overlaps = (i: RemoteItem, r: SyncRange) => i.date <= r.to && i.endDate >= r.from;

/**
 * 連動月曆的核心：綁定、向 Google 抓取範圍內的活動／工作／生日並快取、新增修改刪除、勾選工作。
 * 顯示一律從快取讀（不會因為網路慢而卡住月曆）；缺的範圍會在背景抓，抓完再通知月曆重新整理。
 */
export class SyncManager {
  auth: GoogleAuth;
  api: GoogleApi;
  lastError = "";
  busy = false;
  calendars: RemoteCalendar[] = [];
  taskLists: RemoteCalendar[] = [];
  private items: RemoteItem[] = [];
  private fetched: { from: string; to: string; at: number }[] = [];
  private pending = new Set<string>();
  private afterRefresh: (() => Promise<void>)[] = [];
  /** 保存成筆記／雙向同步（外掛設定好之後掛上來） */
  mirror: Mirror | null = null;

  constructor(private host: SyncHost, http: Http = defaultHttp) {
    this.auth = new GoogleAuth(host.app, () => this.g, http);
    this.api = new GoogleApi(this.auth, http);
    this.loadCache();
  }

  get g(): GoogleSettings { return this.host.settings.linked.google; }

  /** 有開啟、而且已經綁定帳號 */
  active(): boolean { return this.g.enabled && this.auth.isConnected(); }

  /** 存設定（保存成筆記的同步狀態用） */
  saveHost(): Promise<void> { return this.host.saveSettings(); }

  /** 讓同步完成後可以接著做別的事（例如把結果寫成筆記） */
  onRefreshed(fn: () => Promise<void>) { this.afterRefresh.push(fn); }

  // ───────── 快取 ─────────
  private loadCache() {
    const c = this.host.settings.cache.google;
    if (!c) return;
    this.items = c.items ?? [];
    this.calendars = c.calendars ?? [];
    this.taskLists = c.taskLists ?? [];
    this.fetched = c.fetched ?? [];
  }

  private async persist() {
    if (this.items.length > MAX_CACHED) this.items = this.items.slice(-MAX_CACHED);
    this.host.settings.cache.google = { items: this.items, calendars: this.calendars, taskLists: this.taskLists, fetched: this.fetched };
    await this.host.saveSettings();
  }

  /** 登出時清掉快取，不留下別人的資料 */
  async clearCache() {
    this.items = []; this.fetched = []; this.calendars = []; this.taskLists = [];
    delete this.host.settings.cache.google;
    await this.host.saveSettings();
  }

  // ───────── 日曆清單與選擇 ─────────
  async reloadCalendars(): Promise<void> {
    if (this.g.services.calendar) this.calendars = await this.api.listCalendars();
    if (this.g.services.tasks) this.taskLists = await this.api.listTaskLists();
    await this.persist();
  }

  selectedCalendars(): RemoteCalendar[] {
    const ids = this.g.calendars.length ? this.g.calendars : this.calendars.filter((c) => c.primary).map((c) => c.id);
    const sel = this.calendars.filter((c) => ids.includes(c.id));
    const bd = this.calendars.find((c) => c.id === BIRTHDAY_CALENDAR);
    if (this.g.show.birthdays && bd && !sel.includes(bd)) sel.push(bd);
    return sel;
  }

  selectedTaskLists(): RemoteCalendar[] {
    return this.g.taskLists.length ? this.taskLists.filter((l) => this.g.taskLists.includes(l.id)) : this.taskLists;
  }

  /** 找日曆／工作清單；快取裡沒有就重新載入一次 */
  private async findList(id: string, kind: "event" | "task"): Promise<RemoteCalendar> {
    const look = () => (kind === "task" ? this.taskLists : this.calendars).find((c) => c.id === id);
    let c = look();
    if (!c) { await this.reloadCalendars(); c = look(); }
    if (!c) throw new Error(kind === "task" ? tx("找不到這個工作清單（可能已被刪除）") : tx("找不到這個日曆（可能已被刪除）"));
    return c;
  }

  // ───────── 顯示用資料 ─────────
  windowRange(): SyncRange {
    return { from: moment().subtract(this.g.windowDays.before, "days").format("YYYY-MM-DD"), to: moment().add(this.g.windowDays.after, "days").format("YYYY-MM-DD") };
  }

  private fresh(f: { at: number }): boolean {
    const min = this.g.intervalMin;
    return min <= 0 || Date.now() - f.at < min * 60_000;
  }

  covers(r: SyncRange): boolean {
    return this.fetched.some((f) => f.from <= r.from && f.to >= r.to && this.fresh(f));
  }

  /** 某一天要顯示的項目（依「顯示」設定與選擇的日曆過濾；全天的排前面，其餘依開始時間） */
  itemsOn(date: string): RemoteItem[] {
    const g = this.g;
    if (!g.enabled) return [];
    const calIds = new Set(this.selectedCalendars().map((c) => c.id));
    const listIds = new Set(this.selectedTaskLists().map((l) => l.id));
    const out = this.items.filter((i) => {
      if (i.status === "cancelled" || i.date > date || i.endDate < date) return false;
      if (i.kind === "task") return g.show.tasks && listIds.has(i.calendarId);
      if (!calIds.has(i.calendarId)) return false;
      return i.kind === "birthday" ? g.show.birthdays : g.show.events;
    });
    return out.sort((a, b) => Number(!a.allDay) - Number(!b.allDay) || a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title));
  }

  /** 範圍內（含）的所有項目，給下方清單用 */
  itemsIn(r: SyncRange): RemoteItem[] {
    const out: RemoteItem[] = [];
    const seen = new Set<string>();
    for (let d = moment(r.from, "YYYY-MM-DD"); !d.isAfter(moment(r.to, "YYYY-MM-DD"), "day"); d = d.add(1, "days")) {
      for (const i of this.itemsOn(d.format("YYYY-MM-DD"))) { const k = `${i.calendarId}|${i.id}`; if (!seen.has(k)) { seen.add(k); out.push(i); } }
    }
    return out;
  }

  // ───────── 同步 ─────────
  /** 月曆要用到某個範圍：快取沒有（或太舊）就在背景抓，抓完會通知月曆重新整理；不會卡住畫面 */
  request(r: SyncRange) {
    if (!this.active() || this.covers(r)) return;
    const key = `${r.from}~${r.to}`;
    if (this.pending.has(key)) return;
    this.pending.add(key);
    void this.refresh(r).finally(() => this.pending.delete(key));
  }

  async refresh(range: SyncRange = this.windowRange()): Promise<boolean> {
    if (!this.active()) return false;
    if (this.busy) return false;
    this.busy = true;
    try {
      if (!this.calendars.length && !this.taskLists.length) await this.reloadCalendars();
      const fresh: RemoteItem[] = [];
      if (this.g.services.calendar) for (const c of this.selectedCalendars()) fresh.push(...(await this.api.listEvents(c, range, true)));
      if (this.g.services.tasks) for (const l of this.selectedTaskLists()) fresh.push(...(await this.api.listTasks(l, range)));
      // 這個範圍內的舊資料整批換成剛抓到的，其他範圍的保留
      const freshCals = new Set([...this.selectedCalendars().map((c) => c.id), ...this.selectedTaskLists().map((l) => l.id)]);
      this.items = this.items.filter((i) => !(freshCals.has(i.calendarId) && overlaps(i, range))).concat(fresh);
      // 保存成筆記要用「活動本身」（重複活動只算一個），另外抓一份不展開的
      const forMirror: RemoteItem[] = [];
      if (this.mirror?.enabled()) {
        if (this.g.services.calendar) for (const c of this.selectedCalendars()) if (!c.readOnly || c.id === BIRTHDAY_CALENDAR) forMirror.push(...(await this.api.listEvents(c, range, false)));
        forMirror.push(...fresh.filter((i) => i.kind === "task"));
      }
      this.fetched = [...this.fetched.filter((f) => !(f.from >= range.from && f.to <= range.to)), { ...range, at: Date.now() }];
      this.lastError = "";
      this.g.lastSync = new Date().toISOString();
      await this.persist();
      if (this.mirror?.enabled()) await this.mirror.syncAll(forMirror);
      for (const fn of this.afterRefresh) await fn();
      await this.host.refreshViews();
      return true;
    } catch (e) {
      this.lastError = (e as Error).message;
      return false;
    } finally { this.busy = false; }
  }

  /** 立即同步（設定頁的按鈕、指令、自動同步都走這裡）：重抓今天前後的範圍 */
  async syncNow(): Promise<boolean> {
    this.fetched = [];
    return this.refresh(this.windowRange());
  }

  // ───────── 新增、修改、刪除 ─────────
  private upsert(item: RemoteItem) {
    this.items = this.items.filter((i) => !(i.id === item.id && i.calendarId === item.calendarId)).concat(item);
  }

  /** 預設要用的日曆／工作清單編號（沒有設定就用主要日曆／第一個工作清單） */
  defaultListId(kind: "event" | "task" | "birthday"): string {
    if (kind === "task") return this.taskLists.find((l) => l.id === this.g.defaults.taskListId)?.id ?? this.taskLists[0]?.id ?? "";
    if (kind === "birthday") return this.calendars.find((c) => c.primary)?.id ?? "";
    return this.calendars.find((c) => c.id === this.g.defaults.calendarId)?.id ?? this.calendars.find((c) => c.primary)?.id ?? "";
  }

  async create(d: RemoteDraft, opts: { quiet?: boolean } = {}): Promise<RemoteItem> {
    const list = await this.findList(d.calendarId, d.kind === "task" ? "task" : "event");
    if (list.readOnly) throw new Error(tx("「{0}」是唯讀的，不能新增", list.name));
    const item = d.kind === "task" ? await this.api.createTask(list, d) : await this.api.createEvent(list, d);
    this.upsert(item);
    await this.persist();
    if (!opts.quiet) { await this.mirror?.onChanged(item); for (const fn of this.afterRefresh) await fn(); await this.host.refreshViews(); }
    return item;
  }

  async update(item: RemoteItem, d: RemoteDraft, opts: { quiet?: boolean } = {}): Promise<RemoteItem> {
    if (item.readOnly) throw new Error(tx("這個項目是唯讀的，不能修改"));
    const list = await this.findList(item.calendarId, item.kind === "task" ? "task" : "event");
    const next = item.kind === "task" ? await this.api.updateTask(list, item.id, d) : await this.api.updateEvent(list, item.id, d);
    this.upsert(next);
    await this.persist();
    if (!opts.quiet) { await this.mirror?.onChanged(next); for (const fn of this.afterRefresh) await fn(); await this.host.refreshViews(); }
    return next;
  }

  /** 雙向同步：把筆記裡的修改推回 Google（不觸發再寫一次筆記） */
  async pushDraft(item: RemoteItem, d: RemoteDraft): Promise<RemoteItem> { return this.update(item, d, { quiet: true }); }

  async remove(item: RemoteItem): Promise<void> {
    if (item.readOnly) throw new Error(tx("這個項目是唯讀的，不能刪除"));
    if (item.kind === "task") await this.api.deleteTask(item.calendarId, item.id); else await this.api.deleteEvent(item.calendarId, item.id);
    this.items = this.items.filter((i) => !(i.id === item.id && i.calendarId === item.calendarId));
    await this.persist();
    await this.mirror?.onRemoved(item);
    await this.host.refreshViews();
  }

  /** 重複活動的「整個系列」只更新標題、說明、地點（不動時間，避免把整個系列移到這一次的日期） */
  async updateSeries(item: RemoteItem, f: { title: string; description: string; location: string }): Promise<void> {
    const list = await this.findList(item.calendarId, "event");
    await this.api.patchEvent(list, item.recurringEventId || item.id, { summary: f.title, description: f.description, location: f.location });
    await this.syncNow();
  }

  /** 刪除重複活動的整個系列 */
  async removeSeries(item: RemoteItem): Promise<void> {
    await this.api.deleteEvent(item.calendarId, item.recurringEventId || item.id);
    await this.syncNow();
  }

  /** 到了設定的間隔才同步（外掛每分鐘呼叫一次） */
  async tick(): Promise<void> {
    if (!this.active() || this.g.intervalMin <= 0 || this.busy) return;
    if (!this.g.lastSync || Date.now() - Date.parse(this.g.lastSync) >= this.g.intervalMin * 60_000) await this.syncNow();
  }

  /** 勾選／取消勾選 Google 工作 */
  async toggleTask(item: RemoteItem): Promise<RemoteItem> {
    const list = await this.findList(item.calendarId, "task");
    const next = await this.api.updateTask(list, item.id, { kind: "task", calendarId: item.calendarId, title: item.title, description: item.description, location: "", allDay: true, start: item.date, end: item.date, recurrence: [], reminderMin: null, colorId: "", done: !item.done });
    this.upsert(next);
    await this.persist();
    await this.mirror?.onChanged(next);
    for (const fn of this.afterRefresh) await fn();
    await this.host.refreshViews();
    return next;
  }

  /** 解除綁定並清掉快取 */
  async disconnect() {
    await this.auth.disconnect();
    await this.clearCache();
    await this.host.refreshViews();
  }
}
