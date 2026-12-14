# LifeSync — Personal Productivity & Life Management

**Tagline:** *Track your day. Improve your life.*

LifeSync is a privacy-first, local-first personal productivity web application built with **HTML5, CSS3, Vanilla JavaScript (ES6+ modules), IndexedDB, Web Crypto API, Chart.js, Lucide Icons, date-fns, and a Service Worker** — with zero backend dependencies.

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
- **Privacy & Security**:
  - AES-256-GCM authenticated encryption with unique 96-bit random IVs and AAD (`lifesync:<store>:<id>:v1`).
  - Envelope encryption: PBKDF2-SHA256 (`310,000` iterations, random 16-byte salt) derives a KEK to wrap a random 256-bit DEK.
  - Unwrapped keys exist in memory only while unlocked; locking wipes keys and decrypted state.
  - Encrypted backup export/restore, optional plain JSON export with warning, auto-lock timer, and complete vault wipe.

## Local Development & Testing

Serve the project over HTTP (required for ES modules and Service Worker):

```bash
python -m http.server 4173
```

Run isolated Node unit tests (encryption, streaks, tasks, planner, life score):

```bash
node --test tests/lifesync.test.mjs
```

## Deploy to Vercel (Static Site)

1. Push this repository to GitHub.
2. Open [Vercel](https://vercel.com) and click **Add New → Project**.
3. Import the GitHub repository.
4. Configure as a static site (Framework Preset: **Other**, Build Command: none, Output Directory: `.`).
5. Deploy. `vercel.json` automatically configures HTTPS security headers, CSP, Service Worker scope, and SPA rewrites.
