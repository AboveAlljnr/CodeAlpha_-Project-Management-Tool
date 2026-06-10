const express = require('express');
const { getOne, getAll, runSql } = require('../db');
const { verifyToken } = require('../middleware/auth');

const router = express.Router({ mergeParams: true });

function checkTaskAccess(taskId, userId) {
  const task = getOne('SELECT * FROM tasks WHERE id = ?', [taskId]);
  if (!task) return null;
  const board = getOne('SELECT * FROM boards WHERE id = ?', [task.board_id]);
  if (!board) return null;
  const member = getOne('SELECT id FROM project_members WHERE project_id = ? AND user_id = ?', [board.project_id, userId]);
  return member ? task : null;
}

router.get('/', verifyToken, (req, res) => {
  const task = checkTaskAccess(req.params.taskId, req.user.id);
  if (!task) return res.status(403).json({ error: 'Access denied' });
  const comments = getAll(`
    SELECT c.*, u.username, u.avatar
    FROM comments c
    JOIN users u ON c.user_id = u.id
    WHERE c.task_id = ?
    ORDER BY c.created_at ASC
  `, [req.params.taskId]);
  res.json(comments);
});

router.post('/', verifyToken, (req, res) => {
  const task = checkTaskAccess(req.params.taskId, req.user.id);
  if (!task) return res.status(403).json({ error: 'Access denied' });
  const { content } = req.body;
  if (!content) return res.status(400).json({ error: 'Content is required' });
  const commentId = runSql('INSERT INTO comments (task_id, user_id, content) VALUES (?, ?, ?)', [req.params.taskId, req.user.id, content]);
  const comment = getAll(`
    SELECT c.*, u.username, u.avatar
    FROM comments c
    JOIN users u ON c.user_id = u.id
    WHERE c.id = ?
  `, [commentId]);
  const board = getOne('SELECT project_id FROM boards WHERE id = ?', [task.board_id]);
  const user = getOne('SELECT username FROM users WHERE id = ?', [req.user.id]);
  if (user && board) {
    runSql('INSERT INTO activity_log (project_id, user_id, action, task_id) VALUES (?, ?, ?, ?)',
      [board.project_id, req.user.id, `${user.username} commented on "${task.title}"`, task.id]);
  }
  res.status(201).json(comment[0] || comment);
});

router.delete('/:commentId', verifyToken, (req, res) => {
  const comment = getOne('SELECT * FROM comments WHERE id = ?', [req.params.commentId]);
  if (!comment) return res.status(404).json({ error: 'Comment not found' });
  if (comment.user_id !== req.user.id) return res.status(403).json({ error: 'Can only delete your own comments' });
  runSql('DELETE FROM comments WHERE id = ?', [req.params.commentId]);
  res.json({ message: 'Comment deleted' });
});

module.exports = router;
