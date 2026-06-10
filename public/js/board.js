const Board = {
  projectId: null,
  project: null,
  boards: [],
  tasks: {},
  members: [],
  draggedTask: null,
  dragInProgress: false,
  socket: null,
  searchTimer: null,

  async render(projectId) {
    this.projectId = projectId || this.projectId;
    App.showLoading();
    try {
      const [project, boards] = await Promise.all([
        API.get(`/api/projects/${this.projectId}`),
        API.get(`/api/projects/${this.projectId}/boards`),
        API.post('/api/notifications/check-reminders').then(r => {
          if (r.newReminders > 0) App.loadNotifications();
        }).catch(() => {}),
      ]);
      this.project = project;
      this.boards = boards;
      this.members = project.members || [];

      const taskPromises = boards.map(b => API.get(`/api/boards/${b.id}/tasks`));
      const taskResults = await Promise.all(taskPromises);
      this.tasks = {};
      boards.forEach((b, i) => { this.tasks[b.id] = taskResults[i]; });

      this.renderBoard();
      this.initSocket();
    } catch (err) {
      document.getElementById('app').innerHTML = `
        <div class="board-page">
          <div class="empty-state">
            <div class="empty-icon">⚠️</div>
            <h3>Error loading board</h3>
            <p>${App.esc(err.message)}</p>
          </div>
        </div>`;
    }
  },

  renderBoard() {
    const app = document.getElementById('app');
    app.innerHTML = `
      <div class="board-page">
        <div class="board-header">
          <div>
            <a href="#/dashboard" class="back-link">← Dashboard</a>
            <h1>${Dashboard.esc(this.project.name)}</h1>
            <div class="subtitle">
              ${this.project.description ? `<span>${Dashboard.esc(this.project.description)}</span><span>·</span>` : ''}
              <span>👥 ${this.members.length} member${this.members.length !== 1 ? 's' : ''}</span>
              ${this.project.owner_name ? `<span>·</span><span>Owner: ${Dashboard.esc(this.project.owner_name)}</span>` : ''}
            </div>
          </div>
          <div class="board-actions">
            <button id="activity-btn" class="btn btn-ghost btn-sm">📋 Activity</button>
            <button id="settings-btn" class="btn btn-ghost btn-sm">⚙️ Settings</button>
            <button id="add-member-btn" class="btn btn-ghost btn-sm">＋ Invite</button>
            <button id="add-column-btn-header" class="btn btn-primary btn-sm">＋ Add Column</button>
          </div>
        </div>
        <div class="board-container" id="board-container"></div>
      </div>
    `;

    const container = document.getElementById('board-container');

    this.boards.forEach(board => {
      const col = this.createColumn(board);
      container.appendChild(col);
      this.attachColumnEvents(col, board);
    });

    const addColBtn = document.createElement('button');
    addColBtn.className = 'add-column-btn';
    addColBtn.innerHTML = '＋ Add Column';
    addColBtn.addEventListener('click', () => this.showAddColumnModal());
    container.appendChild(addColBtn);

    document.getElementById('add-column-btn-header').addEventListener('click', () => this.showAddColumnModal());
    document.getElementById('add-member-btn').addEventListener('click', () => this.showInviteModal());
    document.getElementById('settings-btn').addEventListener('click', () => this.showSettingsModal());
    document.getElementById('activity-btn').addEventListener('click', () => this.showActivityLog());

    this.initDragDrop();
  },

  createColumn(board) {
    const tasks = this.tasks[board.id] || [];
    const count = tasks.length;
    // Color-code the count badge
    let countClass = '';
    if (count >= 10) countClass = 'count-danger';
    else if (count >= 5) countClass = 'count-warn';

    const col = document.createElement('div');
    col.className = 'board-column';
    col.dataset.boardId = board.id;
    col.innerHTML = `
      <div class="column-header">
        <span title="Double-click to rename">${Dashboard.esc(board.name)}</span>
        <span class="count ${countClass}">${count}</span>
      </div>
      <div class="column-body" data-board="${board.id}">
        ${tasks.map(t => this.createTaskCard(t)).join('')}
      </div>
      <button class="add-task-btn" data-board="${board.id}">＋ Add task</button>
    `;
    return col;
  },

  attachColumnEvents(col, board) {
    col.querySelector('.column-body').addEventListener('drop', (e) => {
      e.preventDefault();
      if (this.draggedTask) this.moveTask(this.draggedTask, board.id);
    });
    col.querySelector('.add-task-btn').addEventListener('click', () => this.showAddTaskModal(board.id));
    col.querySelector('.column-header').addEventListener('dblclick', () => this.showEditColumnModal(board));
  },

  createTaskCard(task) {
    const dueClass = task.due_date ? this.getDueClass(task.due_date) : '';
    const dueLabelMap = { overdue: '🔴 ', upcoming: '🟡 ', normal: '🟢 ', '': '' };
    const assigneeHtml = task.assignee_name
      ? `<span class="task-assignee">
           <span class="task-assignee-avatar">${App.initials(task.assignee_name)}</span>
           ${Dashboard.esc(task.assignee_name)}
         </span>`
      : '';
    const dueHtml = task.due_date
      ? `<span class="task-due ${dueClass}">${(dueLabelMap[dueClass] || '')}${task.due_date}</span>`
      : '';

    return `
      <div class="task-card" draggable="true" data-task-id="${task.id}" data-board-id="${task.board_id}">
        <h4>${Dashboard.esc(task.title)}</h4>
        ${task.description ? `<p class="task-desc">${Dashboard.esc(task.description)}</p>` : ''}
        ${(assigneeHtml || dueHtml) ? `<div class="task-meta">${assigneeHtml}${dueHtml}</div>` : ''}
      </div>
    `;
  },

  getDueClass(dateStr) {
    const due = new Date(dateStr);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diff = due - today;
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    if (days < 0) return 'overdue';
    if (days <= 3) return 'upcoming';
    return 'normal';
  },

  async moveTask(taskId, newBoardId) {
    try {
      await API.put(`/api/tasks/${taskId}`, { board_id: newBoardId });
      if (this.socket) {
        this.socket.emit('task-move', { projectId: this.projectId, taskId, newBoardId });
        this.socket.emit('board-update', { projectId: this.projectId, type: 'task-moved' });
      }
      this.render();
    } catch (err) {
      App.showToast(err.message, 'error');
    } finally {
      this.draggedTask = null;
      this.dragInProgress = false;
    }
  },

  initSocket() {
    const token = API.getToken();
    if (!token) return;
    if (this.socket && this.socket.connected) this.socket.disconnect();

    this.socket = io({ auth: { token } });
    this.socket.on('connect', () => this.socket.emit('join-project', this.projectId));
    this.socket.on('task-moved', (data) => { if (data.projectId == this.projectId) this.render(); });
    this.socket.on('board-updated', () => this.render());
    this.socket.on('comment-added', (data) => {
      if (data.projectId == this.projectId && App.currentTaskId == data.taskId) this.loadComments(data.taskId);
    });
    this.socket.on('notification', (data) => App.showToast(data.message, 'info'));
    this.socket.on('disconnect', () => {
      setTimeout(() => { if (this.socket && !this.socket.connected) this.socket.connect(); }, 3000);
    });
  },

  // --- Modals ---

  showAddTaskModal(boardId) {
    const { overlay, closeAll } = App.showModal(`
      <div class="modal" tabindex="0">
        <div class="modal-header">
          <h3>＋ New Task</h3>
          <button class="close-btn close-modal">&times;</button>
        </div>
        <form>
        <div class="modal-body">
          <div class="form-group">
            <label>Title</label>
            <input type="text" id="task-title" placeholder="What needs to be done?" required maxlength="200">
          </div>
          <div class="form-group">
            <label>Description</label>
            <textarea id="task-desc" rows="3" placeholder="Add details..." maxlength="1000"></textarea>
          </div>
          <div class="form-group">
            <label>Assign to</label>
            <select id="task-assignee">
              <option value="">Unassigned</option>
              ${this.members.map(m => `<option value="${m.id}">${Dashboard.esc(m.username)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label>Due date</label>
            <input type="date" id="task-due">
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-ghost close-modal">Cancel</button>
          <button type="submit" class="btn btn-primary" id="create-task-btn">Create Task</button>
        </div>
        </form>
      </div>
    `);

    overlay.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const title = document.getElementById('task-title').value.trim();
      const description = document.getElementById('task-desc').value.trim();
      const assigned_to = document.getElementById('task-assignee').value || null;
      const due_date = document.getElementById('task-due').value;
      if (!title) return App.showToast('Title is required', 'error');
      const btn = document.getElementById('create-task-btn');
      btn.disabled = true;
      btn.textContent = 'Creating…';
      try {
        await API.post(`/api/boards/${boardId}/tasks`, { title, description, assigned_to, due_date });
        App.showToast('Task created!', 'success');
        closeAll();
        this.render();
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Create Task';
        App.showToast(err.message, 'error');
      }
    });
  },

  showAddColumnModal() {
    const { overlay, closeAll } = App.showModal(`
      <div class="modal" tabindex="0">
        <div class="modal-header">
          <h3>＋ New Column</h3>
          <button class="close-btn close-modal">&times;</button>
        </div>
        <form>
        <div class="modal-body">
          <div class="form-group">
            <label>Column Name</label>
            <input type="text" id="column-name" placeholder="e.g. In Progress" required maxlength="100">
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-ghost close-modal">Cancel</button>
          <button type="submit" class="btn btn-primary">Create Column</button>
        </div>
        </form>
      </div>
    `);

    overlay.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('column-name').value.trim();
      if (!name) return App.showToast('Column name is required', 'error');
      try {
        await API.post(`/api/projects/${this.projectId}/boards`, { name });
        App.showToast('Column created!', 'success');
        closeAll();
        this.render();
      } catch (err) { App.showToast(err.message, 'error'); }
    });
  },

  showEditColumnModal(board) {
    const { overlay, closeAll } = App.showModal(`
      <div class="modal" tabindex="0">
        <div class="modal-header">
          <h3>Edit Column</h3>
          <button class="close-btn close-modal">&times;</button>
        </div>
        <form>
        <div class="modal-body">
          <div class="form-group">
            <label>Column Name</label>
            <input type="text" id="edit-column-name" value="${Dashboard.esc(board.name)}" required maxlength="100">
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-danger btn-sm" id="delete-column">Delete Column</button>
          <div style="display:flex;gap:8px">
            <button type="button" class="btn btn-ghost close-modal">Cancel</button>
            <button type="submit" class="btn btn-primary">Save</button>
          </div>
        </div>
        </form>
      </div>
    `);

    overlay.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('edit-column-name').value.trim();
      if (!name) return App.showToast('Name is required', 'error');
      try {
        await API.put(`/api/boards/${board.id}`, { name });
        App.showToast('Column updated!', 'success');
        closeAll();
        this.render();
      } catch (err) { App.showToast(err.message, 'error'); }
    });

    document.getElementById('delete-column').addEventListener('click', async () => {
      if (!confirm('Delete this column and all its tasks?')) return;
      try {
        await API.del(`/api/boards/${board.id}`);
        App.showToast('Column deleted', 'success');
        closeAll();
        this.render();
      } catch (err) { App.showToast(err.message, 'error'); }
    });
  },

  showTaskDetail(taskId) {
    const boardId = document.querySelector(`.task-card[data-task-id="${taskId}"]`)?.dataset.boardId;
    if (!boardId) return;
    const task = (this.tasks[boardId] || []).find(t => t.id == taskId);
    if (!task) return;

    App.currentTaskId = taskId;
    const dueClass = task.due_date ? this.getDueClass(task.due_date) : '';
    const { overlay, closeAll } = App.showModal(`
      <div class="modal task-detail" tabindex="0">
        <div class="modal-header">
          <h3>${Dashboard.esc(task.title)}</h3>
          <button class="close-btn close-modal">&times;</button>
        </div>
        <div class="modal-body">
          <div>
            <div class="detail-label">Description</div>
            <div class="detail-value" id="task-detail-desc">${task.description ? Dashboard.esc(task.description) : '<span style="opacity:0.5">No description</span>'}</div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
            <div>
              <div class="detail-label">Assigned to</div>
              <div class="detail-value" id="task-detail-assignee">
                ${task.assignee_name
                  ? `<span style="display:flex;align-items:center;gap:8px">
                       <span class="task-assignee-avatar">${App.initials(task.assignee_name)}</span>
                       ${Dashboard.esc(task.assignee_name)}
                     </span>`
                  : '<span style="opacity:0.5">Unassigned</span>'}
              </div>
            </div>
            <div>
              <div class="detail-label">Due date</div>
              <div class="detail-value" id="task-detail-due">
                ${task.due_date
                  ? `<span class="task-due ${dueClass}" style="font-size:13px">${task.due_date}</span>`
                  : '<span style="opacity:0.5">No due date</span>'}
              </div>
            </div>
          </div>
          <div>
            <div class="detail-label">Comments</div>
            <div id="comments-section">
              <div class="loading" style="padding:24px"><div class="spinner"></div></div>
            </div>
            <form style="display:flex;gap:8px;margin-top:12px">
              <input type="text" id="comment-input" placeholder="Write a comment…" required>
              <button type="submit" class="btn btn-primary btn-sm">Post</button>
            </form>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-ghost btn-sm close-modal">Close</button>
          <button class="btn btn-ghost btn-sm" id="edit-task-btn">✏️ Edit</button>
          <button class="btn btn-danger btn-sm" id="delete-task-btn">🗑️ Delete</button>
        </div>
      </div>
    `);

    overlay.querySelector('.close-modal').addEventListener('click', () => { App.currentTaskId = null; });
    this.loadComments(taskId);

    overlay.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('comment-input');
      const content = input.value.trim();
      if (!content) return;
      try {
        await API.post(`/api/tasks/${taskId}/comments`, { content });
        input.value = '';
        this.loadComments(taskId);
        if (this.socket) this.socket.emit('new-comment', { projectId: this.projectId, taskId });
      } catch (err) { App.showToast(err.message, 'error'); }
    });

    document.getElementById('edit-task-btn').addEventListener('click', () => {
      closeAll();
      App.currentTaskId = null;
      this.showEditTaskModal(task);
    });

    document.getElementById('delete-task-btn').addEventListener('click', async () => {
      if (!confirm('Delete this task?')) return;
      try {
        await API.del(`/api/tasks/${taskId}`);
        App.showToast('Task deleted', 'success');
        closeAll();
        App.currentTaskId = null;
        this.render();
      } catch (err) { App.showToast(err.message, 'error'); }
    });
  },

  async loadComments(taskId) {
    try {
      const comments = await API.get(`/api/tasks/${taskId}/comments`);
      const section = document.getElementById('comments-section');
      if (!section) return;
      if (comments.length === 0) {
        section.innerHTML = '<div class="empty-state" style="padding:20px 0"><p style="font-size:13px">No comments yet. Be the first to comment!</p></div>';
        return;
      }
      section.innerHTML = comments.map(c => {
        const isOwn = App.currentUser && c.user_id == App.currentUser.id;
        return `
        <div class="comment-item" data-comment-id="${c.id}">
          <div class="comment-header">
            <span class="comment-avatar">${App.initials(c.username)}</span>
            <strong>${Dashboard.esc(c.username)}</strong>
            <span class="comment-time">${App.timeAgo(c.created_at)}</span>
            ${isOwn ? `
              <span class="comment-actions">
                <button class="comment-edit-btn" title="Edit">✏️</button>
                <button class="comment-delete-btn" title="Delete">🗑️</button>
              </span>
            ` : ''}
          </div>
          <div class="comment-body">${Dashboard.esc(c.content)}</div>
        </div>
      `}).join('');

      section.querySelectorAll('.comment-delete-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          if (!confirm('Delete this comment?')) return;
          const item = btn.closest('.comment-item');
          try {
            await API.del(`/api/comments/${item.dataset.commentId}`);
            this.loadComments(taskId);
          } catch (err) { App.showToast(err.message, 'error'); }
        });
      });

      section.querySelectorAll('.comment-edit-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const item = btn.closest('.comment-item');
          const body = item.querySelector('.comment-body');
          const currentText = body.textContent;
          body.innerHTML = `
            <textarea class="comment-edit-textarea" rows="2" maxlength="1000">${Dashboard.esc(currentText)}</textarea>
            <div style="display:flex;gap:6px;margin-top:6px">
              <button class="btn btn-primary btn-sm comment-save-btn">Save</button>
              <button class="btn btn-ghost btn-sm comment-cancel-btn">Cancel</button>
            </div>
          `;
          body.querySelector('textarea').focus();
          body.querySelector('.comment-save-btn').addEventListener('click', async () => {
            const content = body.querySelector('textarea').value.trim();
            if (!content) return App.showToast('Comment cannot be empty', 'error');
            try {
              await API.put(`/api/comments/${item.dataset.commentId}`, { content });
              this.loadComments(taskId);
            } catch (err) { App.showToast(err.message, 'error'); }
          });
          body.querySelector('.comment-cancel-btn').addEventListener('click', () => {
            body.textContent = currentText;
          });
        });
      });
    } catch (err) { App.showToast(err.message, 'error'); }
  },

  showEditTaskModal(task) {
    const { overlay, closeAll } = App.showModal(`
      <div class="modal" tabindex="0">
        <div class="modal-header">
          <h3>Edit Task</h3>
          <button class="close-btn close-modal">&times;</button>
        </div>
        <form>
        <div class="modal-body">
          <div class="form-group">
            <label>Title</label>
            <input type="text" id="edit-task-title" value="${Dashboard.esc(task.title)}" required maxlength="200">
          </div>
          <div class="form-group">
            <label>Description</label>
            <textarea id="edit-task-desc" rows="3" maxlength="1000">${Dashboard.esc(task.description)}</textarea>
          </div>
          <div class="form-group">
            <label>Assign to</label>
            <select id="edit-task-assignee">
              <option value="">Unassigned</option>
              ${this.members.map(m => `<option value="${m.id}" ${m.id == task.assigned_to ? 'selected' : ''}>${Dashboard.esc(m.username)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label>Due date</label>
            <input type="date" id="edit-task-due" value="${task.due_date || ''}">
          </div>
          <div class="form-group">
            <label>Move to column</label>
            <select id="edit-task-board">
              ${this.boards.map(b => `<option value="${b.id}" ${b.id == task.board_id ? 'selected' : ''}>${Dashboard.esc(b.name)}</option>`).join('')}
            </select>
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
      const title = document.getElementById('edit-task-title').value.trim();
      const description = document.getElementById('edit-task-desc').value.trim();
      const assigned_to = document.getElementById('edit-task-assignee').value || null;
      const due_date = document.getElementById('edit-task-due').value;
      const board_id = document.getElementById('edit-task-board').value;
      if (!title) return App.showToast('Title is required', 'error');
      try {
        await API.put(`/api/tasks/${task.id}`, { title, description, assigned_to, due_date, board_id });
        App.showToast('Task updated!', 'success');
        closeAll();
        this.render();
      } catch (err) { App.showToast(err.message, 'error'); }
    });
  },

  showInviteModal() {
    const { overlay, closeAll } = App.showModal(`
      <div class="modal" tabindex="0">
        <div class="modal-header">
          <h3>Invite Member</h3>
          <button class="close-btn close-modal">&times;</button>
        </div>
        <div class="modal-body">
          <div class="form-group">
            <label>Search users</label>
            <input type="text" id="invite-search" placeholder="Type username or email..." autocomplete="off">
            <div id="search-results" style="margin-top:6px;max-height:160px;overflow-y:auto;border-radius:var(--radius);border:1px solid var(--border)"></div>
          </div>
          ${this.members.length > 0 ? `
            <div>
              <div class="detail-label" style="margin-bottom:10px">Current members</div>
              <div id="member-list">
              ${this.members.map(m => `
                <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border);font-size:13.5px">
                  <span style="display:flex;align-items:center;gap:8px">
                    <span class="task-assignee-avatar">${App.initials(m.username)}</span>
                    <span>${Dashboard.esc(m.username)}</span>
                    <span style="font-size:11px;background:var(--primary-light);color:var(--primary);padding:2px 8px;border-radius:20px;font-weight:600">${m.role}</span>
                  </span>
                  ${m.role !== 'owner' ? `<button class="btn btn-sm btn-danger remove-member" data-user-id="${m.id}">Remove</button>` : ''}
                </div>
              `).join('')}
              </div>
            </div>
          ` : ''}
        </div>
        <div class="modal-footer">
          <button class="btn btn-ghost close-modal">Done</button>
        </div>
      </div>
    `);

    const searchInput = document.getElementById('invite-search');
    const resultsDiv = document.getElementById('search-results');

    searchInput.addEventListener('input', () => {
      clearTimeout(this.searchTimer);
      const q = searchInput.value.trim();
      if (!q) { resultsDiv.innerHTML = ''; resultsDiv.style.display = 'none'; return; }
      resultsDiv.style.display = 'block';
      this.searchTimer = setTimeout(async () => {
        try {
          const users = await API.get(`/api/users/search?q=${encodeURIComponent(q)}`);
          const existingIds = new Set(this.members.map(m => m.id));
          const filtered = users.filter(u => !existingIds.has(u.id));
          resultsDiv.innerHTML = filtered.length === 0
            ? '<div style="padding:12px 16px;color:var(--text-muted);font-size:13px">No users found</div>'
            : filtered.map(u => `
              <div class="search-result-item" data-id="${u.id}" data-name="${Dashboard.esc(u.username)}">
                <strong>${Dashboard.esc(u.username)}</strong>
                <small style="color:var(--text-secondary)">${Dashboard.esc(u.email)}</small>
              </div>
            `).join('');

          resultsDiv.querySelectorAll('.search-result-item').forEach(item => {
            item.addEventListener('click', async () => {
              const userId = parseInt(item.dataset.id);
              const name = item.dataset.name;
              try {
                await API.post(`/api/projects/${this.projectId}/members`, { userId });
                App.showToast(`${name} added to project!`, 'success');
                searchInput.value = '';
                resultsDiv.innerHTML = '';
                closeAll();
                this.render();
              } catch (err) { App.showToast(err.message, 'error'); }
            });
          });
        } catch (err) { App.showToast(err.message, 'error'); }
      }, 300);
    });

    overlay.querySelectorAll('.remove-member').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Remove this member from the project?')) return;
        try {
          await API.del(`/api/projects/${this.projectId}/members/${btn.dataset.userId}`);
          App.showToast('Member removed', 'success');
          closeAll();
          this.render();
        } catch (err) { App.showToast(err.message, 'error'); }
      });
    });
  },

  showSettingsModal() {
    const { overlay, closeAll } = App.showModal(`
      <div class="modal" tabindex="0">
        <div class="modal-header">
          <h3>⚙️ Project Settings</h3>
          <button class="close-btn close-modal">&times;</button>
        </div>
        <form>
        <div class="modal-body">
          <div class="form-group">
            <label>Project Name</label>
            <input type="text" id="settings-name" value="${Dashboard.esc(this.project.name)}" required maxlength="200">
          </div>
          <div class="form-group">
            <label>Description</label>
            <textarea id="settings-desc" rows="3" maxlength="500">${Dashboard.esc(this.project.description)}</textarea>
          </div>
        </div>
        <div class="modal-footer" style="justify-content:space-between">
          <button type="button" class="btn btn-danger btn-sm" id="settings-delete">🗑️ Delete Project</button>
          <div style="display:flex;gap:8px">
            <button type="button" class="btn btn-ghost close-modal">Cancel</button>
            <button type="submit" class="btn btn-primary">Save Changes</button>
          </div>
        </div>
        </form>
      </div>
    `);

    overlay.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('settings-name').value.trim();
      const description = document.getElementById('settings-desc').value.trim();
      if (!name) return App.showToast('Name is required', 'error');
      try {
        await API.put(`/api/projects/${this.projectId}`, { name, description });
        App.showToast('Project updated!', 'success');
        closeAll();
        this.render();
      } catch (err) { App.showToast(err.message, 'error'); }
    });

    document.getElementById('settings-delete').addEventListener('click', async () => {
      if (!confirm('Delete this project permanently? All data will be lost.')) return;
      try {
        await API.del(`/api/projects/${this.projectId}`);
        App.showToast('Project deleted', 'success');
        window.location.hash = '#/dashboard';
      } catch (err) { App.showToast(err.message, 'error'); }
    });
  },

  async showActivityLog() {
    const { overlay } = App.showModal(`
      <div class="modal" tabindex="0" style="max-width:600px">
        <div class="modal-header">
          <h3>📋 Activity Log</h3>
          <button class="close-btn close-modal">&times;</button>
        </div>
        <div class="modal-body" id="activity-log-body">
          <div class="loading" style="padding:40px"><div class="spinner"></div></div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-ghost close-modal">Close</button>
        </div>
      </div>
    `);
    try {
      const logs = await API.get(`/api/projects/${this.projectId}/activity`);
      const body = document.getElementById('activity-log-body');
      if (!body) return;
      if (logs.length === 0) {
        body.innerHTML = '<div class="empty-state"><div class="empty-icon">📭</div><p>No activity yet</p></div>';
        return;
      }
      body.innerHTML = logs.map(l => `
        <div class="activity-item">
          <div class="activity-dot"></div>
          <div>
            <div style="color:var(--text);font-size:13.5px">${Dashboard.esc(l.action)}</div>
            <div style="color:var(--text-muted);font-size:11.5px;margin-top:3px">${App.timeAgo(l.created_at)}</div>
          </div>
        </div>
      `).join('');
    } catch (err) {
      const body = document.getElementById('activity-log-body');
      if (body) body.innerHTML = `<div class="empty-state"><p>Error: ${Dashboard.esc(err.message)}</p></div>`;
    }
  },

  initDragDrop() {
    const container = document.getElementById('board-container');
    if (!container) return;

    container.addEventListener('dragstart', (e) => {
      const card = e.target.closest('.task-card');
      if (!card) return;
      this.draggedTask = card.dataset.taskId;
      this.dragInProgress = true;
      card.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', card.dataset.taskId);
    });

    container.addEventListener('dragend', (e) => {
      const card = e.target.closest('.task-card');
      if (card) card.classList.remove('dragging');
      // Clear flag after a short delay so click handler can check it
      setTimeout(() => { this.dragInProgress = false; }, 50);
    });

    container.addEventListener('dragover', (e) => {
      const body = e.target.closest('.column-body');
      if (!body) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      // Remove drag-over from all columns first
      document.querySelectorAll('.column-body.drag-over').forEach(el => {
        if (el !== body) el.classList.remove('drag-over');
      });
      body.classList.add('drag-over');
    });

    container.addEventListener('dragleave', (e) => {
      const body = e.target.closest?.('.column-body');
      if (body && !body.contains(e.relatedTarget)) {
        body.classList.remove('drag-over');
      }
    });

    container.addEventListener('drop', () => {
      document.querySelectorAll('.column-body.drag-over').forEach(el => el.classList.remove('drag-over'));
    });

    container.addEventListener('click', (e) => {
      // Don't open task detail if a drag just completed
      if (this.dragInProgress) return;
      const card = e.target.closest('.task-card');
      if (!card) return;
      this.showTaskDetail(card.dataset.taskId);
    });
  },
};
