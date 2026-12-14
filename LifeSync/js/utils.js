/**
 * LifeSync Shared Utilities
 * Safe DOM helpers, local date/time utilities, toasts, modals, and theme management.
 */

export function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Safe DOM element builder.
 * Strings in children are ALWAYS assigned via textContent to prevent XSS.
 */
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [key, val] of Object.entries(attrs)) {
      if (val === undefined || val === null || val === false) continue;
      if (key === 'className') {
        node.className = val;
      } else if (key === 'text') {
        node.textContent = String(val);
      } else if (key === 'dataset' && typeof val === 'object') {
        for (const [dKey, dVal] of Object.entries(val)) {
          if (dVal !== undefined && dVal !== null) node.dataset[dKey] = String(dVal);
        }
      } else if (key === 'style' && typeof val === 'object') {
        Object.assign(node.style, val);
      } else if (key.startsWith('on') && typeof val === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), val);
      } else if (val === true) {
        node.setAttribute(key, '');
      } else {
        node.setAttribute(key, String(val));
      }
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else if (child instanceof Node) {
      node.appendChild(child);
    }
  }
  return node;
}

export function icon(name, size = 16) {
  const i = document.createElement('i');
  i.setAttribute('data-lucide', name);
  i.style.width = `${size}px`;
  i.style.height = `${size}px`;
  return i;
}

export function refreshIcons(root = document) {
  if (typeof globalThis.lucide !== 'undefined' && typeof globalThis.lucide.createIcons === 'function') {
    globalThis.lucide.createIcons({ root });
  }
}

