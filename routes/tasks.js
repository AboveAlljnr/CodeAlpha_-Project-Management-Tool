const express = require('express');
const { getOne, getAll, runSql } = require('../db');
const { verifyToken } = require('../middleware/auth');

const router = express.Router({ mergeParams: true });

function checkBoardAccess(boardId, userId) {
  const board = getOne('SELECT * FROM boards WHERE id = ?', [boardId]);
  if (!board) return null;
  const member = getOne('SELECT id FROM project_members WHERE project_id = ? AND user_id = ?', [board.project_id, userId]);
  return member ? board : null;
}

router.get('/', verifyToken, (req, res) => {
  const board = checkBoardAccess(req.params.boardId, req.user.id);
  if (!board) return res.status(403).json({ error: 'Access denied' });
  const tasks = getAll(`
    SELECT t.*, u.username AS assignee_name
    FROM tasks t
    LEFT JOIN users u ON t.assigned_to = u.id
    WHERE t.board_id = ?
    ORDER BY t.position ASC
  `, [req.params.boardId]);
  res.json(tasks);
});

router.post('/', verifyToken, (req, res) => {
  const board = checkBoardAccess(req.params.boardId, req.user.id);
  if (!board) return res.status(403).json({ error: 'Access denied' });
  const title = (req.body.title || '').trim().slice(0, 200);
  const description = (req.body.description || '').trim().slice(0, 1000);
  const assigned_to = req.body.assigned_to || null;
  const due_date = req.body.due_date || '';
  if (!title) return res.status(400).json({ error: 'Task title is required' });
  const maxPos = getOne('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM tasks WHERE board_id = ?', [req.params.boardId]);
  const nextPos = maxPos ? maxPos.next : 0;
  const taskId = runSql(
    'INSERT INTO tasks (board_id, title, description, assigned_to, due_date, position) VALUES (?, ?, ?, ?, ?, ?)',
    [req.params.boardId, title, description || '', assigned_to || null, due_date || '', nextPos]
  );
  const task = getOne(`
    SELECT t.*, u.username AS assignee_name
    FROM tasks t
    LEFT JOIN users u ON t.assigned_to = u.id
    WHERE t.id = ?
  `, [taskId]);
  const user = getOne('SELECT username FROM users WHERE id = ?', [req.user.id]);
  if (user) {
    runSql('INSERT INTO activity_log (project_id, user_id, action) VALUES (?, ?, ?)',
      [board.project_id, req.user.id, `${user.username} created task "${task.title}"`]);
  }
  res.status(201).json(task);
});

router.put('/:taskId', verifyToken, (req, res) => {
  const task = getOne('SELECT * FROM tasks WHERE id = ?', [req.params.taskId]);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  const board = checkBoardAccess(task.board_id, req.user.id);
  if (!board) return res.status(403).json({ error: 'Access denied' });
  let { title, description, board_id, assigned_to, due_date, position } = req.body;
  if (title !== undefined) title = String(title).trim().slice(0, 200);
  if (description !== undefined) description = String(description).trim().slice(0, 1000);

  const setFields = [];
  const setParams = [];
  if (title !== undefined) { setFields.push('title = ?'); setParams.push(title); }
  if (description !== undefined) { setFields.push('description = ?'); setParams.push(description); }
  if (board_id !== undefined) { setFields.push('board_id = ?'); setParams.push(board_id); }
  if (assigned_to !== undefined) { setFields.push('assigned_to = ?'); setParams.push(assigned_to); }
  if (due_date !== undefined) { setFields.push('due_date = ?'); setParams.push(due_date); }
  if (position !== undefined) { setFields.push('position = ?'); setParams.push(position); }
  setFields.push('updated_at = CURRENT_TIMESTAMP');
  setParams.push(req.params.taskId);

  if (setFields.length > 0) {
    runSql(`UPDATE tasks SET ${setFields.join(', ')} WHERE id = ?`, setParams);
  }

  const updated = getOne(`
    SELECT t.*, u.username AS assignee_name
    FROM tasks t
    LEFT JOIN users u ON t.assigned_to = u.id
    WHERE t.id = ?
  `, [req.params.taskId]);
  res.json(updated);
});

router.delete('/:taskId', verifyToken, (req, res) => {
  const task = getOne('SELECT * FROM tasks WHERE id = ?', [req.params.taskId]);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  const board = checkBoardAccess(task.board_id, req.user.id);
  if (!board) return res.status(403).json({ error: 'Access denied' });
  runSql('DELETE FROM tasks WHERE id = ?', [req.params.taskId]);
  res.json({ message: 'Task deleted' });
});

module.exports = router;
