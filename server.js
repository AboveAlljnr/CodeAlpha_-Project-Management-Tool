const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const jwt = require('jsonwebtoken');
const { getOne, getAll, runSql } = require('./db');
const { JWT_SECRET, verifyToken } = require('./middleware/auth');

const { getDb } = require('./db');

const authRoutes = require('./routes/auth');
const projectRoutes = require('./routes/projects');
const boardRoutes = require('./routes/boards');
const taskRoutes = require('./routes/tasks');
const commentRoutes = require('./routes/comments');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/auth', authRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/projects/:projectId/boards', boardRoutes);
app.use('/api/boards/:boardId/tasks', taskRoutes);
app.use('/api/tasks/:taskId/comments', commentRoutes);

// Standalone task operations
app.put('/api/tasks/:id', verifyToken, (req, res) => {
  const task = getOne('SELECT * FROM tasks WHERE id = ?', [req.params.id]);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  const board = getOne('SELECT * FROM boards WHERE id = ?', [task.board_id]);
  const member = getOne('SELECT id FROM project_members WHERE project_id = ? AND user_id = ?', [board.project_id, req.user.id]);
  if (!member) return res.status(403).json({ error: 'Access denied' });
  let { title, description, board_id, assigned_to, due_date, position } = req.body;
  if (title !== undefined) title = String(title).trim().slice(0, 200);
  if (description !== undefined) description = String(description).trim().slice(0, 1000);
  const setFields = []; const setParams = [];
  if (title !== undefined) { setFields.push('title = ?'); setParams.push(title); }
  if (description !== undefined) { setFields.push('description = ?'); setParams.push(description); }
  if (board_id !== undefined) { setFields.push('board_id = ?'); setParams.push(board_id); }
  if (assigned_to !== undefined) { setFields.push('assigned_to = ?'); setParams.push(assigned_to); }
  if (due_date !== undefined) { setFields.push('due_date = ?'); setParams.push(due_date); }
  if (position !== undefined) { setFields.push('position = ?'); setParams.push(position); }
  setFields.push('updated_at = CURRENT_TIMESTAMP');
  setParams.push(req.params.id);
  if (setFields.length > 0) {
    runSql(`UPDATE tasks SET ${setFields.join(', ')} WHERE id = ?`, setParams);
  }
  const updated = getOne('SELECT t.*, u.username AS assignee_name FROM tasks t LEFT JOIN users u ON t.assigned_to = u.id WHERE t.id = ?', [req.params.id]);
  const user = getOne('SELECT username FROM users WHERE id = ?', [req.user.id]);
  const username = user ? user.username : 'Someone';
  if (board_id !== undefined && board_id != task.board_id) {
    const newBoard = getOne('SELECT name FROM boards WHERE id = ?', [board_id]);
    logActivity(board.project_id, req.user.id, `${username} moved "${updated.title}" to "${newBoard ? newBoard.name : 'another column'}"`, task.id);
  } else if (title !== undefined || description !== undefined || assigned_to !== undefined || due_date !== undefined) {
    logActivity(board.project_id, req.user.id, `${username} updated "${updated.title}"`, task.id);
  }
  res.json(updated);
});

app.delete('/api/tasks/:id', verifyToken, (req, res) => {
  const task = getOne('SELECT * FROM tasks WHERE id = ?', [req.params.id]);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  const board = getOne('SELECT * FROM boards WHERE id = ?', [task.board_id]);
  const member = getOne('SELECT id FROM project_members WHERE project_id = ? AND user_id = ?', [board.project_id, req.user.id]);
  if (!member) return res.status(403).json({ error: 'Access denied' });
  const user = getOne('SELECT username FROM users WHERE id = ?', [req.user.id]);
  if (user) logActivity(board.project_id, req.user.id, `${user.username} deleted task "${task.title}"`);
  runSql('DELETE FROM tasks WHERE id = ?', [req.params.id]);
  res.json({ message: 'Task deleted' });
});

app.put('/api/comments/:id', verifyToken, (req, res) => {
  const comment = getOne('SELECT * FROM comments WHERE id = ?', [req.params.id]);
  if (!comment) return res.status(404).json({ error: 'Comment not found' });
  if (comment.user_id !== req.user.id) return res.status(403).json({ error: 'Can only edit your own comments' });
  let { content } = req.body;
  if (!content || !content.trim()) return res.status(400).json({ error: 'Content is required' });
  content = String(content).trim().slice(0, 1000);
  runSql('UPDATE comments SET content = ? WHERE id = ?', [content, req.params.id]);
  const updated = getAll(`
    SELECT c.*, u.username, u.avatar
    FROM comments c
    JOIN users u ON c.user_id = u.id
    WHERE c.id = ?
  `, [req.params.id]);
  res.json(updated[0] || updated);
});

