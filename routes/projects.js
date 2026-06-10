const express = require('express');
const { getOne, getAll, runSql } = require('../db');
const { verifyToken } = require('../middleware/auth');

const router = express.Router();

router.get('/', verifyToken, (req, res) => {
  const projects = getAll(`
    SELECT p.*, u.username AS owner_name,
      (SELECT COUNT(*) FROM project_members WHERE project_id = p.id) AS member_count
    FROM projects p
    JOIN users u ON p.created_by = u.id
    JOIN project_members pm ON p.id = pm.project_id
    WHERE pm.user_id = ?
    ORDER BY p.created_at DESC
  `, [req.user.id]);
  res.json(projects);
});

router.post('/', verifyToken, (req, res) => {
  const name = (req.body.name || '').trim().slice(0, 100);
  const description = (req.body.description || '').trim().slice(0, 500);
  if (!name) return res.status(400).json({ error: 'Project name is required' });
  const projectId = runSql('INSERT INTO projects (name, description, created_by) VALUES (?, ?, ?)', [name, description || '', req.user.id]);
  runSql('INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)', [projectId, req.user.id, 'owner']);
  const project = getOne('SELECT * FROM projects WHERE id = ?', [projectId]);
  res.status(201).json(project);
});

router.get('/:id', verifyToken, (req, res) => {
  const project = getOne(`
    SELECT p.*, u.username AS owner_name
    FROM projects p
    JOIN users u ON p.created_by = u.id
    WHERE p.id = ?
  `, [req.params.id]);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const isMember = getOne('SELECT id FROM project_members WHERE project_id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!isMember) return res.status(403).json({ error: 'Access denied' });
  const members = getAll(`
    SELECT u.id, u.username, u.email, u.avatar, pm.role
    FROM project_members pm
    JOIN users u ON pm.user_id = u.id
    WHERE pm.project_id = ?
  `, [req.params.id]);
  res.json({ ...project, members });
});

router.put('/:id', verifyToken, (req, res) => {
  const name = (req.body.name || '').trim().slice(0, 100);
  const description = (req.body.description || '').trim().slice(0, 500);
  const member = getOne('SELECT * FROM project_members WHERE project_id = ? AND user_id = ? AND role = ?', [req.params.id, req.user.id, 'owner']);
  if (!member) return res.status(403).json({ error: 'Only the owner can edit the project' });
  runSql('UPDATE projects SET name = COALESCE(?, name), description = COALESCE(?, description) WHERE id = ?', [name || null, description || null, req.params.id]);
  const project = getOne('SELECT * FROM projects WHERE id = ?', [req.params.id]);
  res.json(project);
});

router.delete('/:id', verifyToken, (req, res) => {
  const member = getOne('SELECT * FROM project_members WHERE project_id = ? AND user_id = ? AND role = ?', [req.params.id, req.user.id, 'owner']);
  if (!member) return res.status(403).json({ error: 'Only the owner can delete the project' });
  runSql('DELETE FROM projects WHERE id = ?', [req.params.id]);
  res.json({ message: 'Project deleted' });
});

router.post('/:id/members', verifyToken, (req, res) => {
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ error: 'userId is required' });
  const member = getOne('SELECT * FROM project_members WHERE project_id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!member || (member.role !== 'owner' && member.role !== 'member')) {
    return res.status(403).json({ error: 'Access denied' });
  }
  const existing = getOne('SELECT id FROM project_members WHERE project_id = ? AND user_id = ?', [req.params.id, userId]);
  if (existing) return res.status(400).json({ error: 'User is already a member' });
  runSql('INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)', [req.params.id, userId, 'member']);
  const user = getOne('SELECT id, username, email, avatar FROM users WHERE id = ?', [userId]);
  const currentUser = getOne('SELECT username FROM users WHERE id = ?', [req.user.id]);
  if (currentUser) {
    runSql('INSERT INTO activity_log (project_id, user_id, action) VALUES (?, ?, ?)',
      [req.params.id, req.user.id, `${currentUser.username} invited ${user ? user.username : 'a new member'}`]);
  }
  res.status(201).json(user);
});

router.delete('/:id/members/:userId', verifyToken, (req, res) => {
  const { id, userId } = req.params;
  const member = getOne('SELECT * FROM project_members WHERE project_id = ? AND user_id = ?', [id, req.user.id]);
  if (!member || member.role !== 'owner') return res.status(403).json({ error: 'Only owner can remove members' });
  if (member.user_id == userId) return res.status(400).json({ error: 'Cannot remove yourself' });
  const removed = getOne('SELECT username FROM users WHERE id = ?', [userId]);
  const currentUser = getOne('SELECT username FROM users WHERE id = ?', [req.user.id]);
  if (currentUser) {
    runSql('INSERT INTO activity_log (project_id, user_id, action) VALUES (?, ?, ?)',
      [id, req.user.id, `${currentUser.username} removed ${removed ? removed.username : 'a member'}`]);
  }
  runSql('DELETE FROM project_members WHERE project_id = ? AND user_id = ?', [id, userId]);
  res.json({ message: 'Member removed' });
});

module.exports = router;
