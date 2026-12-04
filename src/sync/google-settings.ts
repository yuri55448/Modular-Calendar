import { Notice, Setting } from "obsidian";
import type ModularCalendarPlugin from "../main";
import { REDIRECT_URI } from "./google/oauth";
import { sx as tx } from "../i18n";
const setupGuide = () => [
  tx("1. 到 console.cloud.google.com 建立一個專案（名稱隨意）。"),
  tx("2. 「API 和服務」→「程式庫」，啟用 Google Calendar API（要連動工作的話也啟用 Google Tasks API）。"),
  tx("3. 「OAuth 同意畫面」：使用者類型選「外部」，填應用程式名稱與你的 Email，把自己加入「測試使用者」。**發布狀態請按「發布應用程式」改成正式版**，否則授權每 7 天就會失效。因為這是你自己的專案、沒有送 Google 驗證，授權時會看到「Google 尚未驗證這個應用程式」，選「進階」→「前往…（不安全）」即可。"),
  tx("4. 「憑證」→「建立憑證」→「OAuth 用戶端 ID」，應用程式類型選「電腦版應用程式」（不需要另外登錄重新導向網址，本外掛使用 {0}）。把 Client ID 與 Client Secret 貼到下面。", REDIRECT_URI),
  tx("5. 按「取得授權連結」，在瀏覽器登入並同意權限。授權完成後瀏覽器會顯示「無法連上這個網站」，這是正常的——把網址列裡整段網址複製，貼回下面的欄位，按「完成綁定」。"),
].join("\n");

/**
 * 設定頁「連動月曆」裡 Google 的部分：啟用、憑證、綁定帳號、選日曆、顯示、同步、保存成筆記。
 * 整塊在 host 裡重畫（狀態改變時呼叫 rerender）。
 */
