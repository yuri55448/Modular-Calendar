import { moment } from "obsidian";
import type { RemoteCalendar, RemoteDraft, RemoteItem, SyncRange } from "../types";
import { Http, defaultHttp } from "./oauth";
import { lazyConst, tx } from "../../i18n";
export const CAL = "https://www.googleapis.com/calendar/v3";
export const TASKS = "https://tasks.googleapis.com/tasks/v1";
/** Google 的「聯絡人的生日」日曆（唯讀） */
export const BIRTHDAY_CALENDAR = "addressbook#contacts@group.v.calendar.google.com";

/** Google 日曆活動顏色編號 1–11 */
export const EVENT_COLORS: Record<string, string> = {
  "1": "#a4bdfc", "2": "#7ae7bf", "3": "#dbadff", "4": "#ff887c", "5": "#fbd75b", "6": "#ffb878",
  "7": "#46d6db", "8": "#e1e1e1", "9": "#5484ed", "10": "#51b749", "11": "#dc2127",
};
export const EVENT_COLOR_NAMES: Record<string, string> = lazyConst(() => ({
  "1": tx("薰衣草"), "2": tx("鼠尾草"), "3": tx("葡萄"), "4": tx("火鶴"), "5": tx("香蕉"), "6": tx("橘子"), "7": tx("孔雀藍"), "8": tx("石墨"), "9": tx("藍莓"), "10": tx("羅勒"), "11": tx("番茄"),
}));

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export interface TokenSource { accessToken(force?: boolean): Promise<string>; }

const day = (m: any) => m.format("YYYY-MM-DD");
const isoStart = (d: string) => moment(d, "YYYY-MM-DD").startOf("day").toISOString();
const isoEnd = (d: string) => moment(d, "YYYY-MM-DD").endOf("day").toISOString();

// ───────── 轉換：Google 的資料 ⇄ RemoteItem／RemoteDraft ─────────

export function eventToItem(e: any, cal: RemoteCalendar): RemoteItem {
  const allDay = !!e.start?.date;
  const s: string = e.start?.date ?? e.start?.dateTime ?? "";
  const en: string = e.end?.date ?? e.end?.dateTime ?? "";
  let date = "", endDate = "", startTime = "", endTime = "";
  if (allDay) {
    date = s;
    endDate = en ? day(moment(en, "YYYY-MM-DD").subtract(1, "days")) : s;      // Google 的全天活動結束日「不含」
    if (endDate < date) endDate = date;
  } else if (s) {
    const ms = moment(s);
    const me = moment(en || s);
    date = day(ms);
    endDate = day(me);
    if (me.format("HH:mm") === "00:00" && endDate > date) endDate = day(me.clone().subtract(1, "days"));
    startTime = ms.format("HH:mm");
    endTime = me.format("HH:mm");
  }
  const birthday = e.eventType === "birthday" || cal.id === BIRTHDAY_CALENDAR;
  return {
    provider: "google", id: String(e.id ?? ""), calendarId: cal.id, kind: birthday ? "birthday" : "event",
    title: String(e.summary ?? ""), description: String(e.description ?? ""), location: String(e.location ?? ""),
    allDay, start: s, end: en, date, endDate, startTime, endTime,
    recurrence: Array.isArray(e.recurrence) ? e.recurrence.map(String) : [], recurringEventId: String(e.recurringEventId ?? ""),
    color: (e.colorId && EVENT_COLORS[e.colorId]) || cal.color, done: false,
    etag: String(e.etag ?? ""), updated: String(e.updated ?? ""), link: String(e.htmlLink ?? ""), status: String(e.status ?? "confirmed"),
    readOnly: cal.readOnly || cal.id === BIRTHDAY_CALENDAR,
  };
}

