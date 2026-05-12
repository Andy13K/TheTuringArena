// server/routes/game.js
import { Router } from 'express';
import db from '../db.js';
import { authMiddleware } from '../middleware/auth.js';
import { generatePlayerAnswer, randomFallback, generateAIVoteChoice, generateLibrePrompt, learnFromGame, learnFromRound, generateAIProfile } from '../services/aiService.js';

const router = Router();
router.use(authMiddleware);

const DEFAULT_SETTINGS = {
  rounds: 3,
  answer_duration: 60,
  voting_duration: 30,
  min_players: 2,
  max_players: 8,
};

function genCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

const ALIASES = [
  'Zeta', 'Nova', 'Kira', 'Axel', 'Lyra', 'Orion', 'Vega', 'Nyx',
  'Rune', 'Echo', 'Flux', 'Dex', 'Sora', 'Blaze', 'Crix', 'Wren',
  'Zane', 'Pax', 'Luno', 'Fenn', 'Vox', 'Taro', 'Esca', 'Mira'
];
function randomAlias(usedAliases = []) {
  const available = ALIASES.filter(a => !usedAliases.includes(a));
  if (!available.length) return 'Player' + Math.floor(Math.random() * 999);
  return available[Math.floor(Math.random() * available.length)];
}

function parseSettings(raw) {
  try {
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch (_) {}
  return { ...DEFAULT_SETTINGS };
}

function getRoomWithPlayers(code) {
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(code);
  if (!room) return null;
  const players = db.prepare(`
    SELECT rp.alias, rp.is_ai, rp.joined_at, rp.role,
           COALESCE(u.display_name, u.username) as username,
           u.id as user_id
    FROM room_players rp
    JOIN users u ON u.id = rp.user_id
    WHERE rp.room_id = ?
    ORDER BY rp.joined_at ASC
  `).all(code);
  const hostRow = db.prepare(
    'SELECT COALESCE(display_name, username) as username FROM users WHERE id = ?'
  ).get(room.host_id);
  const settings = parseSettings(room.settings);
  return { ...room, players, host_username: hostRow?.username, settings };
}

function emitRoomUpdate(req, code) {
  const io = req.app.get('io');
  if (io) io.to(code).emit('room:updated', { roomCode: code });
}

// Programa respuesta automática para jugadores IA de la sala
// Selecciona o genera un prompt para la sesión, evitando repetir temas
async function getPromptForSession(sessionId, mode) {
  const usedRows = db.prepare(
    'SELECT prompt_id FROM game_rounds WHERE game_session_id = ? AND prompt_id IS NOT NULL'
  ).all(sessionId);
  const usedIds = usedRows.map(r => r.prompt_id);

  if (mode === 'libre') {
    const usedTitles = usedIds.length
      ? db.prepare(`SELECT title FROM game_prompts WHERE id IN (${usedIds.map(() => '?').join(',')})`).all(...usedIds).map(r => r.title)
      : [];
    const generated = await generateLibrePrompt(usedTitles);
    if (generated) {
      const ins = db.prepare(
        "INSERT INTO game_prompts (mode, title, content, type, duration_seconds, is_active, order_index) VALUES ('libre', ?, ?, 'ia_generado', 60, 1, 999)"
      ).run(generated.title, generated.content);
      return { id: ins.lastInsertRowid, title: generated.title, content: generated.content, mode: 'libre', duration_seconds: 60 };
    }
  }

  // Fallback: prompt de la DB evitando los ya usados en esta sesión
  const excl = usedIds.length ? `AND id NOT IN (${usedIds.map(() => '?').join(',')})` : '';
  const params = [mode, ...usedIds];
  return (
    db.prepare(`SELECT * FROM game_prompts WHERE mode = ? AND is_active = 1 ${excl} ORDER BY RANDOM() LIMIT 1`).get(...params)
    ?? db.prepare('SELECT * FROM game_prompts WHERE mode = ? AND is_active = 1 ORDER BY RANDOM() LIMIT 1').get(mode)
  );
}

function scheduleAIAnswers(code, sessionId, roundId, prompt, io) {
  const aiPlayers = db.prepare(
    'SELECT rp.user_id, rp.alias FROM room_players rp WHERE rp.room_id = ? AND rp.is_ai = 1'
  ).all(code);
  if (!aiPlayers.length) return;

  // Delay = 45-85% del tiempo de respuesta para simular tiempo de reflexión humano
  const roundInfo = db.prepare('SELECT duration_seconds FROM game_rounds WHERE id = ?').get(roundId);
  const duration = roundInfo?.duration_seconds || 60;
  const minDelay = Math.floor(duration * 0.45);
  const maxDelay = Math.floor(duration * 0.85);
  const rangeMs = (maxDelay - minDelay) * 1000;

  // Obtener perfil de la sesión (generado al iniciar partida)
  const sessionData = db.prepare('SELECT settings_snapshot FROM game_sessions WHERE id = ?').get(sessionId);
  const sessionSettings = (() => { try { return JSON.parse(sessionData?.settings_snapshot || '{}'); } catch { return {}; } })();
  const aiProfile = sessionSettings.ai_profile || null;

  for (const ai of aiPlayers) {
    const delay = Math.floor(Math.random() * rangeMs) + minDelay * 1000;
    setTimeout(async () => {
      const round = db.prepare(
        "SELECT id FROM game_rounds WHERE id = ? AND phase = 'answering' AND status = 'active'"
      ).get(roundId);
      if (!round) return;
      const existing = db.prepare('SELECT id FROM player_answers WHERE round_id = ? AND player_id = ?').get(roundId, ai.user_id);
      if (existing) return;

      // Obtener respuestas humanas recientes de esta sesión para contexto de estilo
      const recentHumanAnswers = db.prepare(`
        SELECT pa.answer_text FROM player_answers pa
        JOIN room_players rp ON rp.room_id = pa.room_id AND rp.user_id = pa.player_id
        WHERE pa.game_session_id = ? AND rp.is_ai = 0
        ORDER BY pa.submitted_at DESC LIMIT 12
      `).all(sessionId).map(r => r.answer_text).reverse();

      // Genera respuesta con contexto completo; si falla usa fallback
      const raw = prompt
        ? await generatePlayerAnswer(prompt.title, prompt.content, aiProfile, recentHumanAnswers)
        : null;
      const text = (raw || randomFallback(recentHumanAnswers)).substring(0, 500);

      try {
        db.prepare(
          'INSERT INTO player_answers (game_session_id, round_id, room_id, player_id, answer_text) VALUES (?,?,?,?,?)'
        ).run(sessionId, roundId, code, ai.user_id, text);
      } catch (e) {
        if (String(e).includes('UNIQUE')) return;
        throw e;
      }

      const answeredCount = db.prepare('SELECT COUNT(*) as n FROM player_answers WHERE round_id = ?').get(roundId).n;
      const totalCount = db.prepare('SELECT COUNT(*) as n FROM room_players WHERE room_id = ?').get(code).n;
      if (io) {
        io.to(code).emit('game:answer_submitted', { roomCode: code, roundId, answeredCount, totalCount, playerAlias: ai.alias });
        if (answeredCount >= totalCount) {
          const session = db.prepare('SELECT settings_snapshot FROM game_sessions WHERE id = ?').get(sessionId);
          advanceToVoting(code, sessionId, roundId, session?.settings_snapshot, io);
        }
      }
    }, delay);
  }
}

// Programa voto automático para jugadores IA — analiza respuestas con Groq o vota al azar
function scheduleAIVote(code, sessionId, roundId, io) {
  const aiPlayers = db.prepare(
    'SELECT rp.user_id, rp.alias FROM room_players rp WHERE rp.room_id = ? AND rp.is_ai = 1'
  ).all(code);
  if (!aiPlayers.length) return;

  // Delay = 35-75% del tiempo de votación
  const session = db.prepare('SELECT settings_snapshot FROM game_sessions WHERE id = ?').get(sessionId);
  const settings = parseSettings(session?.settings_snapshot);
  const votingDuration = settings.voting_duration || 30;
  const minDelay = Math.floor(votingDuration * 0.35);
  const maxDelay = Math.floor(votingDuration * 0.75);
  const rangeMs = (maxDelay - minDelay) * 1000;

  for (const ai of aiPlayers) {
    const delay = Math.floor(Math.random() * rangeMs) + minDelay * 1000;
    setTimeout(async () => {
      const round = db.prepare(
        "SELECT id FROM game_rounds WHERE id = ? AND phase = 'voting' AND status = 'active'"
      ).get(roundId);
      if (!round) return;
      const existing = db.prepare('SELECT id FROM votes WHERE round_id = ? AND voter_player_id = ?').get(roundId, ai.user_id);
      if (existing) return;

      // Obtiene respuestas ajenas con texto para análisis
      const answers = db.prepare(
        `SELECT pa.id, pa.answer_text, gp.title as prompt_title
         FROM player_answers pa
         LEFT JOIN game_rounds gr ON gr.id = pa.round_id
         LEFT JOIN game_prompts gp ON gp.id = gr.prompt_id
         WHERE pa.round_id = ? AND pa.player_id != ?`
      ).all(roundId, ai.user_id);
      if (!answers.length) return;

      // Intenta elegir con IA; si no hay key, elige aleatoriamente
      const promptTitle = answers[0]?.prompt_title || 'Pregunta del juego';
      const chosenId = await generateAIVoteChoice(answers, promptTitle)
        ?? answers[Math.floor(Math.random() * answers.length)].id;

      try {
        db.prepare('INSERT INTO votes (game_session_id, round_id, voter_player_id, target_answer_id) VALUES (?,?,?,?)')
          .run(sessionId, roundId, ai.user_id, chosenId);
      } catch (e) {
        if (String(e).includes('UNIQUE')) return;
        throw e;
      }

      const votedCount = db.prepare('SELECT COUNT(*) as n FROM votes WHERE round_id = ?').get(roundId).n;
      const totalCount = db.prepare('SELECT COUNT(*) as n FROM room_players WHERE room_id = ?').get(code).n;
      if (io) {
        io.to(code).emit('game:vote_submitted', { roomCode: code, roundId, votedCount, totalCount, playerAlias: ai.alias });
        if (votedCount >= totalCount) {
          const sess = db.prepare('SELECT settings_snapshot FROM game_sessions WHERE id = ?').get(sessionId);
          advanceToResults(code, sessionId, roundId, sess?.settings_snapshot, io);
        }
      }
    }, delay);
  }
}

// Calcula votos, otorga puntos, emite resultados y avanza a siguiente ronda o termina partida
function advanceToResults(code, sessionId, roundId, settingsRaw, io) {
  const round = db.prepare(
    "SELECT id FROM game_rounds WHERE id = ? AND phase = 'voting' AND status = 'active'"
  ).get(roundId);
  if (!round) return;

  const session = db.prepare('SELECT * FROM game_sessions WHERE id = ?').get(sessionId);
  if (!session) return;
  const settings = parseSettings(settingsRaw ?? session.settings_snapshot);

  const answers = db.prepare(`
    SELECT pa.id, pa.player_id, pa.answer_text, rp.alias,
           COALESCE(u.display_name, u.username) as username,
           COUNT(v.id) as vote_count
    FROM player_answers pa
    JOIN users u ON u.id = pa.player_id
    JOIN room_players rp ON rp.room_id = pa.room_id AND rp.user_id = pa.player_id
    LEFT JOIN votes v ON v.target_answer_id = pa.id AND v.round_id = ?
    WHERE pa.round_id = ?
    GROUP BY pa.id
  `).all(roundId, roundId);

  const updScore = db.prepare(
    'UPDATE player_scores SET score = score + ? WHERE game_session_id = ? AND player_id = ?'
  );
  for (const a of answers) {
    if (a.vote_count > 0) updScore.run(a.vote_count, sessionId, a.player_id);
  }

  db.prepare(
    "UPDATE game_rounds SET phase = 'results', status = 'completed', ended_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).run(roundId);
  db.prepare(
    "UPDATE game_sessions SET current_phase = 'results', updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).run(sessionId);

  const scores = db.prepare(`
    SELECT ps.player_id, ps.score, rp.alias,
           COALESCE(u.display_name, u.username) as username
    FROM player_scores ps
    JOIN users u ON u.id = ps.player_id
    JOIN room_players rp ON rp.room_id = ps.room_id AND rp.user_id = ps.player_id
    WHERE ps.game_session_id = ?
    ORDER BY ps.score DESC
  `).all(sessionId);

  if (!io) return;
  io.to(code).emit('game:round_results', {
    roomCode: code, gameSessionId: sessionId, roundId,
    roundNumber: session.current_round, answers, scores,
  });

  // Aprende de cada ronda para adaptar la IA en las rondas siguientes.
  learnFromRound(sessionId, roundId).catch(() => {});

  setTimeout(async () => {
    const nextRound = session.current_round + 1;
    if (nextRound > settings.rounds) {
      db.prepare(
        "UPDATE game_sessions SET status = 'finished', current_phase = 'finished', ended_at = CURRENT_TIMESTAMP WHERE id = ?"
      ).run(sessionId);
      db.prepare("UPDATE rooms SET status = 'waiting' WHERE id = ?").run(code);

      // Revelar quién era la IA
      const aiPlayer = db.prepare(
        "SELECT rp.alias FROM room_players rp WHERE rp.room_id = ? AND rp.is_ai = 1 LIMIT 1"
      ).get(code);

      io.to(code).emit('game:finished', {
        roomCode: code, gameSessionId: sessionId, scores,
        aiReveal: aiPlayer ? { alias: aiPlayer.alias } : null,
      });

      // Aprender del estilo de los jugadores humanos (fire-and-forget)
      learnFromGame(sessionId).catch(() => {});
    } else {
      const prompt = await getPromptForSession(sessionId, session.mode);
      const newRound = db.prepare(`
        INSERT INTO game_rounds (game_session_id, room_id, prompt_id, round_number, phase, status, duration_seconds)
        VALUES (?, ?, ?, ?, 'answering', 'active', ?)
      `).run(sessionId, code, prompt?.id ?? null, nextRound, settings.answer_duration);
      const newRoundId = newRound.lastInsertRowid;
      db.prepare(
        "UPDATE game_sessions SET current_round = ?, current_phase = 'answering', updated_at = CURRENT_TIMESTAMP WHERE id = ?"
      ).run(nextRound, sessionId);
      io.to(code).emit('game:next_round', {
        roomCode: code, gameSessionId: sessionId, roundId: newRoundId,
        roundNumber: nextRound, prompt: prompt ?? null, settings,
      });
      scheduleAIAnswers(code, sessionId, newRoundId, prompt, io);
      setTimeout(
        () => advanceToVoting(code, sessionId, newRoundId, session.settings_snapshot, io),
        settings.answer_duration * 1000
      );
    }
  }, 8000);
}

// Avanza la ronda de 'answering' a 'voting' (idempotente)
function advanceToVoting(code, sessionId, roundId, settingsRaw, io) {
  const round = db.prepare(
    "SELECT id FROM game_rounds WHERE id = ? AND phase = 'answering' AND status = 'active'"
  ).get(roundId);
  if (!round) return;

  const settings = parseSettings(settingsRaw);
  db.prepare(
    "UPDATE game_rounds SET phase = 'voting', duration_seconds = ?, started_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).run(settings.voting_duration, roundId);
  db.prepare(
    "UPDATE game_sessions SET current_phase = 'voting', updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).run(sessionId);

  if (io) {
    io.to(code).emit('game:voting_started', { roomCode: code, gameSessionId: sessionId, roundId });
    scheduleAIVote(code, sessionId, roundId, io);
    setTimeout(() => {
      const stillVoting = db.prepare(
        "SELECT id FROM game_rounds WHERE id = ? AND phase = 'voting' AND status = 'active'"
      ).get(roundId);
      if (stillVoting) advanceToResults(code, sessionId, roundId, settingsRaw, io);
    }, settings.voting_duration * 1000);
  }
}

// ── ROOMS ────────────────────────────────────────────────────

// POST /api/game/rooms — crear sala
router.post('/rooms', (req, res) => {
  const { mode = 'libre' } = req.body;
  let code = genCode();
  while (db.prepare('SELECT id FROM rooms WHERE id = ?').get(code)) {
    code = genCode();
  }

  const defaultSettingsJson = JSON.stringify(DEFAULT_SETTINGS);
  db.prepare(`INSERT INTO rooms (id, host_id, mode, status, settings) VALUES (?, ?, ?, 'waiting', ?)`)
    .run(code, req.user.id, mode, defaultSettingsJson);

  const hostAlias = randomAlias();
  db.prepare(`INSERT OR IGNORE INTO room_players (room_id, user_id, alias, role) VALUES (?, ?, ?, 'host')`)
    .run(code, req.user.id, hostAlias);

  // La IA siempre se añade automáticamente al crear la sala
  const aiSuffix = Math.random().toString(36).substring(2, 6).toUpperCase();
  const aiUsername = `__ai_${aiSuffix}__`;
  const aiResult = db.prepare(
    "INSERT INTO users (username, email, password_hash, is_anonymous, display_name) VALUES (?, ?, '', 1, 'IA Jugadora')"
  ).run(aiUsername, `${aiUsername}@turing.local`);
  const aiAlias = randomAlias([hostAlias]);
  db.prepare("INSERT INTO room_players (room_id, user_id, alias, is_ai, role) VALUES (?, ?, ?, 1, 'player')")
    .run(code, aiResult.lastInsertRowid, aiAlias);

  const room = getRoomWithPlayers(code);
  res.json({ room, alias: hostAlias });
});

// POST /api/game/rooms/:code/join — unirse a sala
router.post('/rooms/:code/join', (req, res) => {
  const code = req.params.code.toUpperCase();
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(code);

  if (!room) return res.status(404).json({ error: 'Sala no encontrada. Verifica el código.' });
  if (room.status === 'playing') return res.status(400).json({ error: 'La partida ya comenzó.' });
  if (room.status === 'finished') return res.status(400).json({ error: 'Esta partida ya terminó.' });

  const already = db.prepare('SELECT * FROM room_players WHERE room_id = ? AND user_id = ?').get(code, req.user.id);
  if (already) {
    const roomWithPlayers = getRoomWithPlayers(code);
    return res.json({ room: roomWithPlayers, alias: already.alias });
  }

  const settings = parseSettings(room.settings);
  const count = db.prepare('SELECT COUNT(*) as n FROM room_players WHERE room_id = ?').get(code).n;
  if (count >= settings.max_players)
    return res.status(400).json({ error: `La sala está llena (máximo ${settings.max_players} jugadores).` });

  const usedAliases = db.prepare('SELECT alias FROM room_players WHERE room_id = ?').all(code).map(r => r.alias);
  const alias = randomAlias(usedAliases);

  db.prepare(`INSERT INTO room_players (room_id, user_id, alias, role) VALUES (?, ?, ?, 'player')`)
    .run(code, req.user.id, alias);

  const roomWithPlayers = getRoomWithPlayers(code);

  const io = req.app.get('io');
  if (io) io.to(code).emit('room:player_joined', { roomCode: code, username: req.user.username });

  res.json({ room: roomWithPlayers, alias });
});

// GET /api/game/rooms/:code — info de sala
router.get('/rooms/:code', (req, res) => {
  const code = req.params.code.toUpperCase();
  const room = getRoomWithPlayers(code);
  if (!room) return res.status(404).json({ error: 'Sala no encontrada' });
  res.json({ room });
});

// PUT /api/game/rooms/:code/start — iniciar partida (solo anfitrión)
router.put('/rooms/:code/start', async (req, res) => {
  const code = req.params.code.toUpperCase();
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(code);
  if (!room) return res.status(404).json({ error: 'Sala no encontrada' });
  if (room.status !== 'waiting') return res.status(400).json({ error: 'La sala no está en espera' });
  if (room.host_id !== req.user.id) return res.status(403).json({ error: 'Solo el anfitrión puede iniciar la partida' });

  const settings = parseSettings(room.settings);
  const playerCount = db.prepare('SELECT COUNT(*) as n FROM room_players WHERE room_id = ?').get(code).n;
  if (playerCount < settings.min_players)
    return res.status(400).json({ error: `Se necesitan al menos ${settings.min_players} jugadores para iniciar` });

  const sessionResult = db.prepare(`
    INSERT INTO game_sessions (room_id, mode, status, current_round, current_phase, settings_snapshot)
    VALUES (?, ?, 'playing', 1, 'answering', ?)
  `).run(code, room.mode, room.settings || JSON.stringify(settings));
  const gameSessionId = sessionResult.lastInsertRowid;

  // Genera prompt dinámico (async) para modo libre o busca uno de la DB
  let prompt = null;
  try {
    prompt = await getPromptForSession(gameSessionId, room.mode);
  } catch (e) {
    console.error('[game/start] getPromptForSession error:', e.message);
    prompt = db.prepare('SELECT * FROM game_prompts WHERE mode = ? AND is_active = 1 ORDER BY RANDOM() LIMIT 1').get(room.mode) ?? null;
  }

  // Genera perfil secreto para la IA Jugadora basado en el tema de la primera ronda
  let aiProfile = null;
  try {
    aiProfile = await generateAIProfile(prompt?.title || 'conversación grupal');
    if (aiProfile) {
      // Guardar perfil en settings_snapshot para que scheduleAIAnswers lo use
      const enrichedSettings = { ...settings, ai_profile: aiProfile };
      db.prepare('UPDATE game_sessions SET settings_snapshot = ? WHERE id = ?')
        .run(JSON.stringify(enrichedSettings), gameSessionId);
      console.log(`[game/start] AI profile generated: ${aiProfile.nombre} (${aiProfile.ciudad})`);
    }
  } catch (e) {
    console.error('[game/start] generateAIProfile error:', e.message);
  }

  const roundResult = db.prepare(`
    INSERT INTO game_rounds (game_session_id, room_id, prompt_id, round_number, phase, status, duration_seconds)
    VALUES (?, ?, ?, 1, 'answering', 'active', ?)
  `).run(gameSessionId, code, prompt?.id ?? null, settings.answer_duration);
  const roundId = roundResult.lastInsertRowid;

  const players = db.prepare('SELECT user_id FROM room_players WHERE room_id = ?').all(code);
  const insScore = db.prepare('INSERT INTO player_scores (game_session_id, room_id, player_id, score) VALUES (?, ?, ?, 0)');
  for (const p of players) insScore.run(gameSessionId, code, p.user_id);

  db.prepare("UPDATE rooms SET status = 'playing' WHERE id = ?").run(code);

  const io = req.app.get('io');
  if (io) io.to(code).emit('game:started', {
    roomCode: code, gameSessionId, roundId, mode: room.mode,
    currentRound: 1, currentPhase: 'answering', prompt: prompt ?? null, settings,
  });

  scheduleAIAnswers(code, gameSessionId, roundId, prompt, io);
  setTimeout(() => advanceToVoting(code, gameSessionId, roundId, room.settings, io), settings.answer_duration * 1000);

  res.json({ ok: true, gameSessionId });
});

// GET /api/game/rooms/:code/session — estado actual (carga y reconexión)
router.get('/rooms/:code/session', (req, res) => {
  const code = req.params.code.toUpperCase();

  const session = db.prepare(`
    SELECT gs.id, gs.room_id, gs.mode, gs.status, gs.current_round, gs.current_phase,
           gs.settings_snapshot, gs.started_at,
           gr.id as round_id, gr.prompt_id, gr.phase as round_phase,
           gr.duration_seconds, gr.started_at as round_started_at, gr.status as round_status
    FROM game_sessions gs
    LEFT JOIN game_rounds gr ON gr.game_session_id = gs.id AND gr.status = 'active'
    WHERE gs.room_id = ? AND gs.status = 'playing'
    ORDER BY gs.id DESC LIMIT 1
  `).get(code);

  if (!session) return res.json({ session: null });

  const prompt = session.prompt_id
    ? db.prepare('SELECT * FROM game_prompts WHERE id = ?').get(session.prompt_id)
    : null;

  const settings = parseSettings(session.settings_snapshot);

  // Jugadores con estado de "respondió" y "votó"
  const answeredIds = new Set(
    session.round_id
      ? db.prepare('SELECT player_id FROM player_answers WHERE round_id = ?')
          .all(session.round_id).map(r => r.player_id)
      : []
  );

  const isVotingPhase = session.round_phase === 'voting' && session.round_id;
  const votedIds = new Set(
    isVotingPhase
      ? db.prepare('SELECT voter_player_id FROM votes WHERE round_id = ?')
          .all(session.round_id).map(r => r.voter_player_id)
      : []
  );
  const votedCount = votedIds.size;
  const hasVoted = votedIds.has(req.user.id);
  const myVote = isVotingPhase
    ? db.prepare('SELECT target_answer_id FROM votes WHERE round_id = ? AND voter_player_id = ?')
        .get(session.round_id, req.user.id)
    : null;

  const players = db.prepare(`
    SELECT rp.alias, rp.role, rp.user_id,
           COALESCE(u.display_name, u.username) as username
    FROM room_players rp
    JOIN users u ON u.id = rp.user_id
    WHERE rp.room_id = ?
    ORDER BY rp.joined_at ASC
  `).all(code).map(p => ({
    ...p,
    has_answered: answeredIds.has(p.user_id),
    has_voted: votedIds.has(p.user_id),
  }));

  const answeredCount = answeredIds.size;
  const hasAnswered = answeredIds.has(req.user.id);

  // Tiempo restante calculado en servidor
  let timeLeft = session.duration_seconds ?? settings.answer_duration;
  if (session.round_started_at) {
    const startMs = new Date(session.round_started_at.replace(' ', 'T') + 'Z').getTime();
    const elapsed = Math.floor((Date.now() - startMs) / 1000);
    timeLeft = Math.max(0, (session.duration_seconds ?? settings.answer_duration) - elapsed);
  }

  res.json({ session: {
    ...session, settings, prompt, players,
    answered_count: answeredCount, has_answered: hasAnswered,
    voted_count: votedCount, has_voted: hasVoted, voted_answer_id: myVote?.target_answer_id ?? null,
    time_left: timeLeft,
  }});
});

// POST /api/game/rooms/:code/answers — enviar respuesta
router.post('/rooms/:code/answers', (req, res) => {
  const code = req.params.code.toUpperCase();
  const { answer_text } = req.body;

  if (!answer_text?.trim()) return res.status(400).json({ error: 'La respuesta no puede estar vacía' });
  const clean = answer_text.trim().replace(/[<>&"']/g, c =>
    ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c] ?? c)
  ).substring(0, 500);

  const session = db.prepare(
    "SELECT * FROM game_sessions WHERE room_id = ? AND status = 'playing' ORDER BY id DESC LIMIT 1"
  ).get(code);
  if (!session) return res.status(404).json({ error: 'No hay partida activa' });

  const round = db.prepare(
    "SELECT * FROM game_rounds WHERE game_session_id = ? AND phase = 'answering' AND status = 'active'"
  ).get(session.id);
  if (!round) return res.status(400).json({ error: 'No estás en fase de respuesta' });

  const player = db.prepare('SELECT * FROM room_players WHERE room_id = ? AND user_id = ?').get(code, req.user.id);
  if (!player) return res.status(403).json({ error: 'No estás en esta sala' });

  try {
    db.prepare(
      'INSERT INTO player_answers (game_session_id, round_id, room_id, player_id, answer_text) VALUES (?,?,?,?,?)'
    ).run(session.id, round.id, code, req.user.id, clean);
  } catch (e) {
    if (String(e).includes('UNIQUE')) return res.status(400).json({ error: 'Ya enviaste tu respuesta para esta ronda' });
    throw e;
  }

  const answeredCount = db.prepare('SELECT COUNT(*) as n FROM player_answers WHERE round_id = ?').get(round.id).n;
  const totalCount = db.prepare('SELECT COUNT(*) as n FROM room_players WHERE room_id = ?').get(code).n;

  const io = req.app.get('io');
  if (io) io.to(code).emit('game:answer_submitted', {
    roomCode: code, roundId: round.id, answeredCount, totalCount, playerAlias: player.alias,
  });

  // Si todos respondieron → avanzar a votación antes del timer
  if (answeredCount >= totalCount) {
    advanceToVoting(code, session.id, round.id, session.settings_snapshot, io);
  }

  res.json({ ok: true, answeredCount, totalCount });
});

// GET /api/game/rooms/:code/answers — respuestas para votar (fase voting)
router.get('/rooms/:code/answers', (req, res) => {
  const code = req.params.code.toUpperCase();
  const session = db.prepare(
    "SELECT * FROM game_sessions WHERE room_id = ? AND status = 'playing' ORDER BY id DESC LIMIT 1"
  ).get(code);
  if (!session) return res.status(404).json({ error: 'No hay partida activa' });

  const round = db.prepare(
    "SELECT * FROM game_rounds WHERE game_session_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1"
  ).get(session.id);
  if (!round) return res.status(404).json({ error: 'No hay ronda activa' });
  if (round.phase !== 'voting')
    return res.status(400).json({ error: 'No estás en fase de votación' });

  const answers = db.prepare(`
    SELECT pa.id, pa.answer_text, pa.player_id, rp.alias
    FROM player_answers pa
    JOIN room_players rp ON rp.room_id = pa.room_id AND rp.user_id = pa.player_id
    WHERE pa.round_id = ?
    ORDER BY RANDOM()
  `).all(round.id);

  const myVote = db.prepare(
    'SELECT target_answer_id FROM votes WHERE round_id = ? AND voter_player_id = ?'
  ).get(round.id, req.user.id);

  res.json({
    answers: answers.map(a => ({
      id: a.id,
      answer_text: a.answer_text,
      alias: a.alias,
      is_mine: a.player_id === req.user.id,
    })),
    has_voted: !!myVote,
    voted_answer_id: myVote?.target_answer_id ?? null,
  });
});

// POST /api/game/rooms/:code/votes — enviar voto
router.post('/rooms/:code/votes', (req, res) => {
  const code = req.params.code.toUpperCase();
  const { answer_id } = req.body;
  if (!answer_id) return res.status(400).json({ error: 'Debes seleccionar una respuesta' });

  const session = db.prepare(
    "SELECT * FROM game_sessions WHERE room_id = ? AND status = 'playing' ORDER BY id DESC LIMIT 1"
  ).get(code);
  if (!session) return res.status(404).json({ error: 'No hay partida activa' });

  const round = db.prepare(
    "SELECT * FROM game_rounds WHERE game_session_id = ? AND phase = 'voting' AND status = 'active'"
  ).get(session.id);
  if (!round) return res.status(400).json({ error: 'No estás en fase de votación' });

  const player = db.prepare('SELECT * FROM room_players WHERE room_id = ? AND user_id = ?').get(code, req.user.id);
  if (!player) return res.status(403).json({ error: 'No estás en esta sala' });

  const answer = db.prepare('SELECT * FROM player_answers WHERE id = ? AND round_id = ?').get(answer_id, round.id);
  if (!answer) return res.status(404).json({ error: 'Respuesta no encontrada' });
  if (answer.player_id === req.user.id)
    return res.status(400).json({ error: 'No puedes votar por tu propia respuesta' });

  try {
    db.prepare(
      'INSERT INTO votes (game_session_id, round_id, voter_player_id, target_answer_id) VALUES (?, ?, ?, ?)'
    ).run(session.id, round.id, req.user.id, answer_id);
  } catch (e) {
    if (String(e).includes('UNIQUE')) return res.status(400).json({ error: 'Ya votaste en esta ronda' });
    throw e;
  }

  const votedCount = db.prepare('SELECT COUNT(*) as n FROM votes WHERE round_id = ?').get(round.id).n;
  const totalCount = db.prepare('SELECT COUNT(*) as n FROM room_players WHERE room_id = ?').get(code).n;

  const io = req.app.get('io');
  if (io) io.to(code).emit('game:vote_submitted', {
    roomCode: code, roundId: round.id, votedCount, totalCount, playerAlias: player.alias,
  });

  if (votedCount >= totalCount) {
    advanceToResults(code, session.id, round.id, session.settings_snapshot, io);
  }

  res.json({ ok: true, votedCount, totalCount });
});

// POST /api/game/rooms/:code/ai — añadir jugador IA (solo anfitrión)
router.post('/rooms/:code/ai', (req, res) => {
  const code = req.params.code.toUpperCase();
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(code);
  if (!room) return res.status(404).json({ error: 'Sala no encontrada' });
  if (room.status !== 'waiting') return res.status(400).json({ error: 'La partida ya comenzó' });
  if (room.host_id !== req.user.id) return res.status(403).json({ error: 'Solo el anfitrión puede añadir IA' });

  const existingAI = db.prepare('SELECT id FROM room_players WHERE room_id = ? AND is_ai = 1').get(code);
  if (existingAI) return res.status(400).json({ error: 'Ya hay una IA en esta sala' });

  const settings = parseSettings(room.settings);
  const count = db.prepare('SELECT COUNT(*) as n FROM room_players WHERE room_id = ?').get(code).n;
  if (count >= settings.max_players) return res.status(400).json({ error: 'La sala está llena' });

  const aiSuffix = Math.random().toString(36).substring(2, 6).toUpperCase();
  const aiUsername = `__ai_${aiSuffix}__`;
  const aiResult = db.prepare(
    "INSERT INTO users (username, email, password_hash, is_anonymous, display_name) VALUES (?, ?, '', 1, 'IA Jugadora')"
  ).run(aiUsername, `${aiUsername}@turing.local`);
  const aiUserId = aiResult.lastInsertRowid;

  const usedAliases = db.prepare('SELECT alias FROM room_players WHERE room_id = ?').all(code).map(r => r.alias);
  const alias = randomAlias(usedAliases);
  db.prepare("INSERT INTO room_players (room_id, user_id, alias, is_ai, role) VALUES (?, ?, ?, 1, 'player')")
    .run(code, aiUserId, alias);

  const io = req.app.get('io');
  if (io) io.to(code).emit('room:player_joined', { roomCode: code, username: 'IA Jugadora' });

  const roomWithPlayers = getRoomWithPlayers(code);
  res.json({ room: roomWithPlayers, alias });
});

// DELETE /api/game/rooms/:code/ai — quitar jugador IA (solo anfitrión)
router.delete('/rooms/:code/ai', (req, res) => {
  const code = req.params.code.toUpperCase();
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(code);
  if (!room) return res.status(404).json({ error: 'Sala no encontrada' });
  if (room.status !== 'waiting') return res.status(400).json({ error: 'No se puede durante la partida' });
  if (room.host_id !== req.user.id) return res.status(403).json({ error: 'Solo el anfitrión' });

  const aiPlayer = db.prepare('SELECT user_id FROM room_players WHERE room_id = ? AND is_ai = 1').get(code);
  if (!aiPlayer) return res.status(404).json({ error: 'No hay IA en esta sala' });

  db.prepare('DELETE FROM room_players WHERE room_id = ? AND is_ai = 1').run(code);
  db.prepare("DELETE FROM users WHERE id = ?").run(aiPlayer.user_id);

  const io = req.app.get('io');
  if (io) io.to(code).emit('room:player_left', { roomCode: code, username: 'IA Jugadora' });

  res.json({ ok: true });
});

// PUT /api/game/rooms/:code/mode — cambiar modo (solo anfitrión)
router.put('/rooms/:code/mode', (req, res) => {
  const code = req.params.code.toUpperCase();
  const { mode } = req.body;

  if (!['libre', 'interrogatorio'].includes(mode))
    return res.status(400).json({ error: 'Modo inválido' });

  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(code);
  if (!room) return res.status(404).json({ error: 'Sala no encontrada' });
  if (room.status !== 'waiting') return res.status(400).json({ error: 'No se puede cambiar el modo durante la partida' });
  if (room.host_id !== req.user.id) return res.status(403).json({ error: 'Solo el anfitrión puede cambiar el modo' });

  db.prepare('UPDATE rooms SET mode = ? WHERE id = ?').run(mode, code);
  emitRoomUpdate(req, code);

  res.json({ ok: true });
});

// PUT /api/game/rooms/:code/settings — cambiar configuración (solo anfitrión)
router.put('/rooms/:code/settings', (req, res) => {
  const code = req.params.code.toUpperCase();
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(code);

  if (!room) return res.status(404).json({ error: 'Sala no encontrada' });
  if (room.status !== 'waiting') return res.status(400).json({ error: 'No se puede cambiar la configuración durante la partida' });
  if (room.host_id !== req.user.id) return res.status(403).json({ error: 'Solo el anfitrión puede cambiar la configuración' });

  const current = parseSettings(room.settings);
  const { rounds, answer_duration, voting_duration, max_players } = req.body;

  const VALID_ANSWER = [30, 45, 60, 90, 120];
  const VALID_VOTING = [15, 30, 45, 60];

  const newSettings = {
    rounds: Math.min(10, Math.max(1, parseInt(rounds ?? current.rounds, 10) || current.rounds)),
    answer_duration: VALID_ANSWER.includes(parseInt(answer_duration, 10))
      ? parseInt(answer_duration, 10) : current.answer_duration,
    voting_duration: VALID_VOTING.includes(parseInt(voting_duration, 10))
      ? parseInt(voting_duration, 10) : current.voting_duration,
    min_players: 2,
    max_players: Math.min(8, Math.max(2, parseInt(max_players ?? current.max_players, 10) || current.max_players)),
  };

  db.prepare('UPDATE rooms SET settings = ? WHERE id = ?').run(JSON.stringify(newSettings), code);

  const io = req.app.get('io');
  if (io) io.to(code).emit('room:settings_updated', { roomCode: code });

  res.json({ ok: true, settings: newSettings });
});

// DELETE /api/game/rooms/:code/leave - salir de sala
router.delete('/rooms/:code/leave', (req, res) => {
  const code = req.params.code.toUpperCase();
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(code);
  const io = req.app.get('io');

  if (room?.host_id === req.user.id) {
    db.prepare('DELETE FROM room_players WHERE room_id = ? AND user_id = ?').run(code, req.user.id);

    const nextHost = db.prepare(`
      SELECT user_id
      FROM room_players
      WHERE room_id = ? AND is_ai = 0
      ORDER BY joined_at ASC
      LIMIT 1
    `).get(code);

    if (!nextHost) {
      db.prepare('DELETE FROM room_players WHERE room_id = ?').run(code);
      db.prepare("UPDATE rooms SET status = 'finished' WHERE id = ?").run(code);
      if (io) io.to(code).emit('room:dissolved', { roomCode: code });
      return res.json({ ok: true, closed: true });
    }

    db.prepare("UPDATE rooms SET host_id = ? WHERE id = ?").run(nextHost.user_id, code);
    db.prepare("UPDATE room_players SET role = 'player' WHERE room_id = ?").run(code);
    db.prepare("UPDATE room_players SET role = 'host' WHERE room_id = ? AND user_id = ?").run(code, nextHost.user_id);

    if (io) {
      io.to(code).emit('room:player_left', { roomCode: code, userId: req.user.id, username: req.user.username });
      io.to(code).emit('room:host_changed', { roomCode: code, hostId: nextHost.user_id });
      io.to(code).emit('room:updated', { roomCode: code });
    }
    return res.json({ ok: true });
  }

  db.prepare('DELETE FROM room_players WHERE room_id = ? AND user_id = ?').run(code, req.user.id);
  if (io) io.to(code).emit('room:player_left', { roomCode: code, userId: req.user.id, username: req.user.username });
  res.json({ ok: true });
});

// DELETE /api/game/rooms/:code/players/:userId — expulsar jugador (solo anfitrión)
router.delete('/rooms/:code/players/:userId', (req, res) => {
  const code = req.params.code.toUpperCase();
  const targetId = parseInt(req.params.userId, 10);

  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(code);
  if (!room) return res.status(404).json({ error: 'Sala no encontrada' });
  if (room.host_id !== req.user.id) return res.status(403).json({ error: 'Solo el anfitrión puede expulsar jugadores' });
  if (targetId === req.user.id) return res.status(400).json({ error: 'No puedes expulsarte a ti mismo' });

  const target = db.prepare('SELECT * FROM room_players WHERE room_id = ? AND user_id = ?').get(code, targetId);
  if (!target) return res.status(404).json({ error: 'Jugador no encontrado en esta sala' });
  if (target.is_ai) return res.status(400).json({ error: 'No puedes expulsar a la IA' });

  db.prepare('DELETE FROM room_players WHERE room_id = ? AND user_id = ?').run(code, targetId);

  const io = req.app.get('io');
  if (io) io.to(code).emit('room:player_kicked', { roomCode: code, userId: targetId });

  res.json({ ok: true });
});

// GET /api/game/my-rooms — salas activas del usuario
router.get('/my-rooms', (req, res) => {
  const rooms = db.prepare(`
    SELECT r.*, rp.alias,
      (SELECT COUNT(*) FROM room_players WHERE room_id = r.id) as player_count
    FROM rooms r
    JOIN room_players rp ON rp.room_id = r.id AND rp.user_id = ?
    WHERE r.status != 'finished'
    ORDER BY r.created_at DESC LIMIT 5
  `).all(req.user.id);
  res.json({ rooms });
});

export default router;