export function renderGoogleSettings(host: HTMLElement, plugin: ModularCalendarPlugin, rerender: () => void) {
  host.empty();
  const s = plugin.settings;
  const g = s.linked.google;
  const sync = plugin.sync!;
  const save = async () => { await plugin.saveAndRefresh(); };
  const note = (el: HTMLElement, text: string, warn = false) => el.createDiv({ cls: warn ? "dcal-hint is-warn" : "dcal-hint", text });

  host.createEl("h4", { text: tx("Google 日曆") });
  new Setting(host).setName(tx("啟用 Google 日曆連動"))
    .setDesc(tx("預設關閉。開啟並綁定帳號後，外掛會連到 Google，讀取（以及你在月曆右鍵新增、修改的）活動、工作與生日。資料只在這台電腦與 Google 之間傳送，不會經過任何第三方伺服器。"))
    .addToggle((t) => t.setValue(g.enabled).onChange(async (v) => {
      g.enabled = v;
      if (v) s.disabledModules = s.disabledModules.filter((x) => x !== "day-items");   // 每日內容要開著，月曆格子才會顯示
      await save();
      rerender();
    }));
  if (!g.enabled) return;

  const guide = host.createEl("details");
  guide.createEl("summary", { text: tx("如何取得 Client ID 與 Client Secret（點開查看步驟）") });
  guide.createEl("pre", { cls: "dcal-guide", text: setupGuide() });

  new Setting(host).setName("Client ID").addText((t) => t.setValue(g.clientId).onChange(async (v) => { g.clientId = v.trim(); await plugin.saveSettings(); }));
  new Setting(host).setName("Client Secret").setDesc(tx("只存在這個 vault 的外掛設定檔裡；如果你會把整個 vault（含 .obsidian）同步或公開，請特別留意。"))
    .addText((t) => { t.inputEl.type = "password"; t.setValue(g.clientSecret).onChange(async (v) => { g.clientSecret = v.trim(); await plugin.saveSettings(); }); });
  new Setting(host).setName(tx("要連動的服務")).setDesc(tx("決定授權時要求哪些權限；改了之後要重新綁定帳號。"))
    .addToggle((t) => t.setValue(g.services.calendar).onChange(async (v) => { g.services.calendar = v; await plugin.saveSettings(); }))
    .addToggle((t) => t.setValue(g.services.tasks).onChange(async (v) => { g.services.tasks = v; await plugin.saveSettings(); }));
  host.createEl("div", { cls: "dcal-hint", text: tx("（左：日曆／活動／生日　右：工作 Tasks）") });

  // ───────── 綁定帳號 ─────────
  const bind = new Setting(host).setName(tx("帳號")).setDesc(sync.auth.isConnected() ? tx("✓ 已綁定。存取權杖只存在這台裝置，不會被同步。") : tx("尚未綁定。"));
  const status = bind.descEl.createDiv({ cls: "dcal-hint" });
  const setStatus = (t: string, warn = false) => { status.setText(t); status.toggleClass("is-warn", warn); };
  if (sync.auth.isConnected()) {
    bind.addButton((b) => b.setButtonText(tx("解除綁定")).setWarning().onClick(async () => {
      await sync.disconnect();
      new Notice(tx("已解除綁定並清除快取"));
      rerender();
    }));
  } else {
    let pasted = "";
    let urlBox: HTMLInputElement | null = null;
    bind.addButton((b) => b.setButtonText(tx("取得授權連結")).setCta().onClick(async () => {
      try {
        const url = await sync.auth.begin();
        if (urlBox) urlBox.value = url;
        window.open(url);
        setStatus(tx("已在瀏覽器開啟授權頁（沒有自動開啟的話，請複製下面的連結）。授權完成後把網址列的網址貼到下一欄。"));
      } catch (e) { setStatus((e as Error).message, true); }
    }));
    const urlRow = new Setting(host).setName(tx("授權連結")).setDesc(tx("如果瀏覽器沒有自動開啟，把這個連結複製到瀏覽器。"));
    urlRow.addText((t) => { urlBox = t.inputEl as HTMLInputElement; t.inputEl.readOnly = true; });
    const paste = new Setting(host).setName(tx("貼上授權後的網址")).setDesc(tx("授權完成後瀏覽器會顯示「無法連上這個網站」，把網址列裡以 {0} 開頭的整段網址貼到這裡。", REDIRECT_URI));
    paste.addText((t) => t.setPlaceholder(`${REDIRECT_URI}/?state=…&code=…`).onChange((v) => { pasted = v; }));
    paste.addButton((b) => b.setButtonText(tx("完成綁定")).setCta().onClick(async () => {
      try {
        setStatus(tx("綁定中…"));
        await sync.auth.finish(pasted);
        await sync.reloadCalendars();
        await sync.syncNow();
        new Notice(tx("Google 帳號已綁定"));
        rerender();
      } catch (e) { setStatus((e as Error).message, true); }
    }));
    return;
  }

  // ───────── 選擇與顯示 ─────────
  host.createEl("h4", { text: tx("要讀取的日曆") });
  const cals = new Setting(host).setName(tx("日曆與工作清單")).setDesc(tx("勾選要顯示在月曆裡的。沒有勾選任何日曆時，只讀取主要日曆；沒有勾選任何工作清單時，讀取全部。"));
  cals.addButton((b) => b.setButtonText(tx("重新載入清單")).onClick(async () => {
    try { await sync.reloadCalendars(); rerender(); } catch (e) { new Notice(tx("載入失敗：{0}", (e as Error).message)); }
  }));
  const list = host.createDiv({ cls: "dcal-g-lists" });
  const check = (parent: HTMLElement, label: string, color: string, on: boolean, set: (v: boolean) => void) => {
    const row = parent.createEl("label", { cls: "dcal-pop-row" });
    const cb = row.createEl("input", { type: "checkbox" }) as HTMLInputElement;
    (cb as any).checked = on;
    const dot = row.createSpan({ cls: "dcal-gdot", text: "●" });
    if (color) dot.style.color = color;
    row.createSpan({ text: ` ${label}` });
    cb.onchange = () => { set(!!(cb as any).checked); void (async () => { await plugin.saveSettings(); void sync.syncNow(); })(); };
  };
  if (!sync.calendars.length && !sync.taskLists.length) note(list, tx("（還沒有載入清單，請按「重新載入清單」）"), true);
  for (const c of sync.calendars) check(list, `${c.name}${c.primary ? tx("（主要）") : ""}${c.readOnly ? tx("（唯讀）") : ""}`, c.color, g.calendars.includes(c.id) || (!g.calendars.length && c.primary), (v) => {
    const cur = g.calendars.length ? g.calendars : sync.calendars.filter((x) => x.primary).map((x) => x.id);
    g.calendars = v ? [...new Set([...cur, c.id])] : cur.filter((x) => x !== c.id);
  });
  for (const l of sync.taskLists) check(list, tx("工作：{0}", l.name), "", !g.taskLists.length || g.taskLists.includes(l.id), (v) => {
    const cur = g.taskLists.length ? g.taskLists : sync.taskLists.map((x) => x.id);
    g.taskLists = v ? [...new Set([...cur, l.id])] : cur.filter((x) => x !== l.id);
  });

  new Setting(host).setName(tx("在月曆顯示")).setDesc(tx("活動、工作、生日各自可以關閉"))
    .addToggle((t) => t.setValue(g.show.events).onChange(async (v) => { g.show.events = v; await save(); }))
    .addToggle((t) => t.setValue(g.show.tasks).onChange(async (v) => { g.show.tasks = v; await save(); }))
    .addToggle((t) => t.setValue(g.show.birthdays).onChange(async (v) => { g.show.birthdays = v; await save(); }));
  host.createEl("div", { cls: "dcal-hint", text: tx("（依序：活動、工作、生日）") });

  new Setting(host).setName(tx("同步範圍")).setDesc(tx("今天往前、往後各幾天（翻到範圍外的月份時，會另外即時抓那一個月）"))
    .addText((t) => t.setValue(String(g.windowDays.before)).onChange(async (v) => { const n = Math.floor(Number(v)); if (n >= 0 && n <= 3650) { g.windowDays.before = n; await plugin.saveSettings(); } }))
    .addText((t) => t.setValue(String(g.windowDays.after)).onChange(async (v) => { const n = Math.floor(Number(v)); if (n >= 0 && n <= 3650) { g.windowDays.after = n; await plugin.saveSettings(); } }));
  new Setting(host).setName(tx("自動同步間隔")).setDesc(tx("0＝只在按「立即同步」時才同步"))
    .addDropdown((d) => d.addOptions({ "0": tx("只手動"), "5": tx("每 5 分鐘"), "15": tx("每 15 分鐘"), "30": tx("每 30 分鐘"), "60": tx("每小時") }).setValue(String(g.intervalMin)).onChange(async (v) => { g.intervalMin = Number(v); await plugin.saveSettings(); }));

  const syncRow = new Setting(host).setName(tx("立即同步"));
  const syncStatus = syncRow.descEl.createDiv({ cls: sync.lastError ? "dcal-hint is-warn" : "dcal-hint" });
  syncStatus.setText(sync.lastError ? tx("上次同步失敗：{0}", sync.lastError) : g.lastSync ? tx("上次同步：{0}", g.lastSync.replace("T", " ").slice(0, 16)) : tx("還沒有同步過"));
  syncRow.addButton((b) => b.setButtonText(tx("立即同步")).setCta().onClick(async () => {
    syncStatus.setText(tx("同步中…"));
    const ok = await sync.syncNow();
    syncStatus.setText(ok ? tx("已同步（{0}）", new Date().toLocaleTimeString()) : tx("同步失敗：{0}", sync.lastError));
    syncStatus.toggleClass("is-warn", !ok);
  }));

  // ───────── 新增時的預設值 ─────────
  host.createEl("h4", { text: tx("新增時的預設值") });
  const calOpts: Record<string, string> = { "": tx("主要日曆") };
  for (const c of sync.calendars.filter((x) => !x.readOnly)) calOpts[c.id] = c.name;
  const taskOpts: Record<string, string> = { "": tx("第一個工作清單") };
  for (const l of sync.taskLists) taskOpts[l.id] = l.name;
  new Setting(host).setName(tx("預設日曆")).addDropdown((d) => d.addOptions(calOpts).setValue(g.defaults.calendarId).onChange(async (v) => { g.defaults.calendarId = v; await plugin.saveSettings(); }));
  new Setting(host).setName(tx("預設工作清單")).addDropdown((d) => d.addOptions(taskOpts).setValue(g.defaults.taskListId).onChange(async (v) => { g.defaults.taskListId = v; await plugin.saveSettings(); }));
  new Setting(host).setName(tx("預設提醒"))
    .addDropdown((d) => d.addOptions({ "null": tx("使用日曆的預設提醒"), "-1": tx("不提醒"), "0": tx("活動開始時"), "10": tx("10 分鐘前"), "30": tx("30 分鐘前"), "60": tx("1 小時前"), "1440": tx("1 天前") }).setValue(String(g.defaults.reminderMin)).onChange(async (v) => { g.defaults.reminderMin = v === "null" ? null : Number(v); await plugin.saveSettings(); }));

  // ───────── 保存成筆記／雙向同步 ─────────
  host.createEl("h4", { text: tx("保存成筆記與雙向同步") });
  const mir = g.mirror;
  new Setting(host).setName(tx("把 Google 的活動、工作、生日保存成筆記"))
    .setDesc(tx("每個項目一份筆記（欄位寫在屬性裡，說明寫在內文）。你在月曆新增的項目也會存成筆記。預設關閉。"))
    .addToggle((t) => t.setValue(mir.enabled).onChange(async (v) => { mir.enabled = v; await save(); rerender(); }));
  if (!mir.enabled) return;
  new Setting(host).setName(tx("活動的存放資料夾")).addText((t) => t.setValue(mir.folders.event).onChange(async (v) => { mir.folders.event = v.trim(); await plugin.saveSettings(); }));
  new Setting(host).setName(tx("工作的存放資料夾")).addText((t) => t.setValue(mir.folders.task).onChange(async (v) => { mir.folders.task = v.trim(); await plugin.saveSettings(); }));
  new Setting(host).setName(tx("生日的存放資料夾")).addText((t) => t.setValue(mir.folders.birthday).onChange(async (v) => { mir.folders.birthday = v.trim(); await plugin.saveSettings(); }));
  new Setting(host).setName(tx("子資料夾")).setDesc(tx("依項目的日期，在上面的資料夾下再分子資料夾"))
    .addDropdown((d) => d.addOptions({ none: tx("不建立子資料夾"), year: tx("依年（YYYY）"), yearMonth: tx("依年／月（YYYY/MM）") }).setValue(mir.sub).onChange(async (v) => { mir.sub = v as any; await plugin.saveSettings(); }));
  new Setting(host).setName(tx("檔名格式")).setDesc(tx("可用 {{title}}、{{kind}}（活動／工作／生日）、{{date}}（YYYY-MM-DD）、{{date:格式}}（例如 {{date:MM-DD}}）。"))
    .addText((t) => t.setValue(mir.nameFormat).onChange(async (v) => { mir.nameFormat = v.trim() || "{{date}} {{title}}"; await plugin.saveSettings(); }));
  new Setting(host).setName(tx("雙向同步")).setDesc(tx("開啟後，你在筆記裡改標題、日期、時間、地點、說明（或勾選工作）會同步回 Google；Google 那邊的修改也會更新筆記。刪除筆記不會刪除 Google 的項目；在 Google 刪除的項目，筆記會標示為已取消但不會被刪掉。"))
    .addToggle((t) => t.setValue(mir.twoWay).onChange(async (v) => { mir.twoWay = v; await save(); }));
  new Setting(host).setName(tx("兩邊都改過時")).setDesc(tx("同一個項目在上次同步後，筆記和 Google 都被修改"))
    .addDropdown((d) => d.addOptions({ newer: tx("以較新的為準"), google: tx("以 Google 為準"), note: tx("以筆記為準") }).setValue(mir.conflict).onChange(async (v) => { mir.conflict = v as any; await plugin.saveSettings(); }));
}