export function taskToItem(t: any, list: RemoteCalendar): RemoteItem {
  const due = t.due ? String(t.due).slice(0, 10) : "";
  return {
    provider: "google", id: String(t.id ?? ""), calendarId: list.id, kind: "task",
    title: String(t.title ?? ""), description: String(t.notes ?? ""), location: "", allDay: true,
    start: due, end: due, date: due, endDate: due, startTime: "", endTime: "", recurrence: [], recurringEventId: "",
    color: list.color, done: t.status === "completed", etag: String(t.etag ?? ""), updated: String(t.updated ?? ""),
    link: String(t.webViewLink ?? t.selfLink ?? ""), status: t.deleted ? "cancelled" : "confirmed", readOnly: false,
  };
}

const timeZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } };

/** 表單內容 → 要送給 Google 的活動（全天活動的結束日在表單裡是「含」，送出時要加一天） */
export function draftToEventBody(d: RemoteDraft): Record<string, any> {
  const birthday = d.kind === "birthday";
  const allDay = d.allDay || birthday;
  let start: any, end: any;
  if (allDay) {
    const s = d.start.slice(0, 10);
    const e = birthday ? s : (d.end || d.start).slice(0, 10);
    start = { date: s };
    end = { date: day(moment(e, "YYYY-MM-DD").add(1, "days")) };
  } else {
    const ms = moment(d.start, "YYYY-MM-DD HH:mm");
    const me = d.end ? moment(d.end, "YYYY-MM-DD HH:mm") : ms.clone().add(1, "hours");
    start = { dateTime: ms.format(), timeZone: timeZone() };
    end = { dateTime: me.format(), timeZone: timeZone() };
  }
  const body: Record<string, any> = { summary: d.title, description: d.description, location: d.location, start, end };
  body.recurrence = birthday ? ["RRULE:FREQ=YEARLY"] : d.recurrence;
  // reminderMin：null＝用日曆預設；-1＝不提醒；其他＝幾分鐘前彈出通知
  body.reminders = d.reminderMin === null ? { useDefault: true } : d.reminderMin < 0 ? { useDefault: false, overrides: [] } : { useDefault: false, overrides: [{ method: "popup", minutes: d.reminderMin }] };
  if (d.colorId) body.colorId = d.colorId;
  if (birthday) { body.eventType = "birthday"; body.birthdayProperties = { type: "birthday" }; body.transparency = "transparent"; }
  return body;
}

export function draftToTaskBody(d: RemoteDraft): Record<string, any> {
  const body: Record<string, any> = { title: d.title, notes: d.description, status: d.done ? "completed" : "needsAction" };
  if (d.start) body.due = `${d.start.slice(0, 10)}T00:00:00.000Z`;
  if (!d.done) body.completed = null;
  return body;
}

/** 已有的項目 → 表單內容（編輯用） */
export function itemToDraft(i: RemoteItem): RemoteDraft {
  const start = i.allDay ? i.date : `${i.date} ${i.startTime}`;
  const end = i.allDay ? i.endDate : `${i.endDate} ${i.endTime}`;
  return { kind: i.kind, calendarId: i.calendarId, title: i.title, description: i.description, location: i.location, allDay: i.allDay, start, end, recurrence: i.recurrence, reminderMin: null, colorId: "", done: i.done };
}

// ───────── REST ─────────

/** Google Calendar API v3 與 Tasks API v1 的薄包裝；所有網路請求都從這裡出去（透過傳進來的 http，方便測試） */
export class GoogleApi {
  constructor(private auth: TokenSource, private http: Http = defaultHttp) {}

  private async request(method: string, url: string, body?: unknown): Promise<any> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await this.auth.accessToken(attempt === 1);
      const r = await this.http({ url, method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      if (r.status === 401 && attempt === 0) continue;                      // 權杖剛好失效：強制更新後再試一次
      if (r.status >= 400) throw new ApiError(r.status, r.json?.error?.message || r.text || `HTTP ${r.status}`);
      return r.status === 204 || !r.text ? null : r.json;
    }
    throw new ApiError(401, tx("Google 回應未授權，請重新綁定帳號"));
  }

  private async pages(url: string, key = "items"): Promise<any[]> {
    const out: any[] = [];
    let token = "";
    do {
      const j = await this.request("GET", token ? `${url}${url.includes("?") ? "&" : "?"}pageToken=${encodeURIComponent(token)}` : url);
      out.push(...(j?.[key] ?? []));
      token = j?.nextPageToken ?? "";
    } while (token && out.length < 10000);
    return out;
  }

