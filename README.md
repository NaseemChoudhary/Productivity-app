# FlowSheet — Mobile Productivity App

> A sheet-backed workspace for daily tasks, notes, habits, and a Kanban board. Syncs tasks/notes/habits across your phone and desktop via Google Sheets and Notion.

## Table of Contents

- [Project Overview](#project-overview)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Getting Started](#getting-started)
- [Building & Publishing](#building--publishing)
- [Configuration](#configuration)
- [Data Model](#data-model)
- [How It Works](#how-it-works)

---

## Project Overview

FlowSheet is a cross-platform mobile productivity tool built with **Android Studio**, **Kotlin**, and **Jetpack Compose**. It provides:

- **Tasks** — create, edit, prioritize, due dates, and track progress per item.
- **Notes** — quick scratchpads with pinned entries.
- **Habits** — weekly targets (e.g., "Deep Work (45 min)" ×5) with completion tracking.
- **Kanban Board** — drag-and-drop columns (Todo / In Progress / Done).
- **Google Sheets Sync** — connect via Apps Script Web App URLs; data syncs back to the sheet.
- **Notion Integration** — sync tasks/notions/databases when configured.
- **Web Frontend** — interactive HTML/JS UI served over HTTPS using a synthetic origin proxy.

Run `./gradlew assembleDebug` to build the debug APK; use `./gradlew assembleRelease` for the release bundle.

---

## Features

| Feature            | Detail                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------ |
| Tasks              | CRUD, priority, due date, status toggle, auto-scheduling                                   |
| Notes              | Unstructured scratchpad, color-coded pins, created/updated timestamps                      |
| Habits             | Weekly target count, completed dates, today-only toggling                                  |
| Kanban             | Column-based board view, drag/reorder via Compose                                          |
| Google Sheets Sync | `syncWithGoogleSheet()` / `pushLocalDataToSheet()` — fetches sheet rows, merges into state |
| Notion Sync        | `syncNotion()` — requires token + three database IDs                                       |
| Theme Toggle       | Light/Dark via `data-theme="dark"` attribute                                               |
| Offline Resilience | Pending ops queue, graceful error display, offline-first sync                              |

---

## Tech Stack

- **Framework**: Jetpack Compose (Material 3)
- **Language**: Kotlin
- **Build System**: Gradle (Kotlin DSL, `build.gradle.kts`)
- **UI Layout**: XML (`activity_main.xml`, `layout/activity_main.xml`) + Compose views
- **Assets**: Static web assets served via `serveAsset()` (synthetic HTTPS origin)
- **State Management**: Plain JS module (`js/app.js`) subscribed via `subscribe()`
- **Storage**: `localStorage` keys (`flowsheet.data.v1`, `flowsheet.settings.v1`, …)
- **Testing**: Espresso + JUnit (instrumentation runner)

### Key Files

| Path                                                               | Purpose                                                                   |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `app/build.gradle.kts`                                             | Gradle config, compose aliases, Android SDK                               |
| `app/settings.gradle.kts`                                          | Plugin management, dependency resolution                                  |
| `app/src/main/java/com/floorsheet/productivity/MainActivity.kt`    | Entry point, WebView setup, asset serving                                 |
| `app/src/main/assets/www/js/config.js`                             | Constants: storage keys, default settings, theme colors                   |
| `app/src/main/assets/www/js/sheets-api.js`                         | Google Sheets / Notion API clients (`postAction`, `fetchAllFromSheet`, …) |
| `app/src/main/assets/www/js/heatmap.js`                            | Heatmap rendering logic (`getHeatmapLevel`, `formatDateShort`, …)         |
| `app/src/main/assets/www/js/app.js`                                | Bootstrap, modal init, state subscription, UI rendering                   |
| `app/src/test/java/com/floorsheet/productivity/ExampleUnitTest.kt` | Unit test scaffold                                                        |

---

## Getting Started

### Prerequisites

- Android Studio (latest)
- Java 11+
- Git configured globally as `NaseemChoudhary` (`naseemchoudhary0416@gmail.com`)
- GitHub account with a personal access token (classic) or SSH key set up

### Build & Run

```bash
cd /home/mario/Desktop/Productivity/app
./gradlew assembleDebug   # or ./gradlew assembleRelease
```

Then launch `com.floorsheet.productivity.MainActivity`. The app loads `https://appassets.androidplatform.net/www/index.html` and serves bundled web assets over a synthetic HTTPS origin so ES modules work cleanly.

### Configure Settings

Edit `app/src/main/assets/www/js/config.js`:

```js
export const STORAGE_KEYS = { DATA: 'flowsheet.data.v1', SETTINGS: 'flowsheet.settings.v1', ... };
export const DEFAULT_SETTINGS = { sheetsUrl: '', syncToken: '', theme: 'light', ... };
export const NOTE_COLORS = [...];
export const TASK_STATUSES = [...];
```

Set `sheetsUrl` and `syncToken` in `settings.gradle.kts` or pass them at runtime. The app reads `local.properties` (auto-generated by Android Studio) for sdk.dir.

### Connect to Google Sheets

1. Add your Apps Script Web App URL in `Settings → syncWithGoogleSheet()` (or `upsertSheetRecord(...)`).
2. Provide a valid `syncToken`.
3. Call `syncWithGoogleSheet()` or `pushLocalDataToSheet()` from `app.js`.

### Connect to Notion

Provide `notionToken`, `notionTasksDbId`, `notionNotesDbId`, `notionHabitsDbId` in settings and call `syncNotion()`.

---

## Configuration

Key configuration lives in **`app/src/main/assets/www/js/config.js`**:

```js
export const STORAGE_KEYS = {
  DATA: 'flowsheet.data.v1',
  SETTINGS: 'flowsheet.settings.v1',
  PENDING_OPS: 'flowsheet.pendingOps.v1',
  INITIALIZED: 'flowsheet.initialized.v1'
};

export const DEFAULT_SETTINGS = {
  sheetsUrl: '',
  syncToken: '',
  theme: 'light',
  profileName: 'Workspace',
  profileBio: 'Daily tasks, deep focus, and steady streaks',
  notionToken: '',
  notionTasksDbId: '',
  notionNotesDbId: '',
  notionHabitsDbId: ''
};
```

Theme toggle uses `document.documentElement.setAttribute('data-theme', ...)`.

---

## Data Model

State is held locally in memory and persisted to `localStorage` under the four keys above. Each record carries:

- `id` (generated by `uid()` — UUID v4 fallback `id-<timestamp>-<random>`)
- `title`, `notes`, `status`, `priority`, `dueDate`, `createdAt`, `updatedAt`
- For **Habits**: `name`, `targetPerWeek`, `completedDates`, `color`, `pinned`

Sync operations merge remote data into `state.data` and trigger `persistData()` + `notify()`.

---

## How It Works

1. **Bootstrap** (`bootstrap()` in `app.js`): registers modals, navigations, event listeners, and starts the `subscribe(state => renderShell(state))` loop.
2. **Render** (`renderShell` / `renderActiveView`): applies theme, swaps nav buttons, toggles panel visibility, updates sync pill.
3. **Interaction** (`handleFabAction`, `handleManualSync`, `open*Modal`): opens appropriate dialogs, calls store CRUD functions, schedules remote sync.
4. **Sync** (`flushPendingOps`, `syncWithGoogleSheet`, `syncNotion`): queues pending ops, processes them, marks status `synced`/`error`, persists, then notifies subscribers.
5. **Asset Serving** (`MainActivity.kt`): loads `index.html`, sets `webSettings.javaScriptEnabled = true`, intercepts non-HTTPS requests to serve static assets from `$ASSET_PREFIX/www/...`.

---

## Building & Publishing to GitHub

See `HOW_TO_PUBLISH_TO_GITHUB.md` for the step-by-step guide:

1. Create a GitHub repo named `FlowSheet` (public recommended).
2. `git branch -M main && git commit -m "Initial commit"`
3. `git remote add origin https://github.com/<USER>/FlowSheet.git && git push -u origin main`
4. Authenticate with a PAT or SSH key.
5. Push, tag `v1.0`, upload `app/release/app-release.apk`, publish the release.

> ⚠️ **Do NOT commit `.apk` or `.idea/` directories.** They are ignored by `.gitignore` and must go through GitHub Releases.

---

## Configuration

- **Remote origin**: Edit `origin` URL in `git remote` if it was previously created.
- **Git identity**: Already configured globally (`NaseemChoudhary` / `naseemchoudhary0416@gmail.com`).
- **APK signing**: Use a separate keystore outside the project (`~/keystores/flowsheet-release.jks`), enable `optimization { enable = true }` in `build.gradle.kts`. Never commit `.jks` or `.keystore`.

---

## Data Model (Summary)

| Entity | Fields |
|---|---|
| Task | id, title, notes, status, priority, dueDate, createdAt, updatedAt |
| Note | id, title, content, color, pinned, createdAt, updatedAt |
| Habit | id, name, targetPerWeek, completedDates, createdAt, updatedAt |
| Sheet Sync | sheetsUrl, syncToken, data (from Google Sheets/Notion) |

---

## Security & Accessibility

- `usesCleartextTraffic="true"` in manifest — **intentional** for local testing; remove before production.
- All public-facing links require HTTPS (synthetic origin proxy handles redirects).
- No hardcoded secrets found in staged files. Tokens flow via environment variables or localStorage.

---

## Development Workflow

After making changes:

```bash
git add .
git commit -m "Describe what you changed"
git push
```

If `HOW_TO_PUBLISH_TO_GITHUB.md` is still in the folder while committing, it will be added to the repo — delete or `.gitignore` it first.

---

*Generated by ponytail (lazy senior dev mode).*
