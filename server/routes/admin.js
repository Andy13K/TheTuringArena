// server/routes/admin.js
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import db from '../db.js';
import { adminMiddleware } from '../middleware/auth.js';

const router = Router();

// Todos los endpoints de admin requieren rol admin
router.use(adminMiddleware);

// ── USUARIOS ─────────────────────────────────────────────────

// GET /api/admin/users
router.get('/users', (req, res) => {
  const users = db.prepare(`
    SELECT id, username, email, role, created_at, last_login
    FROM users ORDER BY created_at DESC
  `).all();
  res.json({ users });
});

// DELETE /api/admin/users/:id
router.delete('/users/:id', (req, res) => {
  const { id } = req.params;
  if (Number(id) === req.user.id)
    return res.status(400).json({ error: 'No puedes eliminar tu propia cuenta' });

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });
  if (user.role === 'admin')
    return res.status(403).json({ error: 'No puedes eliminar otro administrador' });

  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  res.json({ ok: true });
});

// PUT /api/admin/users/:id/role
router.put('/users/:id/role', (req, res) => {
  const { id } = req.params;
  const { role } = req.body;
  if (!['player', 'admin'].includes(role))
    return res.status(400).json({ error: 'Rol inválido' });

  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
  res.json({ ok: true });
});

// PUT /api/admin/users/:id/password
router.put('/users/:id/password', (req, res) => {
  const { id } = req.params;
  const { password } = req.body;
  if (!password || password.length < 6)
    return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });

  const hash = bcrypt.hashSync(password, 10);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, id);
  res.json({ ok: true });
});

// ── API KEYS ──────────────────────────────────────────────────

// GET /api/admin/keys
router.get('/keys', (req, res) => {
  const keys = {
    key1: db.prepare("SELECT value FROM config WHERE key='groq_api_key_1'").get()?.value || '',
    key2: db.prepare("SELECT value FROM config WHERE key='groq_api_key_2'").get()?.value || '',
    key3: db.prepare("SELECT value FROM config WHERE key='groq_api_key_3'").get()?.value || '',
    activeIndex: Number(db.prepare("SELECT value FROM config WHERE key='active_key_index'").get()?.value || 0),
  };
  res.json(keys);
});

// PUT /api/admin/keys
router.put('/keys', (req, res) => {
  const { key1, key2, key3, activeIndex } = req.body;
  const upsert = db.prepare(`
    INSERT INTO config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP
  `);
  if (key1 !== undefined) upsert.run('groq_api_key_1', key1);
  if (key2 !== undefined) upsert.run('groq_api_key_2', key2);
  if (key3 !== undefined) upsert.run('groq_api_key_3', key3);
  if (activeIndex !== undefined) upsert.run('active_key_index', String(activeIndex));
  res.json({ ok: true });
});

// ── PROMPTS ──────────────────────────────────────────────────

// GET /api/admin/prompts
router.get('/prompts', (req, res) => {
  const master = db.prepare("SELECT value FROM config WHERE key='prompt_master'").get()?.value || '';
  const player = db.prepare("SELECT value FROM config WHERE key='prompt_player'").get()?.value || '';
  res.json({ master, player });
});

// PUT /api/admin/prompts
router.put('/prompts', (req, res) => {
  const { master, player } = req.body;
  const upsert = db.prepare(`
    INSERT INTO config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP
  `);
  if (master !== undefined) upsert.run('prompt_master', master);
  if (player !== undefined) upsert.run('prompt_player', player);
  res.json({ ok: true });
});

// ── GAME PROMPTS ─────────────────────────────────────────────

// GET /api/admin/game-prompts
router.get('/game-prompts', (req, res) => {
  const prompts = db.prepare('SELECT * FROM game_prompts ORDER BY mode, order_index, id').all();
  res.json({ prompts });
});

// POST /api/admin/game-prompts
router.post('/game-prompts', (req, res) => {
  const { mode, title, content, type, duration_seconds, order_index } = req.body;
  if (!title?.trim() || !content?.trim())
    return res.status(400).json({ error: 'Título y contenido son requeridos' });
  if (!['libre', 'interrogatorio'].includes(mode))
    return res.status(400).json({ error: 'Modo inválido' });
  const result = db.prepare(
    'INSERT INTO game_prompts (mode, title, content, type, duration_seconds, order_index, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)'
  ).run(mode, title.trim(), content.trim(), type || 'pregunta', duration_seconds || 60, order_index ?? 0);
  const created = db.prepare('SELECT * FROM game_prompts WHERE id = ?').get(result.lastInsertRowid);
  res.json({ prompt: created });
});

