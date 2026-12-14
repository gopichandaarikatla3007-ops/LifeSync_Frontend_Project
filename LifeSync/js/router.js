/**
 * LifeSync Client-Side Hash Router
 * Maps all 11 Workspace & Personal routes to their active view renderers.
 */

import { appState } from './state.js';
import { isUnlocked } from './security.js';
import { clearChildren, refreshIcons } from './utils.js';
import { renderDashboardView, destroyDashboardChart } from './dashboard.js';
import { renderTasksView } from './tasks.js';
import { renderCalendarView } from './calendar.js';
import { renderHabitsView } from './habits.js';
import { renderFocusView } from './focus.js';
import { renderGoalsView } from './goals.js';
import { renderInsightsView, destroyActiveCharts } from './analytics.js';
import { renderJournalView } from './journal.js';
import { renderProfileView, renderPrivacyView, renderSettingsView } from './settings.js';

const ROUTE_META = {
  dashboard: { title: 'Dashboard', subtitle: 'Your daily command center', render: renderDashboardView },
  tasks:     { title: 'My Tasks', subtitle: 'Organize, prioritize, and complete your work', render: renderTasksView },
  calendar:  { title: 'Calendar', subtitle: 'Events, task deadlines, and daily schedules', render: renderCalendarView },
  habits:    { title: 'Habits', subtitle: 'Scheduled-day streaks and routine tracking', render: renderHabitsView },
  focus:     { title: 'Focus Studio', subtitle: 'Deep work Pomodoro timer with session tracking', render: renderFocusView },
  goals:     { title: 'Goals', subtitle: 'Long-term milestones and measurable progress', render: renderGoalsView },
  insights:  { title: 'Insights', subtitle: 'Real analytics from your encrypted records', render: renderInsightsView },
  journal:   { title: 'Daily Journal', subtitle: 'Encrypted private reflections and mood log', render: renderJournalView },
  profile:   { title: 'My Profile', subtitle: 'Personal identity and lifetime vault summary', render: renderProfileView },
  privacy:   { title: 'Privacy & Security', subtitle: 'AES-256-GCM vault keys, backups, and data control', render: renderPrivacyView },
  settings:  { title: 'Settings', subtitle: 'Themes, date/time formats, and reminders', render: renderSettingsView }
};

export const router = {
  navigate(routeName) {
    const key = ROUTE_META[routeName] ? routeName : 'dashboard';
    appState.currentRoute = key;
    if (window.location.hash !== `#/${key}`) {
      window.location.hash = `#/${key}`;
    } else {
      this.renderCurrentRoute();
    }
  },

  getRouteFromHash() {
    const raw = (window.location.hash || '').replace(/^#\/?/, '').split('?')[0];
    return ROUTE_META[raw] ? raw : 'dashboard';
  },

  renderCurrentRoute() {
    if (!isUnlocked()) return;

    const routeKey = this.getRouteFromHash();
    appState.currentRoute = routeKey;
    const meta = ROUTE_META[routeKey];

    const titleEl = document.getElementById('page-title');
    const subEl = document.getElementById('page-subtitle');
    if (titleEl) titleEl.textContent = meta.title;
    if (subEl) subEl.textContent = meta.subtitle;

    // Update active nav item
    document.querySelectorAll('.nav-item-btn').forEach(btn => {
      const active = btn.dataset.route === routeKey;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });

    destroyDashboardChart();
    destroyActiveCharts();

    const container = document.getElementById('view-container');
    if (!container) return;
    clearChildren(container);
    meta.render(container);
    refreshIcons(container);
  }
};
