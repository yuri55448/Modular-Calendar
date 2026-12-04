/**
 * 連動月曆的共用型別：Google 只是第一個平台，之後要接其他平台（Outlook、ICS…）時，
 * 只要把該平台的資料轉成 RemoteItem，並實作 CalendarProvider，其餘（顯示、筆記保存、雙向同步）都可以共用。
 */
export type RemoteKind = "event" | "task" | "birthday";

export interface RemoteCalendar {
  id: string;
  name: string;
  /** CSS 顏色（平台給的日曆顏色） */
  color: string;
  primary: boolean;
  /** 唯讀日曆（例如「聯絡人的生日」、訂閱的日曆）不能新增與修改 */
  readOnly: boolean;
  /** 這個清單裡放的是工作（Google Tasks 的工作清單）還是活動 */
  kind: "event" | "task";
}

export interface RemoteItem {
  provider: string;
  /** 平台上的編號 */
  id: string;
  /** 所屬日曆（活動）或工作清單（工作）的編號 */
  calendarId: string;
  kind: RemoteKind;
  title: string;
  description: string;
  location: string;
  allDay: boolean;
  /** 全天活動：YYYY-MM-DD（結束日為「不含」）；有時間的活動：含時區的 ISO 時間 */
  start: string;
  end: string;
  /** 顯示用：開始當天（本地日期）與最後一天（含），都是 YYYY-MM-DD */
  date: string;
  endDate: string;
  /** 顯示用：開始與結束的時間 HH:mm（全天為空字串） */
  startTime: string;
  endTime: string;
  /** 重複規則（RRULE 字串）；單一活動為空陣列 */
  recurrence: string[];
  /** 這是某個重複活動的其中一次（編輯時可選擇只改這一次） */
  recurringEventId: string;
  color: string;
  /** 工作是否已完成 */
  done: boolean;
  /** 平台用來判斷「有沒有被別處改過」的標記，以及最後更新時間 */
  etag: string;
  updated: string;
  link: string;
  /** confirmed／cancelled… */
  status: string;
  readOnly: boolean;
}

/** 新增或修改時送出的內容（只列使用者在表單裡能設的欄位） */
export interface RemoteDraft {
  kind: RemoteKind;
  calendarId: string;
  title: string;
  description: string;
  location: string;
  allDay: boolean;
  /** 全天：YYYY-MM-DD；有時間：YYYY-MM-DD HH:mm（本地時間） */
  start: string;
  end: string;
  recurrence: string[];
  /** 提醒（分鐘前，彈出通知）；null＝用日曆預設 */
  reminderMin: number | null;
  /** Google 的活動顏色編號 1–11；空字串＝日曆預設色 */
  colorId: string;
  done: boolean;
}

export interface SyncRange { from: string; to: string; }

/** 保存在設定檔裡的快取：下次開啟月曆時不用等網路就能先顯示 */
export interface GoogleCache {
  items: RemoteItem[];
  calendars: RemoteCalendar[];
  taskLists: RemoteCalendar[];
  /** 已經向 Google 抓過的日期範圍與抓取時間（毫秒） */
  fetched: { from: string; to: string; at: number }[];
}

/** 保存成筆記後，記住上次同步時兩邊的狀態，才能判斷哪一邊改過 */
export interface MirrorEntry {
  path: string;
  /** 上次同步時 Google 那邊的 etag */
  etag: string;
  /** 上次同步時筆記內容（欄位）的雜湊 */
  hash: string;
  updated: string;
}