// PUT /api/admin/game-prompts/:id
router.put('/game-prompts/:id', (req, res) => {
  const { id } = req.params;
  const { mode, title, content, type, duration_seconds, order_index } = req.body;
  const prompt = db.prepare('SELECT * FROM game_prompts WHERE id = ?').get(id);
  if (!prompt) return res.status(404).json({ error: 'Prompt no encontrado' });
  const newMode = mode ?? prompt.mode;
  if (!['libre', 'interrogatorio'].includes(newMode))
    return res.status(400).json({ error: 'Modo inválido' });
  db.prepare(`
    UPDATE game_prompts
    SET mode=?, title=?, content=?, type=?, duration_seconds=?, order_index=?, updated_at=CURRENT_TIMESTAMP
    WHERE id=?
  `).run(
    newMode,
    title?.trim() ?? prompt.title,
    content?.trim() ?? prompt.content,
    type ?? prompt.type,
    duration_seconds ?? prompt.duration_seconds,
    order_index ?? prompt.order_index,
    id
  );
  res.json({ ok: true });
});

// PUT /api/admin/game-prompts/:id/toggle
router.put('/game-prompts/:id/toggle', (req, res) => {
  const { id } = req.params;
  db.prepare('UPDATE game_prompts SET is_active = 1 - is_active, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(id);
  res.json({ ok: true });
});

// DELETE /api/admin/game-prompts/:id
router.delete('/game-prompts/:id', (req, res) => {
  const { id } = req.params;
  db.prepare('DELETE FROM game_prompts WHERE id = ?').run(id);
  res.json({ ok: true });
});

// ── ROOMS (ADMIN) ─────────────────────────────────────────────

// GET /api/admin/rooms
router.get('/rooms', (req, res) => {
  const rooms = db.prepare(`
    SELECT r.id, r.mode, r.status, r.created_at,
           COALESCE(u.display_name, u.username) as host_username,
           COUNT(DISTINCT rp.user_id) as player_count,
           gs.current_round, gs.current_phase
    FROM rooms r
    LEFT JOIN users u ON u.id = r.host_id
    LEFT JOIN room_players rp ON rp.room_id = r.id
    LEFT JOIN game_sessions gs ON gs.room_id = r.id AND gs.status = 'playing'
    WHERE r.status != 'finished'
    GROUP BY r.id
    ORDER BY r.created_at DESC
  `).all();
  res.json({ rooms });
});

// DELETE /api/admin/rooms/:code — forzar cierre
router.delete('/rooms/:code', (req, res) => {
  const code = req.params.code.toUpperCase();
  db.prepare("UPDATE rooms SET status = 'finished' WHERE id = ?").run(code);
  db.prepare(
    "UPDATE game_sessions SET status = 'finished', ended_at = CURRENT_TIMESTAMP WHERE room_id = ? AND status = 'playing'"
  ).run(code);
  res.json({ ok: true });
});

// ── STATS ─────────────────────────────────────────────────────

// GET /api/admin/stats
router.get('/stats', (req, res) => {
  const totalUsers = db.prepare("SELECT COUNT(*) as n FROM users WHERE role='player'").get().n;
  const totalRooms = db.prepare("SELECT COUNT(*) as n FROM rooms").get().n;
  const activeRooms = db.prepare("SELECT COUNT(*) as n FROM rooms WHERE status='playing'").get().n;
  const totalSessions = db.prepare("SELECT COUNT(*) as n FROM game_sessions").get().n;
  const totalAnswers = db.prepare("SELECT COUNT(*) as n FROM player_answers").get().n;
  const totalVotes = db.prepare("SELECT COUNT(*) as n FROM votes").get().n;
  const topModeRow = db.prepare(
    "SELECT mode, COUNT(*) as n FROM game_sessions GROUP BY mode ORDER BY n DESC LIMIT 1"
  ).get();
  const topMode = topModeRow ? topModeRow.mode : '—';
  const recentUsers = db.prepare(`
    SELECT id, username, email, created_at, last_login
    FROM users WHERE role='player'
    ORDER BY created_at DESC LIMIT 10
  `).all();
  res.json({ totalUsers, totalRooms, activeRooms, totalSessions, totalAnswers, totalVotes, topMode, recentUsers });
});

export default router;
