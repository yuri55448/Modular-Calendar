import { App, TFile, moment } from "obsidian";
import type { CalendarSettings } from "../core/settings";
import { filesUnder } from "../notes/custom-entries";
import { ensureFileAt, findExisting } from "../notes/vault-util";
import { itemToDraft } from "./google/api";
import type { SyncManager } from "./manager";
import type { MirrorEntry, RemoteDraft, RemoteItem, RemoteKind } from "./types";
import { lazyConst, tx } from "../i18n";
/**
 * 把 Google 的活動／工作／生日保存成筆記，並可雙向同步。
 *  - 每個項目一份筆記，欄位寫在屬性（YAML），說明寫在內文；google-id 等欄位用來對應回 Google。
 *  - 同步狀態（上次的 etag 與筆記欄位的雜湊）存在設定的快取裡，才能判斷「上次同步後哪一邊改過」。
 *  - 刪除筆記不會刪除 Google 的項目；在 Google 刪除的項目，筆記會標示為已取消但不會被刪掉。
 */
export interface NoteFields {
  title: string; start: string; end: string; allDay: boolean; location: string; recurrence: string[]; done: boolean; description: string;
}

export const MANAGED = ["google-id", "google-calendar", "google-kind", "google-link", "google-status", "title", "date", "start", "end", "all-day", "location", "recurrence", "done"];
const KIND_LABEL: Record<RemoteKind, string> = lazyConst(() => ({ event: tx("活動"), task: tx("工作"), birthday: tx("生日") }));
const key = (i: { calendarId: string; id: string }) => `${i.calendarId}|${i.id}`;

// ───────── YAML（只處理這裡用到的簡單子集合） ─────────
const yamlValue = (v: unknown) => (typeof v === "string" ? JSON.stringify(v) : Array.isArray(v) ? JSON.stringify(v) : String(v));

function parseScalar(raw: string): unknown {
  const t = raw.trim();
  if (t === "") return "";
  if (/^".*"$/.test(t) || /^\[.*\]$/.test(t)) { try { return JSON.parse(t); } catch { return t.replace(/^"|"$/g, ""); } }
  if (/^'.*'$/.test(t)) return t.slice(1, -1).replace(/''/g, "'");
  if (t === "true") return true;
  if (t === "false") return false;
  return t;
}

/** 把筆記拆成屬性與內文；沒有屬性區塊回傳 null */
export function parseNote(text: string): { fm: Record<string, unknown>; body: string } | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return null;
  const fm: Record<string, unknown> = {};
  let listKey = "";
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (kv) { listKey = ""; if (kv[2] === "") { listKey = kv[1]; fm[kv[1]] = []; } else fm[kv[1]] = parseScalar(kv[2]); continue; }
    const li = /^\s+-\s+(.*)$/.exec(line);
    if (li && listKey) (fm[listKey] as unknown[]).push(parseScalar(li[1]));
  }
  return { fm, body: m[2].replace(/^\r?\n/, "").replace(/\s+$/, "") };
}

export function fieldsOf(item: RemoteItem): NoteFields {
  const dateOnly = item.allDay;
  return {
    title: item.title.trim(), allDay: item.allDay, location: item.location.trim(), done: item.done, description: item.description.trim(),
    start: dateOnly ? item.date : `${item.date} ${item.startTime}`, end: dateOnly ? item.endDate : `${item.endDate} ${item.endTime}`,
    recurrence: item.recurrence,
  };
}

export function fieldsFromNote(fm: Record<string, unknown>, body: string): NoteFields {
  const s = (k: string) => (fm[k] === undefined || fm[k] === null ? "" : String(fm[k]).trim());
  const rec = fm["recurrence"];
  const dateOnly = (v: string) => v.slice(0, 10);
  // 有寫 all-day 就照寫的；沒寫（例如手寫的筆記）才從開始時間有沒有「時:分」推斷
  const explicit = fm["all-day"];
  const allDay = explicit !== undefined ? explicit === true || explicit === "true" : s("start") !== "" && !/\d{2}:\d{2}/.test(s("start"));
  return {
    title: s("title"), allDay, location: s("location"), done: fm["done"] === true || fm["done"] === "true", description: body.trim(),
    start: allDay ? dateOnly(s("start") || s("date")) : s("start"), end: allDay ? dateOnly(s("end") || s("start") || s("date")) : s("end"),
    recurrence: Array.isArray(rec) ? rec.map(String) : typeof rec === "string" && rec ? [rec] : [],
  };
}