export function clearChildren(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

/* ---------------- Local Date & Time Helpers (UTC-shift safe) ---------------- */

export function toLocalDateKey(date = new Date()) {
  const d = date instanceof Date ? date : parseLocalDate(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseLocalDate(dateKey) {
  if (dateKey instanceof Date) {
    return new Date(dateKey.getFullYear(), dateKey.getMonth(), dateKey.getDate());
  }
  if (typeof dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    const [y, m, d] = dateKey.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  const parsed = new Date(dateKey);
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

export function addDaysLocal(dateInput, days) {
  const df = globalThis.dateFns;
  const base = parseLocalDate(dateInput);
  if (df && typeof df.addDays === 'function') {
    return df.addDays(base, days);
  }
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
  return next;
}

export function diffDaysLocal(laterInput, earlierInput) {
  const df = globalThis.dateFns;
  const a = parseLocalDate(laterInput);
  const b = parseLocalDate(earlierInput);
  if (df && typeof df.differenceInCalendarDays === 'function') {
    return df.differenceInCalendarDays(a, b);
  }
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcA - utcB) / 86400000);
}

export function startOfWeekLocal(dateInput, weekStartsOn = 1) {
  const df = globalThis.dateFns;
  const base = parseLocalDate(dateInput);
  if (df && typeof df.startOfWeek === 'function') {
    return df.startOfWeek(base, { weekStartsOn });
  }
  const day = base.getDay();
  const diff = (day - weekStartsOn + 7) % 7;
  return addDaysLocal(base, -diff);
}

export function formatDateDisplay(dateInput, formatPref = 'MMM d, yyyy') {
  if (!dateInput) return '';
  const d = parseLocalDate(dateInput);
  const df = globalThis.dateFns;
  if (df && typeof df.format === 'function') {
    try {
      return df.format(d, formatPref);
    } catch {
      return df.format(d, 'MMM d, yyyy');
    }
  }
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatTimeDisplay(timeStr, timeFormat = '12h') {
  if (!timeStr || !/^\d{2}:\d{2}$/.test(timeStr)) return '';
  if (timeFormat === '24h') return timeStr;
  const [hStr, mStr] = timeStr.split(':');
  let h = Number(hStr);
  const period = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${mStr} ${period}`;
}

export function formatMinutes(mins) {
  const total = Math.max(0, Math.round(Number(mins) || 0));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function getGreeting(date = new Date()) {
  const h = date.getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/* ---------------- Validation Helpers ---------------- */

export function sanitizeString(val, maxLen = 500) {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export function isValidDateKey(val) {
  if (typeof val !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

/* ---------------- Toast Notifications ---------------- */

export function showToast(title, message = '', type = 'info', duration = 3800) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = el('div', { className: `toast toast-${type}`, role: 'status' }, [
    el('div', { className: 'toast-content' }, [
      el('div', { className: 'toast-title', text: title }),
      message ? el('div', { className: 'toast-message', text: message }) : null
    ]),
    el('button', {
      type: 'button',
      className: 'btn btn-ghost btn-icon btn-sm',
      'aria-label': 'Dismiss notification',
      onClick: () => toast.remove()
    }, [icon('x', 14)])
  ]);

  container.appendChild(toast);
  refreshIcons(toast);

  if (duration > 0) {
    setTimeout(() => {
      if (toast.isConnected) toast.remove();
    }, duration);
  }
}

/* ---------------- Accessible Modal & Confirm Dialog ---------------- */

let activeModalCleanup = null;

export function closeModal() {
  const overlay = document.getElementById('modal-overlay');
  if (!overlay) return;
  overlay.hidden = true;
  clearChildren(document.getElementById('modal-body'));
  clearChildren(document.getElementById('modal-footer'));
  if (typeof activeModalCleanup === 'function') {
    activeModalCleanup();
    activeModalCleanup = null;
  }
}

export function openModal({ title, body, footer = [], size = 'md', onClose = null }) {
  const overlay = document.getElementById('modal-overlay');
  const dialog = document.getElementById('modal-dialog');
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');
  const footerEl = document.getElementById('modal-footer');
  const closeBtn = document.getElementById('modal-close-btn');

  if (!overlay || !dialog) return;

  closeModal();

  const previouslyFocused = document.activeElement;
  dialog.className = size === 'lg' ? 'modal-dialog modal-lg' : 'modal-dialog';
  titleEl.textContent = title;

  if (body instanceof Node) {
    bodyEl.appendChild(body);
  } else if (typeof body === 'string') {
    bodyEl.appendChild(el('p', { text: body }));
  }

  for (const btn of footer) {
    if (btn instanceof Node) footerEl.appendChild(btn);
  }
  footerEl.hidden = footer.length === 0;

  overlay.hidden = false;
  refreshIcons(dialog);

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
    }
  };
  const onOverlayClick = (e) => {
    if (e.target === overlay) closeModal();
  };
  const onCloseClick = () => closeModal();

  document.addEventListener('keydown', onKeyDown);
  overlay.addEventListener('click', onOverlayClick);
  closeBtn.addEventListener('click', onCloseClick);

  activeModalCleanup = () => {
    document.removeEventListener('keydown', onKeyDown);
    overlay.removeEventListener('click', onOverlayClick);
    closeBtn.removeEventListener('click', onCloseClick);
    if (typeof onClose === 'function') onClose();
    if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
      previouslyFocused.focus();
    }
  };

  const firstInput = dialog.querySelector('input, select, textarea, button:not(#modal-close-btn)');
  if (firstInput) firstInput.focus();
}

export function confirmDialog({
  title = 'Confirm Action',
  message = 'Are you sure?',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  danger = false
}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      closeModal();
      resolve(val);
    };

    const cancelBtn = el('button', {
      type: 'button',
      className: 'btn btn-secondary',
      text: cancelText,
      onClick: () => finish(false)
    });

    const confirmBtn = el('button', {
      type: 'button',
      className: `btn ${danger ? 'btn-danger' : 'btn-primary'}`,
      text: confirmText,
      onClick: () => finish(true)
    });

    openModal({
      title,
      body: el('p', { text: message, style: { margin: '0' } }),
      footer: [cancelBtn, confirmBtn],
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      }
    });
  });
}

/* ---------------- Theme Management ---------------- */

let systemMediaQuery = null;

export function applyTheme(preference = 'system') {
  const root = document.documentElement;
  let effective = preference;

  if (preference === 'system') {
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    effective = prefersDark ? 'dark' : 'light';
  }

  root.setAttribute('data-theme', effective);
  try {
    localStorage.setItem('lifesync_theme', preference);
  } catch {
    // Ignore storage errors in restricted modes
  }

  const themeBtn = document.getElementById('topbar-theme-btn');
  if (themeBtn) {
    clearChildren(themeBtn);
    themeBtn.appendChild(icon(effective === 'dark' ? 'sun' : 'moon', 18));
    refreshIcons(themeBtn);
  }
}

export function initThemeWatcher(getPreference) {
  if (!window.matchMedia) return;
  systemMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
  systemMediaQuery.addEventListener('change', () => {
    if (getPreference() === 'system') {
      applyTheme('system');
    }
  });
}
