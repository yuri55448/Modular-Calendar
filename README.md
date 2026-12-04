# Modular Calendar Beta 0.20.0

[![Version](https://img.shields.io/github/v/release/yuri55448/Modular-Calendar)](https://github.com/yuri55448/Modular-Calendar/releases)[![Downloads](https://img.shields.io/github/downloads/yuri55448/Modular-Calendar/total)](https://github.com/yuri55448/Modular-Calendar/releases)

**English** | [繁體中文](README.zh-TW.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

An Obsidian calendar plugin: month, week, day and year views plus timelines, with lunar dates, solar terms, holidays, periodic notes, tasks and recurring items, all in one calendar, and **you decide what every day cell shows**

<div>
  <img src="image/SnowAir_2026-12-04_07-43-12.png" width="320">
  <img src="image/SnowAir_2026-12-04_07-43-18.png" width="320">
</div>
<div>
  <img src="image/SnowAir_2026-12-04_07-43-24.png" width="320">
  <img src="image/SnowAir_2026-12-04_07-43-38.png" width="320">
</div>
![SnowAir_2026-12-04_07-44-08](image/SnowAir_2026-12-04_07-44-08.png)

## Features

### Layout and views
- **Day**, **Week**, **Month** and **Year** views, plus a **month timeline** and a **year timeline**, switched with the buttons above the calendar. The year view and the year timeline are only offered when the calendar is open in a new tab
- Open it in the sidebar or in the main area (a new tab). **The sidebar and a new tab keep separate heights, and so do the month, week and day views**: drag the line between the calendar and the list to resize the cells (double-click to reset), a new tab has no height limit, and when the content is taller than a cell, the cell scrolls
- The week view has two display modes: **week-number mode** (the default; the week containing the selected day, with its week number) and **today mode** (today on the far left, seven days in total). In a narrow window such as the sidebar, the week view switches to one row per day
- The title bar shows "YYYY年 M月 D日", the season and quarter, and the lunar date; `«` `»` jump one year, `‹` `›` jump one month / week / day, clicking the year or month jumps straight there, and "Today" returns to today. The toolbar wraps automatically when the sidebar is narrow
- Start date: sets how far back the calendar can be browsed (optionally plus "time elapsed since")

### Calendar data
- Lunar dates, lunar festivals and solar terms; seasons and quarters can use presets or be customized
- **Show a second date**: a country's era calendar (Reiwa in Japan, Minguo in Taiwan, the Buddhist Era in Thailand), a country's lunar date, or a custom one (a start date plus the time elapsed, with an optional name)
- Japan mode: Japanese weekdays, era names, Rokuyo and the old calendar

### Holidays and badges
- Download holidays for **Taiwan, China, Japan, the United States and other countries** (data sources are listed under "Notices" below), or choose "Custom only" and import your own JSON
- **Rest / work / custom badges**: color, opacity, whole-cell background, position (inside the cell or on the border) and alignment are all adjustable, the priority of badges and backgrounds can be reordered by dragging, and the month and year views show matching colors
- Custom badges are set with date rules (each rule needs a year or a count); right-click "**Add custom badge**" to add an existing or new badge to a day, or choose "None" to remove that day's custom badge. A custom badge whose label matches the rest or work badge is treated as part of it

### Periodic notes
- Daily, weekly, monthly, quarterly and yearly notes plus the "Item/task diary"; the folder, sub-folders by year / month and the file name format are all configurable
- Templates support `{{date}}`, `{{date:format}}` and `{{title}}` (daily notes also get lunar, solar term and holiday variables), and Templater syntax is processed too when Templater is installed; a template can be a single file, several files or a folder, and with several a picker appears before the note is created
- Right-click a date, the week-number column or the title to create a daily / weekly / monthly / quarterly / yearly note; double-click a date to open or create its daily note; notes can open in the current tab or in a new tab
- A day can have extra daily notes; with "Extra sources", notes in other folders are assigned to a date by a YAML date property

### Day cells
- Built-in modules: Gregorian date, lunar date, lunar festivals, solar terms, Rokuyo, holiday name, rest / work / custom badges, holiday background, daily note dot, task list dot and daily content. Each module can be turned on or off and placed anywhere in the cell
- **Info rows**: the items below the date each take their own row by default; drag an item behind another to merge them into one row, or drag a whole row to reorder
- **☰ Calendar / display settings** (the button next to the gear): tick what each day cell shows, from custom items / tasks, tasks, note names and completed tasks; the maximum number shown per day is configurable (automatic by cell size by default), and beyond it "N more" appears, click to expand and click again to collapse; at the bottom you can pick the week view style (horizontal / vertical × 7, 5 or 3 days)
- **Week button cycling**: turn it on under "List & week view" in settings, and clicking the "Week" button while already in the week view switches to the next style; you choose which styles take part (off by default)
- **Interface language**: under "Language" at the top of "General" in settings you can choose Auto (follow Obsidian), 繁體中文, 简体中文, 日本語 or English, and all plugin text (settings, commands, the calendar's buttons and labels, menus, dialogs and notices) uses it; Japanese and Simplified Chinese are machine translations. You can "export the English template / the current language", edit the translations and "import" the file again; an imported language is listed after the built-in ones, and sentences without a translation fall back to English
- **Expand / collapse module settings**: "Module settings display" under "Cell display" in settings expands or collapses every module's own settings at once, and each module also has an arrow to expand or collapse it alone
- **Initial settings by language / region**: right below the interface language, search and pick a country or region (by default judged from the Obsidian language); after "Confirm" it decides the format and content of the calendar: weekday header and title format, first day of the week, lunar / Rokuyo, holiday source, the second date and the rest / work badge abbreviations (Off / Work for non-Chinese countries)
- Dots: shape, color, maximum count, automatic switch to a number by cell size; the daily note dot and the task list dot can each read their own files or folders, and when tasks are unfinished "⚠ count" is shown (symbol and color are adjustable)
- Hover over a date number to list everything for that day (lunar, solar term, festival, holiday, badges, custom items / tasks, notes and unfinished tasks)
- The week-number column, week stats, grid lines, fonts and all colors (theme colors or custom) are adjustable
- **Action modules**: choose what a click, a double-click and a right-click each do

### List below the calendar
- Range: day, week, month, year; content: daily notes, notes, tasks
- Daily notes and notes can be sorted by name or by the date in the file name; tasks can be filtered (name, date, file name, source) and sorted (name, time, time left, name and time)
- The number of rows shown at once can be fixed, or fill whatever space is left below the calendar; when quickly adding a task you can choose which heading it goes under; the month and year timelines also list tasks and can sort them by name

### Tasks
- Tasks can be written into that day's "Item/task diary" or a regular daily note, under a chosen heading (several headings can be set); the task diary can use task templates
- Next to each task, the time status follows the **Tasks plugin's date logic**: due (📅), start (🛫) and scheduled (⏳), for example "Due today", "Starts in 12 days" and "Overdue by 3 days"; the text and colors can be customized
- Integration with the **Tasks plugin** (optional): right-click "New task (Tasks style)" opens its "Create or edit task" panel, and before adding you can pick the location, template and heading; right-click a task in the list or timeline to edit it with the same panel

### Custom items/tasks
- Right-click a date, then "**Create custom item/task**", and one form sets: type (task you can tick off / item that is only shown), storage (long-term / same day), repeat (none / daily / weekly / monthly / yearly / custom), strategy (must-do / check-in), every N days / weeks / months / years, weekdays, days of the month, counting back from month end, start date, times of day, count per time, and how it ends (repeat forever / until a date / after N cycles). Dates and times can be picked quickly by tapping, and a live summary appears below
- **Long-term** ones are stored where you choose (root folder, sub-folders by year / month, file name format, and a custom path can also be set in the form); **same-day** ones are written straight into that date's item/task diary and shown in that day's cell
- Must-do tasks that are missed stay in the task list (marked "Catch up") until they are done, while check-in tasks that are missed are skipped
- Ticking one in the calendar is **written back to the note**; changing the completion state in the note itself updates the calendar too
- The form can be saved as a **template** and applied later, and templates can be exported to a given file or imported from one
- Right-click "**View custom items/tasks**" (a window you can drag and resize) or "**View custom items/tasks in a new tab**": filter, sort, edit, copy, delete and move up or down

### Linked calendars (Google Calendar)
- **Everything is off by default**; turn it on under the "Linked calendars" tab in settings. An account has to be linked: you create an OAuth client in Google Cloud yourself (the settings page has step-by-step instructions with pictures), enter the Client ID / Secret, then sign in and authorize with "Get authorization link"; other platforms may be added later
- **Display**: Google events, tasks (Tasks) and birthdays appear in each day's "daily content", in the hover tooltip and in the new "Schedule" tab of the list below; colors follow the Google calendar (or the event's own color). You choose which calendars and task lists to read, and events, tasks and birthdays can each be turned off
- **Right-click to add** a "Google event / task / birthday" on the calendar: the fields and logic follow Google. Events have all-day, start and end date and time, repeat (every N days / weeks / months / years, weekdays, the same day or the same weekday each month, end options), location, description, reminder, color and calendar; tasks have a due date and a task list; a birthday is an all-day event that repeats every year. Click an item in a cell to edit or delete it (for repeating events you can choose "only this one" or "the whole series"); Google tasks can be ticked right in the cell or the list. Dates and times can be picked quickly by tapping
- **Save as notes** (optional): one note per item, with fields in the properties and the description in the body; events, tasks and birthdays can each have their own folder, split into year / month folders or not, and their own file name format (`{{title}}`, `{{kind}}`, `{{date}}`, `{{date:format}}`)
- **Two-way sync** (optional): changing the title, date and time, location, description or ticking a task in a note syncs back to Google, and changes in Google update the note too; when both sides changed you can choose the newer one, Google, or the note. Writing a note with a `google-kind` property by hand in the storage folder creates the matching item in Google. Deleting a note does not delete the Google item, and an item deleted in Google is marked as cancelled in its note but not removed
- The auto-sync interval and the sync range (days around today) are configurable, and there is a "Sync now" button and command; when you browse to a month outside the range it is fetched on the spot

### Settings page
- Settings are split into several tabs (the row of buttons at the top) and are searchable; settings that need confirming before they apply (such as custom badges and the second date) have a "Save & apply" button and a saved-state indicator; built-in presets (all off = standard calendar)

## Installation

**Manual:** download `main.js`, `manifest.json` and `styles.css` from the latest [release](../../releases), put them in `<vault>/.obsidian/plugins/modular-calendar/`, then enable the plugin in settings

**BRAT:** add this repository's URL in the BRAT plugin

**Community plugins:** once it passes review, search for Modular Calendar under "Settings → Community plugins → Browse"

Open it from the ribbon icon on the side or from the command palette ("Open calendar", "Open calendar in a new tab", "Open 'Custom items/tasks' in a new tab")

## Notices

- **No telemetry, and it is free.** It only goes online when you pick a holiday source in settings, and then it downloads the holiday data for the years you browse and caches it in the plugin's data file; choose "Custom only" and it never connects. Data sources: Taiwan [ruyut/TaiwanCalendar](https://github.com/ruyut/TaiwanCalendar) and China [NateScarlet/holiday-cn](https://github.com/NateScarlet/holiday-cn) (both through `cdn.jsdelivr.net`), and Japan, the United States and other countries [Nager.Date](https://date.nager.at)
- **Linked calendars (Google) only go online after you turn them on and link an account**: the plugin connects directly to Google's OAuth, Calendar and Tasks APIs (`accounts.google.com`, `oauth2.googleapis.com`, `www.googleapis.com`, `tasks.googleapis.com`) to read your events, tasks and birthdays and, when you add, edit or delete them, to write them. The data only travels between your computer and Google, never through any third-party server. The access token is kept only in this device's localStorage and is not written to the settings file that gets synced; the Client Secret is stored in the plugin's settings file, so take care if you sync or publish your whole vault (including `.obsidian`)
- It only reads and writes files in your vault: periodic notes, long-term items / tasks in the "Tasks List" folder (configurable), the form template file "自訂事項模板.md" (location configurable), and the notes you tick or edit. Items / tasks created as "same day" get a hidden comment `%%cd%%` at the end of the line, which the calendar uses to recognize those lines
- It uses a few internal Obsidian interfaces that are not public: detecting and calling the Tasks plugin's API and commands, the Templater plugin, and opening this plugin's settings page, and these may change with versions of Obsidian or those plugins
- The completion records of long-term tasks are written as indented task lines under the item, and queries from the Tasks plugin may list them as ordinary tasks
- **Linked calendars are implemented from Google's official documentation and their logic was tested against a simulated Google server, but they have not yet been verified at length with real accounts**; if you run into a problem, please report it with the error message shown on the settings page or in the notice
- It is developed and tested on desktop (Windows) for now, and **mobile is untested**; drag-to-reorder in the settings page may not work on a touch screen

## Feedback

If you run into a problem or have any suggestion, you are welcome to [open an issue](https://github.com/yuri55448/REPO_NAME/issues) in the GitHub project. When reporting, it helps to include your Obsidian version, plugin version, theme and steps to reproduce (or a screenshot)

## Development

```bash
npm install
npm run dev      # watch mode, outputs main.js
npm run build    # production build
npm run check    # TypeScript type check
```
