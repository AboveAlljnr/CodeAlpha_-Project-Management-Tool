const Auth = {
  renderLogin() {
    document.getElementById('app').innerHTML = `
      <div class="auth-page">
        <div class="form-card">
          <div class="auth-logo">
            <div class="auth-logo-icon">⬡</div>
            <h1>ProjectFlow</h1>
          </div>
          <h2>Welcome back</h2>
          <p class="subtitle">Sign in to continue to your projects</p>
          <form id="login-form">
            <div class="form-group">
              <label>Email address</label>
              <input type="email" id="login-email" required placeholder="you@example.com" autocomplete="email">
            </div>
            <div class="form-group">
              <label>Password</label>
              <input type="password" id="login-password" required placeholder="••••••••" autocomplete="current-password">
            </div>
            <button type="submit" id="login-btn" class="btn btn-primary" style="width:100%;justify-content:center;margin-top:4px">
              Sign in
            </button>
          </form>
          <div class="auth-link">Don't have an account? <a href="#/register">Create one free</a></div>
        </div>
      </div>
    `;

    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('login-email').value;
      const password = document.getElementById('login-password').value;
      const btn = document.getElementById('login-btn');
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner" style="width:16px;height:16px;border-width:2px;margin:0"></span> Signing in…';
      try {
        const data = await API.post('/api/auth/login', { email, password });
        API.setToken(data.token);
        App.setupNavbar(data.user);
        App.initNotifications();
        App.loadNotifications();
        App.showToast('Signed in successfully', 'success');
        window.location.hash = '#/dashboard';
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Sign in';
        App.showToast(err.message, 'error');
        // Shake the card
        const card = document.querySelector('.form-card');
        card.classList.remove('shake');
        void card.offsetWidth; // reflow
        card.classList.add('shake');
      }
    });
  },

  renderRegister() {
    document.getElementById('app').innerHTML = `
      <div class="auth-page">
        <div class="form-card">
          <div class="auth-logo">
            <div class="auth-logo-icon">⬡</div>
            <h1>ProjectFlow</h1>
          </div>
          <h2>Create account</h2>
          <p class="subtitle">Start managing your projects for free</p>
          <form id="register-form">
            <div class="form-group">
              <label>Username</label>
              <input type="text" id="reg-username" required placeholder="johndoe" autocomplete="username">
            </div>
            <div class="form-group">
              <label>Email address</label>
              <input type="email" id="reg-email" required placeholder="you@example.com" autocomplete="email">
            </div>
            <div class="form-group">
              <label>Password</label>
              <input type="password" id="reg-password" required placeholder="At least 6 characters" minlength="6" autocomplete="new-password">
            </div>
            <button type="submit" id="register-btn" class="btn btn-primary" style="width:100%;justify-content:center;margin-top:4px">
              Create account
            </button>
          </form>
          <div class="auth-link">Already have an account? <a href="#/login">Sign in</a></div>
        </div>
      </div>
    `;

    document.getElementById('register-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = document.getElementById('reg-username').value;
      const email = document.getElementById('reg-email').value;
      const password = document.getElementById('reg-password').value;
      const btn = document.getElementById('register-btn');
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner" style="width:16px;height:16px;border-width:2px;margin:0"></span> Creating account…';
      try {
        const data = await API.post('/api/auth/register', { username, email, password });
        API.setToken(data.token);
        App.setupNavbar(data.user);
        App.initNotifications();
        App.loadNotifications();
        App.showToast('Account created! Welcome 🎉', 'success');
        window.location.hash = '#/dashboard';
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Create account';
        App.showToast(err.message, 'error');
        const card = document.querySelector('.form-card');
        card.classList.remove('shake');
        void card.offsetWidth;
        card.classList.add('shake');
      }
    });
  },
};
