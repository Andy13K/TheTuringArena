// server/routes/admin.js
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import db from '../db.js';
import { adminMiddleware } from '../middleware/auth.js';

const router = Router();
const VALID_PROMPT_MODES = ['libre', 'interrogatorio', 'pulso_humano'];

// Todos los endpoints de admin requieren rol admin
router.use(adminMiddleware);

function closeEmptyRooms(io = null) {
  const emptyRooms = db.prepare(`
    SELECT r.id
    FROM rooms r
    LEFT JOIN room_players rp ON rp.room_id = r.id AND rp.is_ai = 0
    WHERE r.status NOT IN ('closed', 'finished')
    GROUP BY r.id
    HAVING COUNT(rp.user_id) = 0
  `).all();
  const finishSessions = db.prepare(
    "UPDATE game_sessions SET status = 'finished', current_phase = 'finished', ended_at = COALESCE(ended_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP WHERE room_id = ? AND status = 'playing'"
  );
  const closeRoom = db.prepare("UPDATE rooms SET status = 'closed' WHERE id = ?");
  const clearPlayers = db.prepare('DELETE FROM room_players WHERE room_id = ?');
  for (const room of emptyRooms) {
    finishSessions.run(room.id);
    closeRoom.run(room.id);
    clearPlayers.run(room.id);
    if (io) io.to(room.id).emit('room:dissolved', { roomCode: room.id, reason: 'empty' });
  }
  return emptyRooms.length;
}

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
  if (!VALID_PROMPT_MODES.includes(mode))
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
  if (!VALID_PROMPT_MODES.includes(newMode))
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
  closeEmptyRooms(req.app.get('io'));
  const rooms = db.prepare(`
    SELECT r.id, r.mode, r.status, r.created_at,
           COALESCE(u.display_name, u.username) as host_username,
           COUNT(DISTINCT rp.user_id) as player_count,
           gs.current_round, gs.current_phase
    FROM rooms r
    LEFT JOIN users u ON u.id = r.host_id
    LEFT JOIN room_players rp ON rp.room_id = r.id
    LEFT JOIN game_sessions gs ON gs.room_id = r.id AND gs.status = 'playing'
    WHERE r.status NOT IN ('finished', 'closed')
    GROUP BY r.id
    ORDER BY r.created_at DESC
  `).all();
  res.json({ rooms });
});

// DELETE /api/admin/rooms/:code — forzar cierre
router.delete('/rooms/:code', (req, res) => {
  const code = req.params.code.toUpperCase();
  const room = db.prepare('SELECT id FROM rooms WHERE id = ?').get(code);
  if (!room) return res.status(404).json({ error: 'Sala no encontrada' });

  db.prepare("UPDATE rooms SET status = 'closed' WHERE id = ?").run(code);
  db.prepare('DELETE FROM room_players WHERE room_id = ?').run(code);
  db.prepare(
    "UPDATE game_sessions SET status = 'finished', ended_at = CURRENT_TIMESTAMP WHERE room_id = ? AND status = 'playing'"
  ).run(code);
  const io = req.app.get('io');
  if (io) io.to(code).emit('room:dissolved', { roomCode: code, reason: 'admin_closed' });
  res.json({ ok: true });
});

// ── STATS ─────────────────────────────────────────────────────

router.get('/sessions', (req, res) => {
  const sessions = db.prepare(`
    SELECT gs.id, gs.room_id, gs.mode, gs.status, gs.current_phase, gs.current_round,
           gs.started_at, gs.ended_at, r.status as room_status,
           COALESCE(
             NULLIF((SELECT COUNT(*) FROM game_session_players WHERE game_session_id = gs.id), 0),
             NULLIF((SELECT COUNT(DISTINCT player_id) FROM player_scores WHERE game_session_id = gs.id), 0),
             NULLIF((SELECT COUNT(DISTINCT player_id) FROM player_answers WHERE game_session_id = gs.id), 0),
             0
           ) as player_count,
           COALESCE((SELECT COUNT(*) FROM game_session_players WHERE game_session_id = gs.id AND is_ai = 1), 0) as ai_count,
           COUNT(DISTINCT gr.id) as round_count,
           COUNT(DISTINCT gm.id) as message_count,
           COUNT(DISTINCT pa.id) as answer_count,
           COUNT(DISTINCT v.id) as vote_count
    FROM game_sessions gs
    LEFT JOIN rooms r ON r.id = gs.room_id
    LEFT JOIN game_rounds gr ON gr.game_session_id = gs.id
    LEFT JOIN game_messages gm ON gm.game_session_id = gs.id
    LEFT JOIN player_answers pa ON pa.game_session_id = gs.id
    LEFT JOIN votes v ON v.game_session_id = gs.id
    GROUP BY gs.id
    ORDER BY gs.started_at DESC
    LIMIT 100
  `).all();
  res.json({ sessions });
});