app.delete('/api/comments/:id', verifyToken, (req, res) => {
  const comment = getOne('SELECT * FROM comments WHERE id = ?', [req.params.id]);
  if (!comment) return res.status(404).json({ error: 'Comment not found' });
  if (comment.user_id !== req.user.id) return res.status(403).json({ error: 'Can only delete your own comments' });
  runSql('DELETE FROM comments WHERE id = ?', [req.params.id]);
  res.json({ message: 'Comment deleted' });
});

app.get('/api/projects/:projectId/activity', verifyToken, (req, res) => {
  const member = getOne('SELECT id FROM project_members WHERE project_id = ? AND user_id = ?', [req.params.projectId, req.user.id]);
  if (!member) return res.status(403).json({ error: 'Access denied' });
  const logs = getAll(
    `SELECT a.*, u.username FROM activity_log a
     JOIN users u ON a.user_id = u.id
     WHERE a.project_id = ?
     ORDER BY a.created_at DESC LIMIT 50`,
    [req.params.projectId]
  );
  res.json(logs);
});

// Protected user search
app.get('/api/users/search', verifyToken, (req, res) => {
  const { q } = req.query;
  if (!q) return res.json([]);
  const users = getAll(
    'SELECT id, username, email, avatar FROM users WHERE username LIKE ? OR email LIKE ? LIMIT 10',
    [`%${q}%`, `%${q}%`]
  );
  res.json(users);
});

app.get('/api/notifications', verifyToken, (req, res) => {
  const notifications = getAll(
    'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50',
    [req.user.id]
  );
  res.json(notifications);
});

app.post('/api/notifications/check-reminders', verifyToken, (req, res) => {
  const today = new Date().toISOString().split('T')[0];
  const tasks = getAll(
    `SELECT t.*, b.project_id, p.name AS project_name
     FROM tasks t
     JOIN boards b ON t.board_id = b.id
     JOIN projects p ON b.project_id = p.id
     WHERE t.assigned_to = ? AND t.due_date != '' AND t.due_date <= ?
     ORDER BY t.due_date ASC`,
    [req.user.id, today]
  );
  let count = 0;
  tasks.forEach(task => {
    const existing = getOne(
      'SELECT id FROM notifications WHERE user_id = ? AND related_id = ? AND type = ?',
      [req.user.id, task.id, 'due_date']
    );
    if (existing) return;
    const label = task.due_date < today ? 'OVERDUE' : 'DUE TODAY';
    const msg = `[${label}] "${task.title}" in "${task.project_name}"`;
    runSql('INSERT INTO notifications (user_id, message, type, related_id) VALUES (?, ?, ?, ?)',
      [req.user.id, msg, 'due_date', task.id]);
    count++;
  });
  res.json({ newReminders: count });
});

app.put('/api/notifications/:id/read', verifyToken, (req, res) => {
  runSql('UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  res.json({ message: 'Marked as read' });
});

// Activity log helper
function logActivity(projectId, userId, action, taskId) {
  runSql(
    'INSERT INTO activity_log (project_id, user_id, action, task_id) VALUES (?, ?, ?, ?)',
    [projectId, userId, action, taskId || null]
  );
}

// Global error handler
app.use((err, req, res, next) => {
  console.error(err.stack || err.message || err);
  res.status(500).json({ error: 'Internal server error' });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

io.use((socket, next) => {
  const token = socket.handshake.auth.token;
  if (!token) return next(new Error('No token'));
  try {
    socket.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    next(new Error('Invalid token'));
  }
});

io.on('connection', (socket) => {
  socket.on('join-project', (projectId) => {
    socket.join(`project:${projectId}`);
  });

  socket.on('leave-project', (projectId) => {
    socket.leave(`project:${projectId}`);
  });

  socket.on('board-update', (data) => {
    socket.to(`project:${data.projectId}`).emit('board-updated', data);
  });

  socket.on('task-move', (data) => {
    socket.to(`project:${data.projectId}`).emit('task-moved', data);
  });

  socket.on('task-update', (data) => {
    socket.to(`project:${data.projectId}`).emit('task-updated', data);
  });

  socket.on('new-comment', (data) => {
    socket.to(`project:${data.projectId}`).emit('comment-added', data);
  });

  socket.on('new-notification', (data) => {
    io.to(`user:${data.userId}`).emit('notification', data);
  });
});

const PORT = process.env.PORT || 3000;
getDb().then(() => {
  server.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
});
