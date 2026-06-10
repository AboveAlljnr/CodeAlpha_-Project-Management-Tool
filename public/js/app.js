const App = {
  currentTaskId: null,
  currentUser: null,

  async init() {
    window.addEventListener('hashchange', () => this.router());
    const token = API.getToken();

    const isDark = localStorage.getItem('darkMode') === 'true';
    if (isDark) document.body.classList.add('dark');
    const dt = document.getElementById('dark-toggle');
    dt.textContent = isDark ? '☀️' : '🌙';
    dt.addEventListener('click', () => {
      document.body.classList.toggle('dark');
      const d = document.body.classList.contains('dark');
      localStorage.setItem('darkMode', d);
      dt.textContent = d ? '☀️' : '🌙';
    });

    if (token) {
      try {
        const user = await API.get('/api/auth/me');
        this.setupNavbar(user);
        this.initNotifications();
        this.loadNotifications();
      } catch {
        API.clearToken();
      }
    }
    this.initConsentBanner();
    this.router();
  },

  setupNavbar(user) {
    this.currentUser = user;
    document.getElementById('navbar').classList.remove('hidden');
    document.getElementById('nav-username').textContent = user.username;

    // Set avatar initials
    const avatar = document.getElementById('nav-avatar');
    if (avatar) {
      const initials = user.username
        ? user.username.slice(0, 2).toUpperCase()
        : '?';
      avatar.textContent = initials;
      avatar.title = user.username;
    }

    const btn = document.getElementById('logout-btn');
    const newBtn = btn.cloneNode(true);
    btn.parentNode.replaceChild(newBtn, btn);
    newBtn.addEventListener('click', () => {
      API.clearToken();
      this.currentUser = null;
      document.getElementById('navbar').classList.add('hidden');
      window.location.hash = '#/login';
      this.showToast('Logged out successfully', 'success');
    });
  },

  router() {
    const hash = window.location.hash || '#/login';
    const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
    const route = parts[0] || 'login';
    const param = parts[1] || null;

    if (!API.getToken() && route !== 'login' && route !== 'register' && route !== 'privacy') {
      window.location.hash = '#/login';
      return;
    }

    if (route === 'login') {
      Auth.renderLogin();
    } else if (route === 'register') {
      Auth.renderRegister();
    } else if (route === 'dashboard') {
      Dashboard.render();
    } else if (route === 'project') {
      Board.render(param);
    } else if (route === 'privacy') {
      this.renderPrivacy();
    } else {
      window.location.hash = API.getToken() ? '#/dashboard' : '#/login';
    }
  },

  showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `<span class="toast-icon"></span><span>${this.esc(message)}</span>`;
    container.appendChild(toast);
    const ms = type === 'error' ? 5000 : 3000;
    setTimeout(() => {
      if (!toast.parentNode) return;
      toast.classList.add('removing');
      setTimeout(() => toast.remove(), 260);
    }, ms);
  },

  showModal(html) {
    const prev = document.querySelector('.modal-overlay');
    if (prev) prev.remove();
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = html;

    const closeAll = () => {
      overlay.remove();
      document.body.classList.remove('modal-open');
    };

    overlay.querySelectorAll('.close-modal').forEach(el => el.addEventListener('click', closeAll));
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeAll(); });
    overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(); });

    const forms = overlay.querySelectorAll('form');
    forms.forEach(f => f.addEventListener('submit', (e) => e.preventDefault()));

    document.body.appendChild(overlay);
    document.body.classList.add('modal-open');

    const firstInput = overlay.querySelector('input:not([type="hidden"])');
    if (firstInput) setTimeout(() => firstInput.focus(), 100);

    overlay.focus();
    return { overlay, closeAll };
  },

  async loadNotifications() {
    if (!API.getToken()) return;
    try {
      const notifs = await API.get('/api/notifications');
      const unread = notifs.filter(n => !n.read);
      const badge = document.getElementById('notif-badge');
      if (unread.length > 0) {
        badge.textContent = unread.length > 99 ? '99+' : unread.length;
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }
      return notifs;
    } catch { return []; }
  },

  renderNotifications(notifs) {
    const list = document.getElementById('notif-list');
    if (!list) return;
    if (!notifs || notifs.length === 0) {
      list.innerHTML = '<div class="notif-empty">No notifications yet 🎉</div>';
      return;
    }
    list.innerHTML = notifs.map(n => `
      <div class="notif-item ${n.read ? '' : 'notif-unread'}" data-id="${n.id}">
        <div class="notif-message">${this.esc(n.message)}</div>
        <div class="notif-time">${this.timeAgo(n.created_at)}</div>
      </div>
    `).join('');
    list.querySelectorAll('.notif-item').forEach(item => {
      item.addEventListener('click', async () => {
        try {
          await API.put(`/api/notifications/${item.dataset.id}/read`);
          item.classList.remove('notif-unread');
          const notifs = await this.loadNotifications();
          const badge = document.getElementById('notif-badge');
          const unread = (notifs || []).filter(n => !n.read).length;
          if (unread > 0) {
            badge.textContent = unread > 99 ? '99+' : unread;
            badge.classList.remove('hidden');
          } else {
            badge.classList.add('hidden');
          }
        } catch { /* ignore */ }
      });
    });
  },

  initNotifications() {
    const bell = document.getElementById('notification-bell');
    const btn = document.getElementById('notif-btn');
    const dropdown = document.getElementById('notif-dropdown');
    if (!bell || !btn || !dropdown) return;

    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      dropdown.classList.toggle('hidden');
      if (!dropdown.classList.contains('hidden')) {
        const notifs = await this.loadNotifications();
        this.renderNotifications(notifs);
      }
    });

    document.addEventListener('click', (e) => {
      if (!bell.contains(e.target)) {
        dropdown.classList.add('hidden');
      }
    });
  },

  renderPrivacy() {
    document.getElementById('app').innerHTML = `
      <div class="privacy-page">
        <div class="privacy-card">
          <a href="#/dashboard" class="privacy-back" style="color:var(--text-secondary);text-decoration:none;font-size:13px">&larr; Back</a>
          <h1>Privacy Policy</h1>
          <p class="privacy-date">Last updated: June 2026</p>

          <h2>Data We Collect</h2>
          <p>When you create an account, we collect your <strong>username</strong>, <strong>email address</strong>, and a <strong>hashed password</strong>. We also store <strong>project data</strong> you create: project names, descriptions, task boards, task cards, comments, and member assignments.</p>

          <h2>How We Use Your Data</h2>
          <p>Your data is used solely to operate the ProjectFlow application — authentication, project collaboration, and task management. We do not sell, rent, or share your personal data with third parties.</p>

          <h2>Data Storage</h2>
          <p>All data is stored locally in a SQLite database on the server. Your authentication token is persisted in your browser's <strong>localStorage</strong>. No cookies are used.</p>

          <h2>Data Retention</h2>
          <p>Your data remains until you or a project owner deletes it. Deleting your account removes your personal data, though content you created in shared projects may persist under other members' ownership.</p>

          <h2>Your Rights</h2>
          <p>You may request a copy of your data or ask for its deletion at any time by contacting the project administrator.</p>

          <h2>Contact</h2>
          <p>For privacy concerns, please contact the project administrator.</p>
        </div>
      </div>
    `;
  },

  initConsentBanner() {
    const banner = document.getElementById('consent-banner');
    const gotIt = document.getElementById('consent-got-it');
    if (!banner || !gotIt) return;
    if (localStorage.getItem('consentGiven') === 'true') {
      banner.style.display = 'none';
      return;
    }
    banner.style.display = 'flex';
    gotIt.addEventListener('click', () => {
      localStorage.setItem('consentGiven', 'true');
      banner.style.display = 'none';
    });
  },

  showLoading(container) {
    if (typeof container === 'string') container = document.getElementById(container);
    if (!container) container = document.getElementById('app');
    container.innerHTML = `
      <div class="loading">
        <div class="spinner"></div>
        <p>Loading...</p>
      </div>`;
  },

  /** Escape HTML to prevent XSS */
  esc(s) {
    if (!s) return '';
    const d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
  },

  /** Relative time helper */
  timeAgo(dateStr) {
    const date = new Date(dateStr);
    const seconds = Math.floor((Date.now() - date) / 1000);
    if (seconds < 60) return 'just now';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d ago`;
    return date.toLocaleDateString();
  },

  /** Get initials from a username */
  initials(name) {
    if (!name) return '?';
    return name.slice(0, 2).toUpperCase();
  },
};

document.addEventListener('DOMContentLoaded', () => App.init());