router.get('/sessions/:id', (req, res) => {
  const id = Number(req.params.id);
  const session = db.prepare(`
    SELECT gs.*, r.status as room_status
    FROM game_sessions gs
    LEFT JOIN rooms r ON r.id = gs.room_id
    WHERE gs.id = ?
  `).get(id);
  if (!session) return res.status(404).json({ error: 'Partida no encontrada' });
  let settings = {};
  try { settings = JSON.parse(session.settings_snapshot || '{}'); } catch {}

  let players = db.prepare(`
    SELECT gsp.*, COALESCE(u.display_name, u.username) as current_username
    FROM game_session_players gsp
    LEFT JOIN users u ON u.id = gsp.player_id
    WHERE gsp.game_session_id = ?
    ORDER BY gsp.is_ai ASC, gsp.joined_at ASC
  `).all(id);
  if (!players.length) {
    players = db.prepare(`
      SELECT DISTINCT pa.player_id, COALESCE(u.display_name, u.username) as username,
             COALESCE(u.display_name, u.username) as current_username,
             COALESCE(u.display_name, u.username) as alias,
             'player' as role,
             0 as is_ai
      FROM player_answers pa
      LEFT JOIN users u ON u.id = pa.player_id
      WHERE pa.game_session_id = ?
      UNION
      SELECT DISTINCT ps.player_id, COALESCE(u.display_name, u.username) as username,
             COALESCE(u.display_name, u.username) as current_username,
             COALESCE(u.display_name, u.username) as alias,
             'player' as role,
             0 as is_ai
      FROM player_scores ps
      LEFT JOIN users u ON u.id = ps.player_id
      WHERE ps.game_session_id = ?
    `).all(id, id);
  }
  const rounds = db.prepare(`
    SELECT gr.*, gp.title as prompt_title, gp.content as prompt_content, gp.type as prompt_type
    FROM game_rounds gr
    LEFT JOIN game_prompts gp ON gp.id = gr.prompt_id
    WHERE gr.game_session_id = ?
    ORDER BY gr.round_number ASC
  `).all(id).map(r => {
    try { return { ...r, result_metadata: r.result_metadata ? JSON.parse(r.result_metadata) : null }; }
    catch { return { ...r, result_metadata: null }; }
  });
  const messages = db.prepare(`
    SELECT gm.*, COALESCE(gsp.alias, u.display_name, u.username) as alias, COALESCE(gsp.is_ai, 0) as is_ai
    FROM game_messages gm
    LEFT JOIN game_session_players gsp ON gsp.game_session_id = gm.game_session_id AND gsp.player_id = gm.player_id
    LEFT JOIN users u ON u.id = gm.player_id
    WHERE gm.game_session_id = ?
    ORDER BY gm.created_at ASC, gm.id ASC
  `).all(id);
  const answers = db.prepare(`
    SELECT pa.*, COALESCE(gsp.alias, u.display_name, u.username) as alias, COALESCE(gsp.is_ai, 0) as is_ai
    FROM player_answers pa
    LEFT JOIN game_session_players gsp ON gsp.game_session_id = pa.game_session_id AND gsp.player_id = pa.player_id
    LEFT JOIN users u ON u.id = pa.player_id
    WHERE pa.game_session_id = ?
    ORDER BY pa.round_id ASC, pa.submitted_at ASC
  `).all(id);
  const votes = db.prepare(`
    SELECT v.*,
           COALESCE(voter.alias, voterUser.display_name, voterUser.username) as voter_alias,
           COALESCE(targetPlayer.alias, targetUser.display_name, targetUser.username) as target_alias,
           pa.answer_text as target_answer
    FROM votes v
    LEFT JOIN game_session_players voter ON voter.game_session_id = v.game_session_id AND voter.player_id = v.voter_player_id
    LEFT JOIN users voterUser ON voterUser.id = v.voter_player_id
    LEFT JOIN player_answers pa ON pa.id = v.target_answer_id
    LEFT JOIN game_session_players targetPlayer ON targetPlayer.game_session_id = v.game_session_id AND targetPlayer.player_id = pa.player_id
    LEFT JOIN users targetUser ON targetUser.id = pa.player_id
    WHERE v.game_session_id = ?
    ORDER BY v.round_id ASC, v.created_at ASC
  `).all(id);
  const scores = db.prepare(`
    SELECT ps.*, COALESCE(gsp.alias, u.display_name, u.username) as alias, COALESCE(gsp.is_ai, 0) as is_ai
    FROM player_scores ps
    LEFT JOIN game_session_players gsp ON gsp.game_session_id = ps.game_session_id AND gsp.player_id = ps.player_id
    LEFT JOIN users u ON u.id = ps.player_id
    WHERE ps.game_session_id = ?
    ORDER BY ps.score DESC, alias ASC
  `).all(id);

  res.json({ session: { ...session, settings_snapshot: undefined, settings }, players, rounds, messages, answers, votes, scores });
});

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