  async listCalendars(): Promise<RemoteCalendar[]> {
    const items = await this.pages(`${CAL}/users/me/calendarList?maxResults=250`);
    return items.map((c) => ({
      id: String(c.id), name: String(c.summaryOverride ?? c.summary ?? c.id), color: String(c.backgroundColor ?? "#4285f4"),
      primary: !!c.primary, readOnly: !["owner", "writer"].includes(c.accessRole), kind: "event" as const,
    }));
  }

  async listTaskLists(): Promise<RemoteCalendar[]> {
    const items = await this.pages(`${TASKS}/users/@me/lists?maxResults=100`);
    return items.map((l) => ({ id: String(l.id), name: String(l.title ?? l.id), color: "#4285f4", primary: false, readOnly: false, kind: "task" as const }));
  }

  /** singleEvents＝把重複的活動展開成一次一次（顯示用）；不展開則只回傳重複活動本身（保存成筆記用），並包含已刪除的 */
  async listEvents(cal: RemoteCalendar, range: SyncRange, singleEvents: boolean): Promise<RemoteItem[]> {
    const q = new URLSearchParams({ timeMin: isoStart(range.from), timeMax: isoEnd(range.to), singleEvents: String(singleEvents), maxResults: "2500" });
    if (singleEvents) q.set("orderBy", "startTime"); else q.set("showDeleted", "true");
    const items = await this.pages(`${CAL}/calendars/${encodeURIComponent(cal.id)}/events?${q.toString()}`);
    return items.map((e) => eventToItem(e, cal));
  }

  async listTasks(list: RemoteCalendar, range: SyncRange): Promise<RemoteItem[]> {
    const q = new URLSearchParams({ showCompleted: "true", showHidden: "true", maxResults: "100", dueMin: isoStart(range.from), dueMax: isoEnd(range.to) });
    const items = await this.pages(`${TASKS}/lists/${encodeURIComponent(list.id)}/tasks?${q.toString()}`);
    return items.map((t) => taskToItem(t, list));
  }

  async createEvent(cal: RemoteCalendar, d: RemoteDraft): Promise<RemoteItem> {
    return eventToItem(await this.request("POST", `${CAL}/calendars/${encodeURIComponent(cal.id)}/events`, draftToEventBody(d)), cal);
  }
  async updateEvent(cal: RemoteCalendar, id: string, d: RemoteDraft): Promise<RemoteItem> {
    return eventToItem(await this.request("PATCH", `${CAL}/calendars/${encodeURIComponent(cal.id)}/events/${encodeURIComponent(id)}`, draftToEventBody(d)), cal);
  }
  /** 只更新指定的欄位（例如重複活動的整個系列只改標題、說明、地點，不動時間） */
  async patchEvent(cal: RemoteCalendar, id: string, body: Record<string, any>): Promise<RemoteItem> {
    return eventToItem(await this.request("PATCH", `${CAL}/calendars/${encodeURIComponent(cal.id)}/events/${encodeURIComponent(id)}`, body), cal);
  }
  async deleteEvent(calId: string, id: string): Promise<void> {
    await this.request("DELETE", `${CAL}/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(id)}`);
  }

  async createTask(list: RemoteCalendar, d: RemoteDraft): Promise<RemoteItem> {
    return taskToItem(await this.request("POST", `${TASKS}/lists/${encodeURIComponent(list.id)}/tasks`, draftToTaskBody(d)), list);
  }
  async updateTask(list: RemoteCalendar, id: string, d: RemoteDraft): Promise<RemoteItem> {
    return taskToItem(await this.request("PATCH", `${TASKS}/lists/${encodeURIComponent(list.id)}/tasks/${encodeURIComponent(id)}`, draftToTaskBody(d)), list);
  }
  async deleteTask(listId: string, id: string): Promise<void> {
    await this.request("DELETE", `${TASKS}/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(id)}`);
  }
}
