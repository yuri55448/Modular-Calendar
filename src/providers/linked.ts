import type { Moment } from "moment";
import { DateRange, Provider } from "../core/types";
import type { SyncManager } from "../sync/manager";
import type { RemoteItem } from "../sync/types";
import { tx } from "../i18n";
/** 連動月曆的項目：從管理器的快取讀；缺的範圍在背景抓，不會卡住月曆 */
export class LinkedProvider implements Provider {
  id = "linked";
  name = tx("連動月曆");

  constructor(private getManager: () => SyncManager | null) {}

  async load(range: DateRange) {
    this.getManager()?.request({ from: range.start.format("YYYY-MM-DD"), to: range.end.format("YYYY-MM-DD") });
  }

  get(date: Moment): RemoteItem[] {
    const m = this.getManager();
    return m && m.g.enabled ? m.itemsOn(date.format("YYYY-MM-DD")) : [];
  }
}
