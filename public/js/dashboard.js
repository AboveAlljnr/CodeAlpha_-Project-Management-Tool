const Dashboard = {
  async render() {
    App.showLoading();
    try {
      const [projects] = await Promise.all([
        API.get('/api/projects'),
        API.post('/api/notifications/check-reminders').then(r => {
          if (r.newReminders > 0) App.loadNotifications();
        }).catch(() => {})
      ]);
      this.renderProjects(projects);
    } catch (err) {
      document.getElementById('app').innerHTML = `
        <div class="dashboard">
          <div class="empty-state">
            <div class="empty-icon">⚠️</div>
            <h3>Something went wrong</h3>
            <p>${App.esc(err.message)}</p>
          </div>
        </div>`;
    }
  },

  renderProjects(projects) {
    const user = App.currentUser;
    const app = document.getElementById('app');
    app.innerHTML = `
      <div class="dashboard">
        ${user ? `
          <div class="welcome-banner">
            <div>
              <h2>Good to see you, ${App.esc(user.username)}! 👋</h2>
              <p>You have ${projects.length} project${projects.length !== 1 ? 's' : ''}. Keep up the great work!</p>
            </div>
          </div>
        ` : ''}
        <div class="dashboard-header">
          <div>
            <h1>My Projects <span class="count-badge">${projects.length}</span></h1>
          </div>
          <button id="new-project-btn" class="btn btn-primary">＋ New Project</button>
        </div>
        <div class="project-grid" id="project-grid">
          ${projects.length === 0 ? `
            <div class="empty-state" style="grid-column:1/-1">
              <div class="empty-icon">📋</div>
              <h3>No projects yet</h3>
              <p>Create your first project to get started.</p>
            </div>` : ''}
        </div>
      </div>
    `;

    const grid = document.getElementById('project-grid');
    projects.forEach((p, i) => {
      const card = document.createElement('div');
      card.className = 'project-card';
      card.style.animationDelay = `${i * 60}ms`;
      card.innerHTML = `
        <div class="card-actions">
          <button class="edit-project" data-id="${p.id}" title="Edit">✏️</button>
          <button class="delete-project" data-id="${p.id}" title="Delete">🗑️</button>
        </div>
        <h3>${App.esc(p.name)}</h3>
        <p>${App.esc(p.description) || '<em style="opacity:0.6">No description</em>'}</p>
        <div class="project-meta">
          <span class="pill">👤 ${App.esc(p.owner_name)}</span>
          <span class="pill">👥 ${p.member_count} member${p.member_count !== 1 ? 's' : ''}</span>
        </div>
      `;
      card.addEventListener('click', (e) => {
        if (e.target.closest('.card-actions')) return;
        window.location.hash = `#/project/${p.id}`;
      });
      card.querySelector('.edit-project').addEventListener('click', (e) => {
        e.stopPropagation();
        this.showEditModal(p);
      });
      card.querySelector('.delete-project').addEventListener('click', (e) => {
        e.stopPropagation();
        this.showDeleteModal(p);
      });
      grid.appendChild(card);
    });

    document.getElementById('new-project-btn').addEventListener('click', () => this.showCreateModal());
  },

  showCreateModal() {
    const { overlay, closeAll } = App.showModal(`
      <div class="modal" tabindex="0">
        <div class="modal-header">
          <h3>✨ New Project</h3>
          <button class="close-btn close-modal">&times;</button>
        </div>
        <form>
        <div class="modal-body">
          <div class="form-group">
            <label>Project Name</label>
            <input type="text" id="project-name" placeholder="My Awesome Project" required maxlength="200">
          </div>
          <div class="form-group">
            <label>Description</label>
            <textarea id="project-desc" rows="3" placeholder="What is this project about?" maxlength="500"></textarea>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-ghost close-modal">Cancel</button>
          <button type="submit" class="btn btn-primary" id="create-project-btn">Create Project</button>
        </div>
        </form>
      </div>
    `);

    overlay.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('project-name').value.trim();
      const description = document.getElementById('project-desc').value.trim();
      if (!name) return App.showToast('Project name is required', 'error');
      const btn = document.getElementById('create-project-btn');
      btn.disabled = true;
      btn.textContent = 'Creating…';
      try {
        await API.post('/api/projects', { name, description });
        App.showToast('Project created!', 'success');
        closeAll();
        this.render();
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Create Project';
        App.showToast(err.message, 'error');
      }
    });
  },

  showEditModal(project) {
    const { overlay, closeAll } = App.showModal(`
      <div class="modal" tabindex="0">
        <div class="modal-header">
          <h3>Edit Project</h3>
          <button class="close-btn close-modal">&times;</button>
        </div>
        <form>
        <div class="modal-body">
          <div class="form-group">
            <label>Project Name</label>
            <input type="text" id="edit-project-name" value="${App.esc(project.name)}" required maxlength="200">
          </div>
          <div class="form-group">
            <label>Description</label>
            <textarea id="edit-project-desc" rows="3" maxlength="500">${App.esc(project.description)}</textarea>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-ghost close-modal">Cancel</button>
          <button type="submit" class="btn btn-primary">Save Changes</button>
        </div>
        </form>
      </div>
    `);

    overlay.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('edit-project-name').value.trim();
      const description = document.getElementById('edit-project-desc').value.trim();
      if (!name) return App.showToast('Project name is required', 'error');
      try {
        await API.put(`/api/projects/${project.id}`, { name, description });
        App.showToast('Project updated!', 'success');
        closeAll();
        this.render();
      } catch (err) {
        App.showToast(err.message, 'error');
      }
    });
  },

  showDeleteModal(project) {
    const { overlay, closeAll } = App.showModal(`
      <div class="modal" tabindex="0">
        <div class="modal-header">
          <h3>Delete Project</h3>
          <button class="close-btn close-modal">&times;</button>
        </div>
        <div class="modal-body">
          <p style="font-size:15px;margin-bottom:12px">Are you sure you want to delete <strong>${App.esc(project.name)}</strong>?</p>
          <div style="background:var(--danger-light);border:1px solid rgba(239,68,68,0.2);border-radius:var(--radius);padding:12px 16px;color:var(--danger);font-size:13px;display:flex;gap:8px;align-items:flex-start">
            <span>⚠️</span>
            <span>This action cannot be undone. All boards, tasks, and comments will be permanently deleted.</span>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-ghost close-modal">Cancel</button>
          <button class="btn btn-danger" id="confirm-delete">Delete Project</button>
        </div>
      </div>
    `);

    document.getElementById('confirm-delete').addEventListener('click', async () => {
      try {
        await API.del(`/api/projects/${project.id}`);
        App.showToast('Project deleted', 'success');
        closeAll();
        this.render();
      } catch (err) {
        App.showToast(err.message, 'error');
      }
    });
  },

  // Keep esc as alias for backwards compat with board.js references
  esc(s) { return App.esc(s); },
};
