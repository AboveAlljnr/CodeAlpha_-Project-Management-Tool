const express = require('express');
const { getOne, getAll, runSql } = require('../db');
const { verifyToken } = require('../middleware/auth');

const router = express.Router({ mergeParams: true });

function checkAccess(projectId, userId) {
  return getOne('SELECT id FROM project_members WHERE project_id = ? AND user_id = ?', [projectId, userId]);
}

router.get('/', verifyToken, (req, res) => {
  if (!checkAccess(req.params.projectId, req.user.id)) return res.status(403).json({ error: 'Access denied' });
  const boards = getAll('SELECT * FROM boards WHERE project_id = ? ORDER BY position ASC', [req.params.projectId]);
  res.json(boards);
});

router.post('/', verifyToken, (req, res) => {
  if (!checkAccess(req.params.projectId, req.user.id)) return res.status(403).json({ error: 'Access denied' });
  const name = (req.body.name || '').trim().slice(0, 100);
  if (!name) return res.status(400).json({ error: 'Board name is required' });
  const maxPos = getOne('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM boards WHERE project_id = ?', [req.params.projectId]);
  const nextPos = maxPos ? maxPos.next : 0;
  const boardId = runSql('INSERT INTO boards (project_id, name, position) VALUES (?, ?, ?)', [req.params.projectId, name, nextPos]);
  const board = getOne('SELECT * FROM boards WHERE id = ?', [boardId]);
  res.status(201).json(board);
});

router.put('/:boardId', verifyToken, (req, res) => {
  const board = getOne('SELECT * FROM boards WHERE id = ?', [req.params.boardId]);
  if (!board) return res.status(404).json({ error: 'Board not found' });
  if (!checkAccess(board.project_id, req.user.id)) return res.status(403).json({ error: 'Access denied' });
  const { name, position } = req.body;
  runSql('UPDATE boards SET name = COALESCE(?, name), position = COALESCE(?, position) WHERE id = ?', [name || null, position !== undefined ? position : null, req.params.boardId]);
  const updated = getOne('SELECT * FROM boards WHERE id = ?', [req.params.boardId]);
  res.json(updated);
});

router.delete('/:boardId', verifyToken, (req, res) => {
  const board = getOne('SELECT * FROM boards WHERE id = ?', [req.params.boardId]);
  if (!board) return res.status(404).json({ error: 'Board not found' });
  if (!checkAccess(board.project_id, req.user.id)) return res.status(403).json({ error: 'Access denied' });
  runSql('DELETE FROM boards WHERE id = ?', [req.params.boardId]);
  res.json({ message: 'Board deleted' });
});

module.exports = router;
