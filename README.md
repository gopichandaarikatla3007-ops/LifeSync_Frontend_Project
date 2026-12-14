# LifeSync — Personal Productivity & Life Management

**Tagline:** *Track your day. Improve your life.*

LifeSync is a privacy-first, local-first personal productivity web application built with **HTML5, CSS3, Vanilla JavaScript (ES6+ modules), IndexedDB, Web Crypto API, Chart.js, Lucide Icons, date-fns, and a Service Worker** — with zero backend dependencies.

---

## Features

- **Dashboard**: Real-time Daily Life Score (`Task 40% + Habit 30% + Focus 20% + Planning 10%`), workload overload banner, KPI cards, weekly activity chart, priority tasks, habits due today, and upcoming events.
- **My Tasks**: Full CRUD, priorities (`Low`, `Medium`, `High`, `Urgent`), statuses (`Pending`, `In Progress`, `Completed`), subtasks, recurring tasks, goal linking, search, filtering, and sorting.
- **Smart Calendar**: Month, Week, Day, and Agenda views with UTC-safe local date handling, all-day and timed events, task deadlines, and quick task rescheduling.
- **Habits**: Daily or weekday-specific schedules, scheduled-occurrence streak engine (unscheduled rest days never break streaks; missed scheduled days do), 7-day & 30-day stats, and habit reminders.
- **Focus Studio**: Drift-free Pomodoro timer using absolute `endTimestamp` (accurate across tab switches and sleep), customizable durations, task linking, and completed session logging.
- **Goals & Milestones**: Milestone-driven and task-linked progress tracking with overdue detection.
- **Daily Journal**: Encrypted private reflections, mood tracking, highlights, and date/keyword search.
- **Smart Day Planner & Overload Detection**: Deterministic rule-based scheduler that ranks tasks by deadline, priority, and duration, avoids calendar event conflicts, and warns on workload overload.
- **Insights**: Interactive Chart.js analytics strictly derived from your actual records.
- **Profile, Settings & Themes**: Customizable workspace profile, light/dark/system themes, configurable date/time formats, week start day, focus defaults, and browser notification reminders.

---

## Privacy & Security Architecture

All user data is encrypted locally on your device before being persisted to IndexedDB:

- **Authenticated Encryption**: AES-256-GCM with unique 96-bit random IVs and Additional Authenticated Data (`lifesync:<store>:<id>:v1`).
- **Envelope Encryption**: PBKDF2-SHA256 (`310,000` iterations, random 16-byte salt) derives a Key Encryption Key (KEK) from your passphrase to wrap a random 256-bit Data Encryption Key (DEK).
- **Zero-Knowledge Memory Model**: Unwrapped keys exist in memory only while the vault is unlocked; locking wipes keys and clears all decrypted state (`clearAppState()`).
- **Backups & Data Control**: Encrypted backup export/restore, optional plain JSON export with warning, configurable auto-lock timer, and complete vault wipe.

---

## Tech Stack

- **Core**: HTML5, CSS3, Vanilla JavaScript (ES6+ Modules)
- **Storage & Crypto**: IndexedDB + Web Crypto API
- **UI & Visualization**: Chart.js, Lucide Icons, date-fns
- **Offline / PWA**: Web App Manifest (`manifest.json`) & Service Worker (`sw.js`)
- **Testing**: Node.js built-in test runner (`node --test`)

---

## Project Structure

```text
LifeSync/
├── index.html               # App shell, security gate, and modal containers
├── manifest.json            # PWA manifest
├── sw.js                    # Service Worker for offline app-shell caching
├── vercel.json              # Static hosting, CSP, and security headers
├── README.md
├── assets/
│   └── icons/
│       └── icon.svg         # App icon
├── css/
│   ├── themes.css           # Light/dark theme tokens
│   ├── style.css            # Base layout and typography
│   ├── components.css       # Reusable UI components
│   ├── dashboard.css        # Dashboard-specific styles
│   └── responsive.css       # Responsive breakpoints
├── js/
│   ├── app.js               # Bootstrap, security gate, vault hydration
│   ├── router.js            # Hash-based client-side router (11 views)
│   ├── state.js             # In-memory decrypted state & default settings
│   ├── database.js          # IndexedDB wrapper
│   ├── encryption.js        # Web Crypto envelope encryption & AES-256-GCM
│   ├── security.js          # Vault lifecycle, auto-lock, backup/restore
│   ├── dashboard.js         # Dashboard view & Daily Life Score
│   ├── tasks.js             # Task management & subtasks
│   ├── calendar.js          # Calendar views & scheduling
│   ├── habits.js            # Habit tracking & scheduled-day streak engine
│   ├── focus.js             # Pomodoro timer & session logging
│   ├── goals.js             # Goals & milestones
│   ├── journal.js           # Encrypted daily journal
│   ├── planner.js           # Smart Day Planner & overload detection
│   ├── analytics.js         # Insights charts & metrics
│   ├── notifications.js     # Reminder loop & browser notifications
│   ├── settings.js          # Profile, privacy, and settings views
│   └── utils.js             # DOM helpers, theming, formatting, modals/toasts
└── tests/
    └── lifesync.test.mjs    # Isolated Node unit tests
```

---

## Local Development & Testing

Serve the project over HTTP (required for ES modules and Service Worker):

```bash
python -m http.server 4173
```

Then open `http://localhost:4173` in your browser.

Run isolated Node unit tests (encryption, streaks, tasks, planner, life score):

```bash
node --test tests/lifesync.test.mjs
```

---

## PWA & Offline Support

LifeSync ships with `manifest.json` and `sw.js` (`lifesync-static-v1`), caching the app shell and static assets so the app can be installed as a standalone PWA and used offline.

---

## Deploy to Vercel (Static Site)

1. Push this repository to GitHub.
2. Open [Vercel](https://vercel.com) and click **Add New → Project**.
3. Import the GitHub repository.
4. Configure as a static site (Framework Preset: **Other**, Build Command: none, Output Directory: `.`).
5. Deploy. `vercel.json` automatically configures HTTPS security headers, CSP, Service Worker scope, and SPA rewrites.