export function hashFields(f: NoteFields): string {
  const text = JSON.stringify([f.title, f.start, f.end, f.allDay, f.location, f.recurrence, f.done, f.description]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

/** 筆記內容：屬性區塊（已有筆記時保留你自己加的其他屬性）＋內文（說明） */
export function renderNote(item: RemoteItem, existing?: string): string {
  const f = fieldsOf(item);
  const managed: [string, unknown][] = [
    ["google-id", item.id], ["google-calendar", item.calendarId], ["google-kind", item.kind], ["google-link", item.link], ["google-status", item.status],
    ["title", f.title], ["date", item.date], ["start", f.start],
  ];
  if (item.kind === "event") managed.push(["end", f.end], ["all-day", f.allDay]);
  if (item.kind === "event" || item.kind === "birthday") { managed.push(["location", f.location]); managed.push(["recurrence", f.recurrence]); }
  if (item.kind === "task") managed.push(["done", f.done]);
  const lines = managed.map(([k, v]) => `${k}: ${yamlValue(v)}`);
  const prev = existing ? parseNote(existing) : null;
  if (prev) {
    // 保留不是外掛管理的屬性
    const keep = (existing!.match(/^---\r?\n([\s\S]*?)\r?\n---/)![1]).split(/\r?\n/);
    let skip = false;
    const extra: string[] = [];
    for (const l of keep) {
      const kv = /^([A-Za-z0-9_-]+):/.exec(l);
      if (kv) skip = MANAGED.includes(kv[1]);
      if (!skip) extra.push(l);
    }
    return `---\n${[...lines, ...extra].join("\n")}\n---\n\n${f.description}\n`;
  }
  return `---\n${lines.join("\n")}\n---\n\n${f.description}\n`;
}

/** 筆記裡的日期時間能不能送給 Google；可以回傳 null，否則回傳原因 */
export function checkFields(kind: RemoteKind, f: NoteFields): string | null {
  const timed = kind === "event" && !f.allDay;
  const re = timed ? /^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$/ : /^\d{4}-\d{2}-\d{2}$/;
  if (!f.title.trim()) return tx("沒有標題");
  if (!re.test(f.start)) return tx("開始{0}格式不正確（{1}）", timed ? tx("日期時間") : tx("日期"), timed ? "YYYY-MM-DD HH:mm" : "YYYY-MM-DD");
  if (kind === "event") {
    if (!re.test(f.end)) return tx("結束日期時間格式不正確");
    if (f.end < f.start) return tx("結束早於開始");
  }
  return null;
}

export function draftFromFields(kind: RemoteKind, calendarId: string, f: NoteFields): RemoteDraft {
  return { kind, calendarId, title: f.title, description: f.description, location: f.location, allDay: kind !== "event" ? true : f.allDay, start: f.start, end: f.end || f.start, recurrence: f.recurrence, reminderMin: null, colorId: "", done: f.done };
}

// ───────── 路徑 ─────────
const bad = /[\\/:*?"<>|#^[\]]/g;
export function noteName(format: string, item: { title: string; kind: RemoteKind; date: string }): string {
  const name = format
    .replace(/\{\{title\}\}/g, item.title || tx("(無標題)"))
    .replace(/\{\{kind\}\}/g, KIND_LABEL[item.kind])
    .replace(/\{\{date:([^}]+)\}\}/g, (_m, f) => moment(item.date, "YYYY-MM-DD").format(f))
    .replace(/\{\{date\}\}/g, item.date);
  return name.replace(bad, "-").replace(/\s+/g, " ").trim().slice(0, 100) || tx("未命名");
}

export function notePath(s: CalendarSettings, item: { title: string; kind: RemoteKind; date: string }): string {
  const m = s.linked.google.mirror;
  const parts = [m.folders[item.kind].trim().replace(/^\/+|\/+$/g, "")].filter(Boolean);
  const d = moment(item.date || moment().format("YYYY-MM-DD"), "YYYY-MM-DD");
  if (m.sub === "year") parts.push(d.format("YYYY"));
  else if (m.sub === "yearMonth") parts.push(d.format("YYYY"), d.format("MM"));
  parts.push(`${noteName(m.nameFormat, item)}.md`);
  return parts.join("/");
}

export interface MirrorResult { created: number; updatedNotes: number; pushed: number; conflicts: number; cancelled: number; }

export class Mirror {
  constructor(private app: App, private getSettings: () => CalendarSettings, private manager: SyncManager) {}

  private get s() { return this.getSettings(); }
  private get cfg() { return this.s.linked.google.mirror; }
  private get state(): Record<string, MirrorEntry> { return (this.s.cache.mirror = this.s.cache.mirror ?? {}); }
  enabled(): boolean { return this.manager.active() && this.cfg.enabled; }

  private fileOf(path: string): TFile | null {
    const p = findExisting(this.app, path);
    const f = p ? this.app.vault.getAbstractFileByPath(p) : null;
    return f instanceof TFile ? f : null;
  }

  /** 找已經有這個 google-id 的筆記（狀態不見時用來重新對上） */
  private async findById(item: RemoteItem): Promise<TFile | null> {
    const roots = Object.values(this.cfg.folders);
    for (const f of filesUnder(this.app, roots)) {
      const cache = this.app.metadataCache.getFileCache(f)?.frontmatter as Record<string, unknown> | undefined;
      if (cache?.["google-id"] === item.id && cache?.["google-calendar"] === item.calendarId) return f;
    }
    return null;
  }

  private async uniquePath(path: string, item: RemoteItem): Promise<string> {
    let p = path, n = 2;
    for (;;) {
      const f = this.fileOf(p);
      if (!f) return p;
      const fm = parseNote(await this.app.vault.read(f))?.fm;
      if (fm?.["google-id"] === item.id) return p;
      p = path.replace(/\.md$/, ` (${n++}).md`);
    }
  }

  private async writeNote(item: RemoteItem, path: string): Promise<TFile> {
    const file = this.fileOf(path) ?? (await ensureFileAt(this.app, path));
    const existing = await this.app.vault.read(file);
    await this.app.vault.modify(file, renderNote(item, existing.trim() ? existing : undefined));
    const fresh = parseNote(await this.app.vault.read(file))!;
    this.state[key(item)] = { path: file.path, etag: item.etag, hash: hashFields(fieldsFromNote(fresh.fm, fresh.body)), updated: item.updated };
    return file;
  }

  /**
   * 對一批 Google 項目（活動本身而不是展開後的每一次、工作、生日）做一次同步。
   * 回傳各種情形的數量，方便顯示結果。
   */
  async syncAll(items: RemoteItem[]): Promise<MirrorResult> {
    const res: MirrorResult = { created: 0, updatedNotes: 0, pushed: 0, conflicts: 0, cancelled: 0 };
    if (!this.enabled()) return res;
    for (const it of items) {
      if (it.recurringEventId) continue;                 // 展開後的其中一次不另外存成筆記
      try { await this.syncOne(it, res); } catch (e) { this.manager.lastError = tx("保存「{0}」時出錯：{1}", it.title, (e as Error).message); }
    }
    if (this.cfg.twoWay) await this.pushNewNotes(res);
    await this.manager.saveHost();
    return res;
  }

  private async syncOne(it: RemoteItem, res: MirrorResult) {
    const st = this.state[key(it)];
    if (it.status === "cancelled") {
      const f = st ? this.fileOf(st.path) : null;
      if (f) {
        const text = await this.app.vault.read(f);
        if (!/^google-status:\s*"?cancelled/m.test(text)) { await this.app.vault.modify(f, text.replace(/^google-status:.*$/m, 'google-status: "cancelled"')); res.cancelled++; }
      }
      return;
    }
    if (!st) {
      const existing = await this.findById(it);
      const path = existing?.path ?? (await this.uniquePath(notePath(this.s, it), it));
      await this.writeNote(it, path);
      res.created++;
      return;
    }
    const file = this.fileOf(st.path);
    if (!file) return;                                  // 筆記被你刪掉了：不會重新建立，也不會動 Google 的項目
    const parsed = parseNote(await this.app.vault.read(file));
    if (!parsed) { await this.writeNote(it, file.path); res.updatedNotes++; return; }
    const noteHash = hashFields(fieldsFromNote(parsed.fm, parsed.body));
    const remoteChanged = it.etag !== st.etag;
    const noteChanged = noteHash !== st.hash;
    if (!remoteChanged && !noteChanged) return;
    const twoWay = this.cfg.twoWay;
    let winner: "remote" | "note" = remoteChanged ? "remote" : "note";
    if (remoteChanged && noteChanged) {
      res.conflicts++;
      const c = this.cfg.conflict;
      winner = !twoWay || c === "google" ? "remote" : c === "note" ? "note" : (file.stat.mtime > Date.parse(it.updated) ? "note" : "remote");
    } else if (noteChanged && !twoWay) return;          // 單向：只在 Google 有變動時才更新筆記，你在筆記裡的修改保持原樣
    if (winner === "remote") { await this.writeNote(it, file.path); res.updatedNotes++; return; }
    // 筆記為準：推回 Google（先檢查筆記裡的日期時間；壞掉的內容不會送出去，也不會蓋掉筆記）
    const fields = fieldsFromNote(parsed.fm, parsed.body);
    const why = checkFields(it.kind, fields);
    if (why) { this.manager.lastError = tx("筆記「{0}」{1}，沒有同步到 Google", fields.title || file.basename, why); return; }
    const draft = draftFromFields(it.kind, it.calendarId, fields);
    const pushed = await this.manager.pushDraft(it, draft);
    await this.writeNote(pushed, file.path);
    res.pushed++;
  }

  /** 雙向同步：在存放資料夾裡新增、帶有 google-kind 屬性但還沒有 google-id 的筆記，會在 Google 建立對應的項目 */
  private async pushNewNotes(res: MirrorResult) {
    for (const f of filesUnder(this.app, Object.values(this.cfg.folders))) {
      const parsed = parseNote(await this.app.vault.read(f));
      if (!parsed || parsed.fm["google-id"] || !["event", "task", "birthday"].includes(String(parsed.fm["google-kind"]))) continue;
      const kind = String(parsed.fm["google-kind"]) as RemoteKind;
      const fields = fieldsFromNote(parsed.fm, parsed.body);
      const why = checkFields(kind, fields);
      if (why) { this.manager.lastError = tx("筆記「{0}」{1}，沒有建立到 Google", fields.title || f.basename, why); continue; }
      const cal = String(parsed.fm["google-calendar"] || "");
      const draft = draftFromFields(kind, cal || this.manager.defaultListId(kind), fields);
      const item = await this.manager.create(draft, { quiet: true });
      await this.writeNote(item, f.path);
      res.pushed++;
    }
  }

  /** 在月曆新增或修改某個項目後，立刻把它存成（或更新）筆記 */
  async onChanged(item: RemoteItem) {
    if (!this.enabled() || item.recurringEventId) return;
    try {
      const st = this.state[key(item)];
      const path = st && this.fileOf(st.path) ? st.path : await this.uniquePath(notePath(this.s, item), item);
      await this.writeNote(item, path);
      await this.manager.saveHost();
    } catch (e) { this.manager.lastError = tx("保存成筆記時出錯：{0}", (e as Error).message); }
  }

  /** 項目已經從 Google 刪除：筆記不刪，標示為已取消 */
  async onRemoved(item: RemoteItem) {
    const st = this.state[key(item)];
    const f = st ? this.fileOf(st.path) : null;
    if (f) { const t = await this.app.vault.read(f); await this.app.vault.modify(f, t.replace(/^google-status:.*$/m, 'google-status: "cancelled"')); }
  }

  /** 這個項目對應的筆記路徑（沒有就 null） */
  pathOf(item: RemoteItem): string | null { return this.state[key(item)]?.path ?? null; }
  itemToDraft = itemToDraft;
}
