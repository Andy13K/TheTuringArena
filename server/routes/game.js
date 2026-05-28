// server/routes/game.js
import { Router } from 'express';
import db from '../db.js';
import { authMiddleware } from '../middleware/auth.js';
import { generatePlayerAnswer, randomFallback, generateAIVoteChoice, generateInterrogatorioPrompt, generateLibrePrompt, generateLibreCentralTopic, generatePulsoHumanoPrompt, learnFromGame, learnFromRound, generateAIProfile, generateLibreAIProfile, generateMasterVerdict } from '../services/aiService.js';

const router = Router();
router.use(authMiddleware);

const DEFAULT_SETTINGS = {
  rounds: 3,
  answer_duration: 60,
  voting_duration: 30,
  min_players: 2,
  max_players: 8,
};

function settingsForMode(mode, base = DEFAULT_SETTINGS) {
  const settings = { ...DEFAULT_SETTINGS, ...base };
  if (mode === 'libre') {
    return { ...settings, rounds: 1, answer_duration: Math.max(120, Math.min(300, settings.answer_duration || 180)) };
  }
  return settings;
}

const VALID_MODES = ['libre', 'interrogatorio', 'pulso_humano'];
const PULSO_ROUND_TYPES = ['quick_decision', 'complete_phrase', 'story_completion'];
const RESULT_TRANSITION_SECONDS = 8;
const PRE_ROUND_GUIDE_SECONDS = 5;
const ROUND_GUIDE_PROBABILITY = 1 / 3;
const FINAL_RETURN_TO_LOBBY_SECONDS = 26;
const pendingLibreAIReplies = new Set();
const resultLocks = new Set();

function genCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

const ALIAS_PREFIXES = [
  'Astra', 'Byte', 'Cromo', 'Delta', 'Eco', 'Fenix', 'Gamma', 'Humo', 'Ion', 'Jade',
  'Karma', 'Lumen', 'Marea', 'Nimbo', 'Orion', 'Pixel', 'Quasar', 'Rayo', 'Sombra', 'Tinta',
  'Umbral', 'Vega', 'Watt', 'Xenon', 'Yunque', 'Zafiro', 'Cabal', 'Chispa', 'Nube', 'Runa',
  'Volta', 'Nexo', 'Bruma', 'Kilo', 'Lince', 'Mango', 'Puma', 'Ceiba', 'Tecun', 'Atitlan',
  'Jaguar', 'Quetzal', 'Volcan', 'Pacaya', 'Motagua', 'Xela', 'Izabal', 'Petate', 'Barrilete', 'Canche',
  'Chapin', 'Michi', 'TukTuk', 'Shuco', 'Torito', 'Morral', 'Nance', 'Copal', 'Milpa', 'Cumbre',
];
const ALIAS_SUFFIXES = [
  '01', '07', '13', '21', '33', '42', '57', '64', '72', '88',
  'Azul', 'Rojo', 'Verde', 'Norte', 'Sur', 'Cero', 'Dos', 'GT', 'X', 'Lab',
  'Ninja', 'Turbo', 'Flash', 'Ghost', 'Beta', 'Prime', 'Corto', 'Loco', 'Real', 'Modo',
];

function randomAlias(usedAliases = []) {
  let recentAliases = [];
  try {
    recentAliases = db.prepare('SELECT alias FROM room_players ORDER BY joined_at DESC LIMIT 200').all().map(r => r.alias);
  } catch (_) {}
  const used = new Set([...usedAliases, ...recentAliases]);
  for (let i = 0; i < 80; i++) {
    const base = ALIAS_PREFIXES[Math.floor(Math.random() * ALIAS_PREFIXES.length)];
    const withSuffix = Math.random() < 0.65;
    const alias = withSuffix
      ? `${base}${ALIAS_SUFFIXES[Math.floor(Math.random() * ALIAS_SUFFIXES.length)]}`
      : base;
    if (!used.has(alias)) return alias;
  }
  let alias;
  do {
    alias = `Jugador${Math.floor(1000 + Math.random() * 9000)}`;
  } while (used.has(alias));
  return alias;
}

function uniqueAliasForRoom(code, extraUsed = []) {
  const usedAliases = db.prepare('SELECT alias FROM room_players WHERE room_id = ?').all(code).map(r => r.alias);
  return randomAlias([...usedAliases, ...extraUsed]);
}

function ensureUniqueRoomAliases(code) {
  const players = db.prepare(`
    SELECT rowid, user_id, alias
    FROM room_players
    WHERE room_id = ?
    ORDER BY joined_at ASC, user_id ASC
  `).all(code);
  const seen = new Set();
  const update = db.prepare('UPDATE room_players SET alias = ? WHERE room_id = ? AND user_id = ?');
  for (const player of players) {
    if (player.alias && !seen.has(player.alias)) {
      seen.add(player.alias);
      continue;
    }
    const alias = randomAlias([...seen]);
    update.run(alias, code, player.user_id);
    seen.add(alias);
  }
}

function reshuffleRoomAliasesForGame(code) {
  const players = db.prepare(`
    SELECT user_id, alias
    FROM room_players
    WHERE room_id = ?
    ORDER BY joined_at ASC, user_id ASC
  `).all(code);
  if (!players.length) return;

  const tempUpdate = db.prepare('UPDATE room_players SET alias = ? WHERE room_id = ? AND user_id = ?');
  const finalUpdate = db.prepare('UPDATE room_players SET alias = ? WHERE room_id = ? AND user_id = ?');
  const previousAliases = players.map(p => p.alias).filter(Boolean);
  const used = [...previousAliases];

  const tx = db.transaction(() => {
    for (const player of players) {
      tempUpdate.run(`__tmp_${code}_${player.user_id}_${Date.now()}__`, code, player.user_id);
    }
    for (const player of players) {
      const alias = randomAlias(used);
      used.push(alias);
      finalUpdate.run(alias, code, player.user_id);
    }
  });

  tx();
}

function reshuffleRoomAliasesForNextRound(code) {
  reshuffleRoomAliasesForGame(code);
}

function canonicalAnswerId(roundId, playerId) {
  return db.prepare(`
    SELECT id
    FROM player_answers
    WHERE round_id = ? AND player_id = ?
    ORDER BY submitted_at DESC, id DESC
    LIMIT 1
  `).get(roundId, playerId)?.id ?? null;
}

function parseSettings(raw) {
  try {
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch (_) {}
  return { ...DEFAULT_SETTINGS };
}

function sessionSettings(session, raw = null) {
  return settingsForMode(session?.mode, parseSettings(raw ?? session?.settings_snapshot));
}

function getRoomWithPlayers(code) {
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(code);
  if (!room) return null;
  ensureUniqueRoomAliases(code);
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
  const settings = settingsForMode(room.mode, parseSettings(room.settings));
  return { ...room, players, host_username: hostRow?.username, settings };
}

function emitRoomUpdate(req, code) {
  const io = req.app.get('io');
  if (io) io.to(code).emit('room:updated', { roomCode: code });
}

function closeRoom(code, io, reason = 'closed') {
  db.prepare("UPDATE game_sessions SET status = 'finished', current_phase = 'finished', ended_at = CURRENT_TIMESTAMP WHERE room_id = ? AND status = 'playing'")
    .run(code);
  db.prepare("UPDATE rooms SET status = 'closed' WHERE id = ?").run(code);
  db.prepare('DELETE FROM room_players WHERE room_id = ?').run(code);
  if (io) io.to(code).emit('room:dissolved', { roomCode: code, reason });
}

function closeRoomIfNoHumans(code, io, reason = 'empty') {
  const room = db.prepare('SELECT id, status FROM rooms WHERE id = ?').get(code);
  if (!room || room.status === 'closed' || room.status === 'finished') return false;
  const humanCount = db.prepare('SELECT COUNT(*) as n FROM room_players WHERE room_id = ? AND is_ai = 0').get(code).n;
  if (humanCount > 0) return false;
  closeRoom(code, io, reason);
  return true;
}

function snapshotSessionPlayers(code, gameSessionId) {
  const players = db.prepare(`
    SELECT rp.user_id, rp.alias, rp.role, rp.is_ai, rp.joined_at,
           COALESCE(u.display_name, u.username) as username
    FROM room_players rp
    JOIN users u ON u.id = rp.user_id
    WHERE rp.room_id = ?
  `).all(code);
  const insert = db.prepare(`
    INSERT OR IGNORE INTO game_session_players
      (game_session_id, room_id, player_id, alias, username, role, is_ai, joined_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const p of players) {
    insert.run(gameSessionId, code, p.user_id, p.alias, p.username, p.role, p.is_ai, p.joined_at);
  }
}

function getDetectionSummary(sessionId) {
  const row = db.prepare(`
    SELECT
      COUNT(*) as totalRounds,
      SUM(CASE WHEN ai_detected = 1 THEN 1 ELSE 0 END) as humanRounds,
      SUM(CASE WHEN ai_detected = 0 THEN 1 ELSE 0 END) as aiRounds
    FROM game_rounds
    WHERE game_session_id = ? AND status = 'completed'
  `).get(sessionId);

  const humanRounds = row?.humanRounds || 0;
  const aiRounds = row?.aiRounds || 0;
  return {
    totalRounds: row?.totalRounds || 0,
    humanRounds,
    aiRounds,
    winner: humanRounds > aiRounds ? 'humans' : 'ai',
  };
}

function aiResultIdForRoom(code) {
  return db.prepare("SELECT user_id FROM room_players WHERE room_id = ? AND is_ai = 1 LIMIT 1")
    .get(code)?.user_id ?? null;
}

function cumulativeVoteTotals(sessionId) {
  return db.prepare(`
    SELECT gsp.player_id, COALESCE(rp.alias, gsp.alias) as alias, COALESCE(gsp.username, u.display_name, u.username) as username,
           COALESCE(vt.vote_count, 0) as vote_count
    FROM game_session_players gsp
    JOIN users u ON u.id = gsp.player_id
    LEFT JOIN room_players rp ON rp.room_id = gsp.room_id AND rp.user_id = gsp.player_id
    LEFT JOIN (
      SELECT pa.player_id, COUNT(v.id) as vote_count
      FROM votes v
      JOIN player_answers pa ON pa.id = v.target_answer_id
      WHERE v.game_session_id = ?
      GROUP BY pa.player_id
    ) vt ON vt.player_id = gsp.player_id
    WHERE gsp.game_session_id = ?
    ORDER BY vote_count DESC, gsp.alias ASC
  `).all(sessionId, sessionId);
}

function finalVoteTotals(sessionId) {
  return db.prepare(`
    SELECT gsp.player_id,
           CASE WHEN COALESCE(gsp.is_ai, 0) = 1 THEN 'IA Jugadora'
                ELSE COALESCE(gsp.username, u.display_name, u.username)
           END as alias,
           CASE WHEN COALESCE(gsp.is_ai, 0) = 1 THEN 'IA Jugadora'
                ELSE COALESCE(gsp.username, u.display_name, u.username)
           END as username,
           COALESCE(vt.vote_count, 0) as vote_count
    FROM game_session_players gsp
    JOIN users u ON u.id = gsp.player_id
    LEFT JOIN (
      SELECT pa.player_id, COUNT(v.id) as vote_count
      FROM votes v
      JOIN player_answers pa ON pa.id = v.target_answer_id
      WHERE v.game_session_id = ?
      GROUP BY pa.player_id
    ) vt ON vt.player_id = gsp.player_id
    WHERE gsp.game_session_id = ?
    ORDER BY vote_count DESC, alias ASC
  `).all(sessionId, sessionId);
}

function roundVotesReceived(roundId) {
  return db.prepare(`
    SELECT rp.user_id as player_id, COALESCE(vt.vote_count, 0) as vote_count
    FROM room_players rp
    LEFT JOIN (
      SELECT pa.player_id, COUNT(v.id) as vote_count
      FROM votes v
      JOIN player_answers pa ON pa.id = v.target_answer_id
      WHERE v.round_id = ?
      GROUP BY pa.player_id
    ) vt ON vt.player_id = rp.user_id
    WHERE rp.room_id = (SELECT room_id FROM game_rounds WHERE id = ?)
  `).all(roundId, roundId);
}

function aiVotePressure(sessionId, playerId) {
  const total = db.prepare(`
    SELECT COUNT(v.id) as n
    FROM votes v
    JOIN player_answers pa ON pa.id = v.target_answer_id
    WHERE v.game_session_id = ? AND pa.player_id = ?
  `).get(sessionId, playerId)?.n || 0;
  const last = db.prepare(`
    SELECT COUNT(v.id) as n
    FROM votes v
    JOIN player_answers pa ON pa.id = v.target_answer_id
    WHERE v.game_session_id = ? AND pa.player_id = ? AND v.round_id = (
      SELECT id FROM game_rounds
      WHERE game_session_id = ? AND status = 'completed'
      ORDER BY round_number DESC
      LIMIT 1
    )
  `).get(sessionId, playerId, sessionId)?.n || 0;
  return { total, last };
}

function sanitizeText(text, max = 500) {
  return String(text || '').trim().replace(/[<>&"']/g, c =>
    ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c] ?? c)
  ).substring(0, max);
}

function normalizedWords(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .split(/\s+/)
    .filter(word => word.length > 2 && !['que', 'con', 'pero', 'para', 'una', 'uno', 'los', 'las', 'del', 'como'].includes(word));
}

function isTooSimilar(text, previous = []) {
  const current = new Set(normalizedWords(text));
  if (current.size < 3) return false;
  for (const prev of previous) {
    const prior = new Set(normalizedWords(prev));
    if (!prior.size) continue;
    const overlap = [...current].filter(word => prior.has(word)).length;
    const score = overlap / Math.min(current.size, prior.size);
    if (score >= 0.62) return true;
  }
  return false;
}

function contextualLibreFallback(lastHumanMessage = '') {
  const msg = String(lastHumanMessage || '').toLowerCase();
  if (/\ba quien\b|\ba quién\b/.test(msg)) return 'a mi prima talvez, hace ratos no hablamos bien';
  if (/algo como que|como que|que \?/.test(msg)) return 'tipo tareas, videos, juegos... uno se distrae bien rapido';
  if (/querias decir|te refieres/.test(msg)) return 'si, mas o menos eso queria decir jaja';
  if (/sospechoso|ia|robot/.test(msg)) return 'jaja va pues, solo me explique todo raro';
  if (/por que|por qué/.test(msg)) return 'porque siento q ahora todo va demasiado rapido';
  if (/me estas hablando|me hablas|respondeme|no me respondes/.test(msg)) return 'si te estoy leyendo jaja, solo estaba pensando que decir';
  if (/que opinas|qué opinas|qu[eé] piensas|vos que/.test(msg)) return 'yo digo q depende, pero si me ha pasado algo parecido';
  if (/hola|al[oó]|hey|buenas/.test(msg)) return 'holaa, ya vine jaja de que estaban hablando?';
  return 'si cabal, eso mismo estaba pensando';
}

function choosePulsoRoundType(sessionId) {
  const counts = new Map(PULSO_ROUND_TYPES.map(type => [type, 0]));
  const used = db.prepare(`
    SELECT round_type, COUNT(*) as n
    FROM game_rounds
    WHERE game_session_id = ? AND round_type IS NOT NULL
    GROUP BY round_type
  `).all(sessionId);
  for (const row of used) {
    if (counts.has(row.round_type)) counts.set(row.round_type, row.n);
  }
  const min = Math.min(...counts.values());
  const candidates = PULSO_ROUND_TYPES.filter(type => counts.get(type) === min);
  return candidates[Math.floor(Math.random() * candidates.length)];
}

async function maybeReplyLibreAI(code, sessionId, roundId, prompt, io, triggerMessageId = null) {
  const key = `${sessionId}:${roundId}`;
  if (pendingLibreAIReplies.has(key)) return;
  pendingLibreAIReplies.add(key);

  const delay = 2200 + Math.floor(Math.random() * 4500);
  setTimeout(async () => {
    try {
      const round = db.prepare(
        "SELECT id FROM game_rounds WHERE id = ? AND phase = 'answering' AND status = 'active'"
      ).get(roundId);
      if (!round) return;

      const ai = db.prepare(
        'SELECT rp.user_id, rp.alias FROM room_players rp WHERE rp.room_id = ? AND rp.is_ai = 1 LIMIT 1'
      ).get(code);
      if (!ai) return;

      const lastMessage = db.prepare(`
        SELECT gm.id, gm.player_id, gm.message, rp.alias, rp.is_ai
        FROM game_messages gm
        JOIN room_players rp ON rp.room_id = gm.room_id AND rp.user_id = gm.player_id
        WHERE gm.game_session_id = ? AND gm.round_id = ?
        ORDER BY gm.id DESC LIMIT 1
      `).get(sessionId, roundId);
      if (!lastMessage || lastMessage.is_ai) return;

      const messagesSinceAI = db.prepare(`
        SELECT gm.id, gm.player_id, gm.message, rp.is_ai
        FROM game_messages gm
        JOIN room_players rp ON rp.room_id = gm.room_id AND rp.user_id = gm.player_id
        WHERE gm.game_session_id = ? AND gm.round_id = ?
          AND gm.id > COALESCE((
            SELECT MAX(gm2.id)
            FROM game_messages gm2
            JOIN room_players rp2 ON rp2.room_id = gm2.room_id AND rp2.user_id = gm2.player_id
            WHERE gm2.game_session_id = ? AND gm2.round_id = ? AND rp2.is_ai = 1
          ), 0)
        ORDER BY gm.id ASC
      `).all(sessionId, roundId, sessionId, roundId);

      const humanSinceAI = messagesSinceAI.filter(m => !m.is_ai);
      if (!humanSinceAI.length) return;
      if (triggerMessageId && !humanSinceAI.some(m => m.id === triggerMessageId)) return;

      const lastMessageSearch = String(lastMessage.message || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const isDirectQuestion = /[?¿]|\b(a quien|como que|que |por que|cual|donde|querias decir|te refieres|sospechoso|me estas hablando|me hablas|respondeme|no me respondes|que opinas|que piensas|vos que|hola|hey|buenas)\b/i.test(lastMessageSearch);

      const humanPlayers = db.prepare(
        'SELECT COUNT(*) as n FROM room_players WHERE room_id = ? AND is_ai = 0'
      ).get(code).n;
      if (humanPlayers === 2) {
        const lastAiMessage = db.prepare(`
          SELECT gm.id
          FROM game_messages gm
          JOIN room_players rp ON rp.room_id = gm.room_id AND rp.user_id = gm.player_id
          WHERE gm.game_session_id = ? AND gm.round_id = ? AND rp.is_ai = 1
          ORDER BY gm.id DESC LIMIT 1
        `).get(sessionId, roundId);
        if (lastAiMessage) {
          const humanBeforeLastAI = db.prepare(`
            SELECT gm.player_id
            FROM game_messages gm
            JOIN room_players rp ON rp.room_id = gm.room_id AND rp.user_id = gm.player_id
            WHERE gm.game_session_id = ? AND gm.round_id = ? AND rp.is_ai = 0 AND gm.id < ?
            ORDER BY gm.id DESC LIMIT 1
          `).get(sessionId, roundId, lastAiMessage.id);
          const currentHuman = humanSinceAI[humanSinceAI.length - 1];
          if (!isDirectQuestion && humanBeforeLastAI?.player_id === currentHuman?.player_id) return;
        }
      }
      if (humanPlayers >= 3 && humanSinceAI.length < 2 && !isDirectQuestion && Math.random() < 0.55) return;

      const transcript = db.prepare(`
        SELECT gm.message, rp.alias, rp.is_ai
        FROM game_messages gm
        JOIN room_players rp ON rp.room_id = gm.room_id AND rp.user_id = gm.player_id
        WHERE gm.game_session_id = ? AND gm.round_id = ?
        ORDER BY gm.created_at DESC LIMIT 60
      `).all(sessionId, roundId).reverse();
      const conversationTranscript = transcript.map(r => `${r.alias}${r.is_ai ? ' (tu)' : ''}: ${r.message}`);
      const recentHumanAnswers = transcript.filter(r => !r.is_ai).map(r => `${r.alias}: ${r.message}`);
      const recentAIMessages = transcript.filter(r => r.is_ai).slice(-5).map(r => r.message);
      const latestHumanMessage = `${lastMessage.alias}: ${lastMessage.message}`;
      const sessionData = db.prepare('SELECT settings_snapshot FROM game_sessions WHERE id = ?').get(sessionId);
      const sessionSettings = (() => { try { return JSON.parse(sessionData?.settings_snapshot || '{}'); } catch { return {}; } })();
      const aiProfile = sessionSettings.ai_profile || null;
      const pressure = aiVotePressure(sessionId, ai.user_id);
      let raw = prompt
        ? await generatePlayerAnswer(prompt.title, prompt.content, aiProfile, recentHumanAnswers, {
            mode: 'libre',
            roundType: prompt.round_type || prompt.type,
            latestHumanMessage,
            isDirectQuestion,
            recentAIMessages,
            conversationTranscript,
            votesReceived: pressure.total,
            lastRoundVotesReceived: pressure.last,
          })
        : null;
      let text = sanitizeText(raw || (isDirectQuestion ? contextualLibreFallback(lastMessage.message) : randomFallback(recentHumanAnswers)), 180);
      if (isTooSimilar(text, recentAIMessages)) {
        raw = prompt
          ? await generatePlayerAnswer(prompt.title, prompt.content, aiProfile, recentHumanAnswers, {
              mode: 'libre',
              roundType: prompt.round_type || prompt.type,
              latestHumanMessage,
              isDirectQuestion,
              recentAIMessages: [...recentAIMessages, text],
              conversationTranscript,
              rewriteBecause: 'La respuesta anterior repetia ideas o palabras de tus mensajes previos. Contesta distinto y directo.',
              votesReceived: pressure.total,
              lastRoundVotesReceived: pressure.last,
            })
          : null;
        text = sanitizeText(raw || contextualLibreFallback(lastMessage.message), 180);
      }
      if (isTooSimilar(text, recentAIMessages)) {
        text = sanitizeText(contextualLibreFallback(lastMessage.message), 180);
      }
      if (!text) return;

      db.prepare(
        "INSERT INTO game_messages (game_session_id, room_id, round_id, player_id, message, message_type) VALUES (?, ?, ?, ?, ?, 'ai')"
      ).run(sessionId, code, roundId, ai.user_id, text);

      if (io) {
        io.to(code).emit('game:chat_message', {
          roomCode: code,
          roundId,
          message: { player_id: ai.user_id, alias: ai.alias, message: text, message_type: 'ai', created_at: new Date().toISOString() },
        });
      }
    } catch (e) {
      console.error('[game] maybeReplyLibreAI error:', e.message);
    } finally {
      pendingLibreAIReplies.delete(key);
    }
  }, delay);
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
    const generated = await generateLibreCentralTopic(usedTitles) ?? await generateLibrePrompt(usedTitles);
    if (generated) {
      const ins = db.prepare(
        "INSERT INTO game_prompts (mode, title, content, type, duration_seconds, is_active, order_index) VALUES ('libre', ?, ?, 'ia_generado', 60, 1, 999)"
      ).run(generated.title, generated.content);
      return { id: ins.lastInsertRowid, title: generated.title, content: generated.content, mode: 'libre', type: generated.type || 'chat_topic', duration_seconds: 180, round_type: generated.round_type || generated.type || 'chat_topic', source: generated.source || 'groq' };
    }
  }

  if (mode === 'interrogatorio') {
    const usedPrompts = usedIds.length
      ? db.prepare(`SELECT title, content FROM game_prompts WHERE id IN (${usedIds.map(() => '?').join(',')})`).all(...usedIds)
      : [];
    const usedTexts = usedPrompts.flatMap(r => [r.title, r.content]).filter(Boolean);
    const generated = await generateInterrogatorioPrompt(usedTexts);
    if (generated) {
      const ins = db.prepare(
        "INSERT INTO game_prompts (mode, title, content, type, duration_seconds, is_active, order_index) VALUES ('interrogatorio', ?, ?, 'ia_generado', 60, 1, 999)"
      ).run(generated.title, generated.content);
      return { id: ins.lastInsertRowid, title: generated.title, content: generated.content, mode: 'interrogatorio', type: 'ia_generado', duration_seconds: 60, round_type: 'ia_generado', source: generated.source || 'groq' };
    }
  }

  if (mode === 'pulso_humano') {
    const roundType = choosePulsoRoundType(sessionId);
    const usedTypeRows = db.prepare(`
      SELECT prompt_id FROM game_rounds
      WHERE game_session_id = ? AND prompt_id IS NOT NULL AND round_type = ?
    `).all(sessionId, roundType);
    const usedTypeIds = usedTypeRows.map(r => r.prompt_id);
    const usedTitles = usedTypeIds.length
      ? db.prepare(`SELECT title, content FROM game_prompts WHERE id IN (${usedTypeIds.map(() => '?').join(',')})`).all(...usedTypeIds).flatMap(r => [r.title, r.content].filter(Boolean))
      : [];

    const generated = await generatePulsoHumanoPrompt(roundType, usedTitles);
    if (generated) {
      const ins = db.prepare(
        "INSERT INTO game_prompts (mode, title, content, type, duration_seconds, is_active, order_index) VALUES ('pulso_humano', ?, ?, ?, 45, 1, 999)"
      ).run(generated.title, generated.content, roundType);
      return { id: ins.lastInsertRowid, title: generated.title, content: generated.content, mode: 'pulso_humano', type: roundType, duration_seconds: 45, round_type: roundType };
    }

    const exclType = usedTypeIds.length ? `AND id NOT IN (${usedTypeIds.map(() => '?').join(',')})` : '';
    const paramsType = [roundType, ...usedTypeIds];
    const prompt = (
      db.prepare(`SELECT * FROM game_prompts WHERE mode = 'pulso_humano' AND type = ? AND is_active = 1 ${exclType} ORDER BY RANDOM() LIMIT 1`).get(...paramsType)
      ?? db.prepare("SELECT * FROM game_prompts WHERE mode = 'pulso_humano' AND type = ? AND is_active = 1 ORDER BY RANDOM() LIMIT 1").get(roundType)
    );
    return prompt ? { ...prompt, round_type: prompt.type || roundType } : await generatePulsoHumanoPrompt(roundType, usedTitles);
  }

  // Fallback: prompt de la DB evitando los ya usados en esta sesión
  const excl = usedIds.length ? `AND id NOT IN (${usedIds.map(() => '?').join(',')})` : '';
  const params = [mode, ...usedIds];
  const prompt = (
    db.prepare(`SELECT * FROM game_prompts WHERE mode = ? AND is_active = 1 ${excl} ORDER BY RANDOM() LIMIT 1`).get(...params)
    ?? db.prepare('SELECT * FROM game_prompts WHERE mode = ? AND is_active = 1 ORDER BY RANDOM() LIMIT 1').get(mode)
  );
  return prompt ? { ...prompt, round_type: prompt.type } : null;
}

function requiredHumanContextForAI(totalPlayers, humanPlayers) {
  const desired = totalPlayers >= 4 ? 2 : 1;
  return Math.max(0, Math.min(desired, humanPlayers));
}

function currentRoundHumanAnswers(roundId) {
  return db.prepare(`
    SELECT pa.answer_text
    FROM player_answers pa
    JOIN room_players rp ON rp.room_id = pa.room_id AND rp.user_id = pa.player_id
    WHERE pa.round_id = ? AND rp.is_ai = 0
    ORDER BY pa.submitted_at ASC, pa.id ASC
  `).all(roundId).map(r => r.answer_text);
}

function sessionHumanAnswers(sessionId, currentRoundId) {
  return db.prepare(`
    SELECT pa.answer_text
    FROM player_answers pa
    JOIN room_players rp ON rp.room_id = pa.room_id AND rp.user_id = pa.player_id
    WHERE pa.game_session_id = ? AND rp.is_ai = 0
    ORDER BY CASE WHEN pa.round_id = ? THEN 0 ELSE 1 END, pa.submitted_at DESC, pa.id DESC
    LIMIT 12
  `).all(sessionId, currentRoundId).map(r => r.answer_text).reverse();
}

function scheduleAIAnswers(code, sessionId, roundId, prompt, io) {
  const aiPlayers = db.prepare(
    'SELECT rp.user_id, rp.alias FROM room_players rp WHERE rp.room_id = ? AND rp.is_ai = 1'
  ).all(code);
  if (!aiPlayers.length) return;

  // Delay = 45-85% del tiempo de respuesta para simular tiempo de reflexión humano
  const roundInfo = db.prepare('SELECT duration_seconds FROM game_rounds WHERE id = ?').get(roundId);
  const duration = roundInfo?.duration_seconds || 60;
  const minDelay = Math.max(4, Math.floor(duration * 0.18));
  const maxDelay = Math.max(minDelay + 2, Math.floor(duration * 0.58));
  const rangeMs = (maxDelay - minDelay) * 1000;

  // Obtener perfil de la sesión (generado al iniciar partida)
  const sessionData = db.prepare('SELECT settings_snapshot FROM game_sessions WHERE id = ?').get(sessionId);
  const sessionSettings = (() => { try { return JSON.parse(sessionData?.settings_snapshot || '{}'); } catch { return {}; } })();
  const aiProfile = sessionSettings.ai_profile || null;

  for (const ai of aiPlayers) {
    if (prompt?.mode === 'libre') {
      // En Modo Libre la IA no dispara mensajes por reloj.
      // Responde desde POST /messages solo despues de participacion humana.
      continue;
    }

    const delay = Math.floor(Math.random() * rangeMs) + minDelay * 1000;
    const startedAt = Date.now();
    const latestAllowedAt = startedAt + Math.max(1000, (duration - 4) * 1000);
    const answerWhenReady = async () => {
      const round = db.prepare(
        "SELECT id FROM game_rounds WHERE id = ? AND phase = 'answering' AND status = 'active'"
      ).get(roundId);
      if (!round) return;
      const existing = db.prepare('SELECT id FROM player_answers WHERE round_id = ? AND player_id = ?').get(roundId, ai.user_id);
      if (existing) return;

      const totalPlayers = db.prepare('SELECT COUNT(*) as n FROM room_players WHERE room_id = ?').get(code).n;
      const humanPlayers = db.prepare('SELECT COUNT(*) as n FROM room_players WHERE room_id = ? AND is_ai = 0').get(code).n;
      const currentHumans = currentRoundHumanAnswers(roundId);
      const requiredHumans = requiredHumanContextForAI(totalPlayers, humanPlayers);
      if (currentHumans.length < requiredHumans && Date.now() < latestAllowedAt) {
        setTimeout(answerWhenReady, 1200);
        return;
      }

      // Obtener respuestas humanas recientes de esta sesión para contexto de estilo
      const recentHumanAnswers = db.prepare(`
        SELECT pa.answer_text FROM player_answers pa
        JOIN room_players rp ON rp.room_id = pa.room_id AND rp.user_id = pa.player_id
        WHERE pa.game_session_id = ? AND rp.is_ai = 0
        ORDER BY pa.submitted_at DESC LIMIT 12
      `).all(sessionId).map(r => r.answer_text).reverse();
      const styleHumanAnswers = sessionHumanAnswers(sessionId, roundId);

      // Genera respuesta con contexto completo; si falla usa fallback
      const pressure = aiVotePressure(sessionId, ai.user_id);
      const raw = prompt
        ? await generatePlayerAnswer(prompt.title, prompt.content, aiProfile, styleHumanAnswers, {
            mode: prompt.mode,
            roundType: prompt.round_type || prompt.type,
            currentRoundHumanAnswers: currentHumans,
            votesReceived: pressure.total,
            lastRoundVotesReceived: pressure.last,
          })
        : null;
      const text = (raw || randomFallback(currentHumans.length ? currentHumans : styleHumanAnswers)).substring(0, 260);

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
    };
    setTimeout(answerWhenReady, delay);
  }
}

// Programa voto automático para jugadores IA — analiza respuestas con Groq o vota al azar
function activateRound(code, sessionId, roundId, roundNumber, prompt, settings, io) {
  const round = db.prepare(
    "SELECT id FROM game_rounds WHERE id = ? AND phase = 'preparing' AND status = 'active'"
  ).get(roundId);
  if (!round) return;

  db.prepare(
    "UPDATE game_rounds SET phase = 'answering', duration_seconds = ?, started_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).run(settings.answer_duration, roundId);
  db.prepare(
    "UPDATE game_sessions SET current_round = ?, current_phase = 'answering', updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).run(roundNumber, sessionId);

  if (!io) return;
  io.to(code).emit('game:next_round', {
    roomCode: code,
    gameSessionId: sessionId,
    roundId,
    roundNumber,
    prompt: prompt ?? null,
    settings,
    roundType: prompt?.round_type || prompt?.type || null,
  });
  scheduleAIAnswers(code, sessionId, roundId, prompt, io);
  setTimeout(
    () => advanceToVoting(code, sessionId, roundId, JSON.stringify(settings), io),
    settings.answer_duration * 1000
  );
}

function shouldShowRoundGuide(nextRound) {
  return nextRound > 1 && Math.random() < ROUND_GUIDE_PROBABILITY;
}

function scheduleReturnToLobby(code, sessionId, io) {
  if (!io) return;
  setTimeout(() => {
    const session = db.prepare('SELECT status FROM game_sessions WHERE id = ?').get(sessionId);
    const active = db.prepare(
      "SELECT id FROM game_sessions WHERE room_id = ? AND status = 'playing' AND id != ? LIMIT 1"
    ).get(code, sessionId);
    if (session?.status === 'finished' && !active) {
      io.to(code).emit('game:return_to_lobby', { roomCode: code, gameSessionId: sessionId });
    }
  }, FINAL_RETURN_TO_LOBBY_SECONDS * 1000);
}

function scheduleAIVote(code, sessionId, roundId, io) {
  const aiPlayers = db.prepare(
    'SELECT rp.user_id, rp.alias FROM room_players rp WHERE rp.room_id = ? AND rp.is_ai = 1'
  ).all(code);
  if (!aiPlayers.length) return;

  // Delay = 35-75% del tiempo de votación
  const session = db.prepare('SELECT mode, settings_snapshot FROM game_sessions WHERE id = ?').get(sessionId);
  const settings = sessionSettings(session, session?.settings_snapshot);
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
         WHERE pa.round_id = ? AND pa.player_id != ?
           AND pa.id = (
             SELECT pa2.id
             FROM player_answers pa2
             WHERE pa2.round_id = pa.round_id AND pa2.player_id = pa.player_id
             ORDER BY pa2.submitted_at DESC, pa2.id DESC
             LIMIT 1
           )`
      ).all(roundId, ai.user_id);
      if (!answers.length) return;

      // Intenta elegir con IA; si no hay key, elige aleatoriamente
      const promptTitle = answers[0]?.prompt_title || 'Pregunta del juego';
      const chosenIdRaw = await generateAIVoteChoice(answers, promptTitle)
        ?? answers[Math.floor(Math.random() * answers.length)].id;
      const chosenAnswer = answers.find(a => a.id === chosenIdRaw) ?? answers.find(a => a.id);
      const chosenId = chosenAnswer?.id;
      if (!chosenId) return;

      try {
        db.prepare("INSERT INTO votes (game_session_id, round_id, voter_player_id, target_answer_id, vote_type) VALUES (?,?,?,?, 'suspect_ai')")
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
          advanceToResults(code, sessionId, roundId, sess?.settings_snapshot, io).catch(err => {
            console.error('[game] advanceToResults error:', err);
          });
        }
      }
    }, delay);
  }
}

// Calcula sospechas, otorga puntos por detectar a la IA y avanza la partida.
function buildLibreAnswersFromMessages(code, sessionId, roundId) {
  const session = db.prepare('SELECT mode FROM game_sessions WHERE id = ?').get(sessionId);
  if (session?.mode !== 'libre') return;

  const players = db.prepare('SELECT user_id FROM room_players WHERE room_id = ?').all(code);
  const existing = new Set(db.prepare('SELECT player_id FROM player_answers WHERE round_id = ?').all(roundId).map(r => r.player_id));
  const insert = db.prepare(
    'INSERT OR IGNORE INTO player_answers (game_session_id, round_id, room_id, player_id, answer_text) VALUES (?, ?, ?, ?, ?)'
  );

  for (const player of players) {
    if (existing.has(player.user_id)) continue;
    const messages = db.prepare(`
      SELECT message FROM game_messages
      WHERE game_session_id = ? AND round_id = ? AND player_id = ?
      ORDER BY created_at ASC
    `).all(sessionId, roundId, player.user_id).map(r => r.message);

    const compiled = messages.length
      ? messages.slice(-4).join(' / ').substring(0, 500)
      : 'No envio mensajes en esta ronda.';
    insert.run(sessionId, roundId, code, player.user_id, compiled);
  }
}

async function advanceToResults(code, sessionId, roundId, settingsRaw, io) {
  const lockKey = `${sessionId}:${roundId}`;
  if (resultLocks.has(lockKey)) return;
  resultLocks.add(lockKey);

  const claim = db.prepare(
    "UPDATE game_rounds SET phase = 'scoring', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND phase = 'voting' AND status = 'active'"
  ).run(roundId);
  if (claim.changes === 0) {
    resultLocks.delete(lockKey);
    return;
  }

  const session = db.prepare('SELECT * FROM game_sessions WHERE id = ?').get(sessionId);
  if (!session) {
    resultLocks.delete(lockKey);
    return;
  }
  const settings = sessionSettings(session, settingsRaw ?? session.settings_snapshot);

  const answers = db.prepare(`
    SELECT pa.id, pa.player_id, pa.answer_text, rp.alias,
           rp.is_ai,
           gp.content as prompt_content,
           COALESCE(u.display_name, u.username) as username,
           (
             SELECT COUNT(*)
             FROM votes v
             JOIN player_answers target_pa ON target_pa.id = v.target_answer_id
             WHERE v.round_id = ? AND target_pa.round_id = pa.round_id AND target_pa.player_id = pa.player_id
           ) as vote_count
    FROM player_answers pa
    JOIN users u ON u.id = pa.player_id
    JOIN room_players rp ON rp.room_id = pa.room_id AND rp.user_id = pa.player_id
    LEFT JOIN game_rounds gr ON gr.id = pa.round_id
    LEFT JOIN game_prompts gp ON gp.id = gr.prompt_id
    WHERE pa.round_id = ?
      AND pa.id = (
        SELECT pa2.id
        FROM player_answers pa2
        WHERE pa2.round_id = pa.round_id AND pa2.player_id = pa.player_id
        ORDER BY pa2.submitted_at DESC, pa2.id DESC
        LIMIT 1
      )
    ORDER BY vote_count DESC, pa.id ASC
  `).all(roundId, roundId);

  const aiPlayer = db.prepare(`
    SELECT rp.user_id, rp.alias, COALESCE(u.display_name, u.username) as username
    FROM room_players rp
    JOIN users u ON u.id = rp.user_id
    WHERE rp.room_id = ? AND rp.is_ai = 1
    LIMIT 1
  `).get(code);

  const maxVotes = answers.length ? Math.max(...answers.map(a => a.vote_count || 0)) : 0;
  const mostVotedPlayers = maxVotes > 0
    ? answers
        .filter(a => a.vote_count === maxVotes)
        .map(a => ({
          player_id: a.player_id,
          alias: a.alias,
          username: a.username,
          vote_count: a.vote_count,
          is_ai: a.is_ai,
        }))
    : [];
  const mostVotedPlayerId = mostVotedPlayers[0]?.player_id ?? null;
  const aiDetected = !!aiPlayer && maxVotes > 0 && mostVotedPlayers.some(p => p.player_id === aiPlayer.user_id);

  const correctHumanVoters = aiPlayer ? db.prepare(`
    SELECT v.voter_player_id
    FROM votes v
    JOIN player_answers pa ON pa.id = v.target_answer_id
    LEFT JOIN room_players voter ON voter.room_id = ? AND voter.user_id = v.voter_player_id
    WHERE v.round_id = ? AND pa.player_id = ? AND COALESCE(voter.is_ai, 0) = 0
  `).all(code, roundId, aiPlayer.user_id) : [];

  const updScore = db.prepare(
    'UPDATE player_scores SET score = score + ? WHERE game_session_id = ? AND player_id = ?'
  );
  for (const voter of correctHumanVoters) {
    updScore.run(1, sessionId, voter.voter_player_id);
  }
  if (aiPlayer && !aiDetected) {
    updScore.run(1, sessionId, aiPlayer.user_id);
  }

  const roundOutcome = {
    aiPlayer: aiPlayer ? { player_id: aiPlayer.user_id, alias: aiPlayer.alias, username: aiPlayer.username } : null,
    mostVotedPlayers,
    mostVotedPlayerId,
    maxVotes,
    aiDetected,
    humansWinRound: aiDetected,
    aiWinsRound: !aiDetected,
    correctHumanVotes: correctHumanVoters.length,
  };

  if (session.mode === 'interrogatorio') {
    try {
      roundOutcome.masterVerdict = await generateMasterVerdict(answers, answers[0]?.prompt_content || 'Pregunta de interrogatorio');
    } catch (e) {
      console.error('[game] master verdict error:', e.message);
      roundOutcome.masterVerdict = null;
    }
  }

  db.prepare(
    `UPDATE game_rounds
     SET phase = 'results',
         status = 'completed',
         ended_at = CURRENT_TIMESTAMP,
         ai_player_id = ?,
         most_voted_player_id = ?,
         ai_detected = ?,
         human_win = ?,
         ai_win = ?,
         result_metadata = ?
     WHERE id = ?`
  ).run(
    aiPlayer?.user_id ?? null,
    mostVotedPlayerId,
    aiDetected ? 1 : 0,
    aiDetected ? 1 : 0,
    aiDetected ? 0 : 1,
    JSON.stringify(roundOutcome),
    roundId
  );
  db.prepare(
    "UPDATE game_sessions SET current_phase = 'results', updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).run(sessionId);

  const scores = db.prepare(`
    SELECT ps.player_id, ps.score, COALESCE(rp.alias, gsp.alias, u.display_name, u.username) as alias,
           COALESCE(gsp.username, u.display_name, u.username) as username
    FROM player_scores ps
    JOIN users u ON u.id = ps.player_id
    LEFT JOIN room_players rp ON rp.room_id = ps.room_id AND rp.user_id = ps.player_id
    LEFT JOIN game_session_players gsp ON gsp.game_session_id = ps.game_session_id AND gsp.player_id = ps.player_id
    WHERE ps.game_session_id = ?
    ORDER BY ps.score DESC, alias ASC
  `).all(sessionId);
  const publicAnswers = answers.map(a => ({
    id: a.id,
    player_id: a.player_id,
    answer_text: a.answer_text,
    alias: a.alias,
    username: a.username,
  }));

  if (!io) {
    resultLocks.delete(lockKey);
    return;
  }
  for (const row of roundVotesReceived(roundId)) {
    io.to(`user:${row.player_id}`).emit('game:round_private_result', {
      roomCode: code,
      gameSessionId: sessionId,
      roundId,
      roundNumber: session.current_round,
      receivedVotes: row.vote_count || 0,
    });
  }
  io.to(code).emit('game:round_results', {
    roomCode: code, gameSessionId: sessionId, roundId,
    roundNumber: session.current_round, answers: publicAnswers, scores,
    nextStepInSeconds: RESULT_TRANSITION_SECONDS,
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
      const aiPlayer = db.prepare(`
        SELECT 'IA Jugadora' as alias
        FROM game_session_players gsp
        WHERE gsp.game_session_id = ? AND gsp.is_ai = 1
        LIMIT 1
      `).get(sessionId);

      io.to(code).emit('game:finished', {
        roomCode: code, gameSessionId: sessionId, scores,
        aiReveal: aiPlayer ? { alias: aiPlayer.alias } : null,
        finalSummary: getDetectionSummary(sessionId),
        cumulativeVotes: finalVoteTotals(sessionId),
      });
      scheduleReturnToLobby(code, sessionId, io);
      reshuffleRoomAliasesForGame(code);
      io.to(code).emit('room:updated', { roomCode: code });

      // Aprender del estilo de los jugadores humanos (fire-and-forget)
      learnFromGame(sessionId).catch(() => {});
    } else if (session.mode === 'libre') {
      // Modo Libre es una sola conversacion central: no crea rondas extra.
      db.prepare(
        "UPDATE game_sessions SET status = 'finished', current_phase = 'finished', ended_at = CURRENT_TIMESTAMP WHERE id = ?"
      ).run(sessionId);
      db.prepare("UPDATE rooms SET status = 'waiting' WHERE id = ?").run(code);
      const aiPlayer = db.prepare(`
        SELECT 'IA Jugadora' as alias
        FROM game_session_players gsp
        WHERE gsp.game_session_id = ? AND gsp.is_ai = 1
        LIMIT 1
      `).get(sessionId);
      io.to(code).emit('game:finished', {
        roomCode: code, gameSessionId: sessionId, scores,
        aiReveal: aiPlayer ? { alias: aiPlayer.alias } : null,
        finalSummary: getDetectionSummary(sessionId),
        cumulativeVotes: finalVoteTotals(sessionId),
      });
      scheduleReturnToLobby(code, sessionId, io);
      reshuffleRoomAliasesForGame(code);
      io.to(code).emit('room:updated', { roomCode: code });
      learnFromGame(sessionId).catch(() => {});
    } else {
      const existingNextRound = db.prepare(
        'SELECT id FROM game_rounds WHERE game_session_id = ? AND round_number = ? LIMIT 1'
      ).get(sessionId, nextRound);
      if (existingNextRound) return;

      const prompt = await getPromptForSession(sessionId, session.mode);
      reshuffleRoomAliasesForNextRound(code);
      const showGuide = shouldShowRoundGuide(nextRound);
      const newRound = db.prepare(`
        INSERT INTO game_rounds (game_session_id, room_id, prompt_id, round_number, phase, status, duration_seconds, round_type, ai_player_id)
        VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)
      `).run(
        sessionId,
        code,
        prompt?.id ?? null,
        nextRound,
        'preparing',
        settings.answer_duration,
        prompt?.round_type || prompt?.type || null,
        aiResultIdForRoom(code)
      );
      const newRoundId = newRound.lastInsertRowid;
      io.to(code).emit('room:updated', { roomCode: code });
      if (showGuide) {
        db.prepare(
          "UPDATE game_sessions SET current_round = ?, current_phase = 'preparing', updated_at = CURRENT_TIMESTAMP WHERE id = ?"
        ).run(nextRound, sessionId);
        io.to(code).emit('game:round_prepare', {
          roomCode: code,
          gameSessionId: sessionId,
          roundId: newRoundId,
          roundNumber: nextRound,
          durationSeconds: PRE_ROUND_GUIDE_SECONDS,
        });
        setTimeout(
          () => activateRound(code, sessionId, newRoundId, nextRound, prompt, settings, io),
          PRE_ROUND_GUIDE_SECONDS * 1000
        );
      } else {
        activateRound(code, sessionId, newRoundId, nextRound, prompt, settings, io);
      }
    }
  }, RESULT_TRANSITION_SECONDS * 1000);
  resultLocks.delete(lockKey);
}

// Avanza la ronda de 'answering' a 'voting' (idempotente)
function advanceToVoting(code, sessionId, roundId, settingsRaw, io) {
  const round = db.prepare(
    "SELECT id FROM game_rounds WHERE id = ? AND phase = 'answering' AND status = 'active'"
  ).get(roundId);
  if (!round) return;

  const session = db.prepare('SELECT mode, settings_snapshot FROM game_sessions WHERE id = ?').get(sessionId);
  const settings = sessionSettings(session, settingsRaw ?? session?.settings_snapshot);
  buildLibreAnswersFromMessages(code, sessionId, roundId);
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
      if (stillVoting) {
        advanceToResults(code, sessionId, roundId, settingsRaw, io).catch(err => {
          console.error('[game] advanceToResults error:', err);
        });
      }
    }, settings.voting_duration * 1000);
  }
}

// ── ROOMS ────────────────────────────────────────────────────

// POST /api/game/rooms — crear sala
router.post('/rooms', (req, res) => {
  const { mode = 'interrogatorio' } = req.body;
  if (!VALID_MODES.includes(mode)) return res.status(400).json({ error: 'Modo inválido' });
  let code = genCode();
  while (db.prepare('SELECT id FROM rooms WHERE id = ?').get(code)) {
    code = genCode();
  }

  const defaultSettingsJson = JSON.stringify(settingsForMode(mode));
  db.prepare(`INSERT INTO rooms (id, host_id, mode, status, settings) VALUES (?, ?, ?, 'waiting', ?)`)
    .run(code, req.user.id, mode, defaultSettingsJson);

  const hostAlias = uniqueAliasForRoom(code);
  db.prepare(`INSERT OR IGNORE INTO room_players (room_id, user_id, alias, role) VALUES (?, ?, ?, 'host')`)
    .run(code, req.user.id, hostAlias);

  // La IA siempre se añade automáticamente al crear la sala
  const aiSuffix = Math.random().toString(36).substring(2, 6).toUpperCase();
  const aiUsername = `__ai_${aiSuffix}__`;
  const aiResult = db.prepare(
    "INSERT INTO users (username, email, password_hash, is_anonymous, display_name) VALUES (?, ?, '', 1, 'IA Jugadora')"
  ).run(aiUsername, `${aiUsername}@turing.local`);
  const aiAlias = uniqueAliasForRoom(code, [hostAlias]);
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
  if (room.status === 'finished' || room.status === 'closed') return res.status(400).json({ error: 'Esta sala ya fue cerrada.' });

  const already = db.prepare('SELECT * FROM room_players WHERE room_id = ? AND user_id = ?').get(code, req.user.id);
  if (already) {
    const roomWithPlayers = getRoomWithPlayers(code);
    return res.json({ room: roomWithPlayers, alias: already.alias });
  }

  const settings = settingsForMode(room.mode, parseSettings(room.settings));
  const count = db.prepare('SELECT COUNT(*) as n FROM room_players WHERE room_id = ?').get(code).n;
  if (count >= settings.max_players)
    return res.status(400).json({ error: `La sala está llena (máximo ${settings.max_players} jugadores).` });

  const alias = uniqueAliasForRoom(code);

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

  const settings = settingsForMode(room.mode, parseSettings(room.settings));
  const playerCount = db.prepare('SELECT COUNT(*) as n FROM room_players WHERE room_id = ?').get(code).n;
  if (playerCount < settings.min_players)
    return res.status(400).json({ error: `Se necesitan al menos ${settings.min_players} jugadores para iniciar` });

  const sessionResult = db.prepare(`
    INSERT INTO game_sessions (room_id, mode, status, current_round, current_phase, settings_snapshot)
    VALUES (?, ?, 'playing', 1, 'preparing', ?)
  `).run(code, room.mode, JSON.stringify(settings));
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
    aiProfile = room.mode === 'libre'
      ? await generateLibreAIProfile(prompt?.content || prompt?.title || 'conversacion grupal guatemalteca')
      : await generateAIProfile(prompt?.title || 'conversación grupal');
    if (aiProfile) {
      // Guardar perfil en settings_snapshot para que scheduleAIAnswers lo use
      const enrichedSettings = {
        ...settings,
        ai_profile: aiProfile,
        ai_provider: aiProfile.source === 'groq' ? 'groq' : 'fallback',
        topic_provider: prompt?.source === 'groq' ? 'groq' : 'db_or_fallback',
      };
      db.prepare('UPDATE game_sessions SET settings_snapshot = ? WHERE id = ?')
        .run(JSON.stringify(enrichedSettings), gameSessionId);
      console.log(`[game/start] AI profile generated via ${enrichedSettings.ai_provider}: ${aiProfile.nombre_ficticio || aiProfile.nombre} (${aiProfile.ciudad})`);
    }
  } catch (e) {
    console.error('[game/start] generateAIProfile error:', e.message);
  }

  const roundResult = db.prepare(`
    INSERT INTO game_rounds (game_session_id, room_id, prompt_id, round_number, phase, status, duration_seconds, round_type, ai_player_id)
    VALUES (?, ?, ?, 1, 'preparing', 'active', ?, ?, ?)
  `).run(gameSessionId, code, prompt?.id ?? null, settings.answer_duration, prompt?.round_type || prompt?.type || null, aiResultIdForRoom(code));
  const roundId = roundResult.lastInsertRowid;

  snapshotSessionPlayers(code, gameSessionId);

  const players = db.prepare('SELECT user_id FROM room_players WHERE room_id = ?').all(code);
  const insScore = db.prepare('INSERT INTO player_scores (game_session_id, room_id, player_id, score) VALUES (?, ?, ?, 0)');
  for (const p of players) insScore.run(gameSessionId, code, p.user_id);

  db.prepare("UPDATE rooms SET status = 'playing' WHERE id = ?").run(code);

  const io = req.app.get('io');
  if (io) io.to(code).emit('game:started', {
    roomCode: code, gameSessionId, roundId, mode: room.mode,
    currentRound: 1, currentPhase: 'preparing', prompt: prompt ?? null, settings, roundType: prompt?.round_type || prompt?.type || null,
    prepareSeconds: PRE_ROUND_GUIDE_SECONDS,
  });

  setTimeout(
    () => activateRound(code, gameSessionId, roundId, 1, prompt, settings, io),
    PRE_ROUND_GUIDE_SECONDS * 1000
  );

  res.json({ ok: true, gameSessionId });
});

// GET /api/game/rooms/:code/session — estado actual (carga y reconexión)
router.get('/rooms/:code/session', (req, res) => {
  const code = req.params.code.toUpperCase();

  const session = db.prepare(`
    SELECT gs.id, gs.room_id, gs.mode, gs.status, gs.current_round, gs.current_phase,
           gs.settings_snapshot, gs.started_at,
           gr.id as round_id, gr.prompt_id, gr.round_type, gr.phase as round_phase,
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

  const settings = sessionSettings(session, session.settings_snapshot);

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
router.get('/rooms/:code/messages', (req, res) => {
  const code = req.params.code.toUpperCase();
  const session = db.prepare(
    "SELECT * FROM game_sessions WHERE room_id = ? AND status = 'playing' ORDER BY id DESC LIMIT 1"
  ).get(code);
  if (!session) return res.status(404).json({ error: 'No hay partida activa' });

  const round = db.prepare(
    "SELECT * FROM game_rounds WHERE game_session_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1"
  ).get(session.id);
  if (!round) return res.status(404).json({ error: 'No hay ronda activa' });

  const messages = db.prepare(`
    SELECT gm.id, gm.player_id, gm.message, gm.message_type, gm.created_at,
           rp.alias,
           COALESCE(u.display_name, u.username) as username
    FROM game_messages gm
    JOIN users u ON u.id = gm.player_id
    JOIN room_players rp ON rp.room_id = gm.room_id AND rp.user_id = gm.player_id
    WHERE gm.room_id = ? AND gm.round_id = ?
    ORDER BY gm.created_at ASC, gm.id ASC
  `).all(code, round.id);

  res.json({ messages });
});

router.post('/rooms/:code/messages', (req, res) => {
  const code = req.params.code.toUpperCase();
  const clean = sanitizeText(req.body?.message, 260);
  if (!clean) return res.status(400).json({ error: 'El mensaje no puede estar vacio' });

  const session = db.prepare(
    "SELECT * FROM game_sessions WHERE room_id = ? AND status = 'playing' ORDER BY id DESC LIMIT 1"
  ).get(code);
  if (!session) return res.status(404).json({ error: 'No hay partida activa' });
  if (session.mode !== 'libre') return res.status(400).json({ error: 'El chat abierto solo esta disponible en Modo Libre' });

  const round = db.prepare(
    "SELECT * FROM game_rounds WHERE game_session_id = ? AND phase = 'answering' AND status = 'active'"
  ).get(session.id);
  if (!round) return res.status(400).json({ error: 'El chat no esta abierto en esta fase' });

  const player = db.prepare('SELECT * FROM room_players WHERE room_id = ? AND user_id = ?').get(code, req.user.id);
  if (!player) return res.status(403).json({ error: 'No estas en esta sala' });
  if (player.is_ai) return res.status(403).json({ error: 'La IA no puede usar este endpoint' });

  const result = db.prepare(
    "INSERT INTO game_messages (game_session_id, room_id, round_id, player_id, message, message_type) VALUES (?, ?, ?, ?, ?, 'player')"
  ).run(session.id, code, round.id, req.user.id, clean);

  const message = {
    id: result.lastInsertRowid,
    player_id: req.user.id,
    alias: player.alias,
    username: req.user.username,
    message: clean,
    message_type: 'player',
    created_at: new Date().toISOString(),
  };

  const io = req.app.get('io');
  if (io) io.to(code).emit('game:chat_message', { roomCode: code, roundId: round.id, message });

  const prompt = db.prepare('SELECT * FROM game_prompts WHERE id = ?').get(round.prompt_id);
  const humanMessageCount = db.prepare(`
    SELECT COUNT(*) as n
    FROM game_messages gm
    JOIN room_players rp ON rp.room_id = gm.room_id AND rp.user_id = gm.player_id
    WHERE gm.game_session_id = ? AND gm.round_id = ? AND rp.is_ai = 0
  `).get(session.id, round.id).n;
  if (humanMessageCount >= 2 && humanMessageCount % 3 === 0) {
    learnFromRound(session.id, round.id).catch(() => {});
  }
  maybeReplyLibreAI(code, session.id, round.id, prompt ? { ...prompt, mode: session.mode, round_type: prompt.type } : null, io, result.lastInsertRowid);

  res.json({ ok: true, message });
});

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
      AND pa.id = (
        SELECT pa2.id
        FROM player_answers pa2
        WHERE pa2.round_id = pa.round_id AND pa2.player_id = pa.player_id
        ORDER BY pa2.submitted_at DESC, pa2.id DESC
        LIMIT 1
      )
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
  const targetAnswerId = canonicalAnswerId(round.id, answer.player_id) || answer_id;

  try {
    db.prepare(
      "INSERT INTO votes (game_session_id, round_id, voter_player_id, target_answer_id, vote_type) VALUES (?, ?, ?, ?, 'suspect_ai')"
    ).run(session.id, round.id, req.user.id, targetAnswerId);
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
    advanceToResults(code, session.id, round.id, session.settings_snapshot, io).catch(err => {
      console.error('[game] advanceToResults error:', err);
    });
  }

  res.json({ ok: true, votedCount, totalCount, voted_answer_id: targetAnswerId });
});

// POST /api/game/rooms/:code/ai — añadir jugador IA (solo anfitrión)
router.post('/rooms/:code/ai', (req, res) => {
  const code = req.params.code.toUpperCase();
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(code);
  if (!room) return res.status(404).json({ error: 'Sala no encontrada' });
  if (room.status !== 'waiting') return res.status(400).json({ error: 'La partida ya comenzó' });
  if (room.host_id !== req.user.id) return res.status(403).json({ error: 'Solo el anfitrión puede añadir IA' });

  const existingAI = db.prepare('SELECT user_id FROM room_players WHERE room_id = ? AND is_ai = 1').get(code);
  if (existingAI) return res.status(400).json({ error: 'Ya hay una IA en esta sala' });

  const settings = settingsForMode(room.mode, parseSettings(room.settings));
  const count = db.prepare('SELECT COUNT(*) as n FROM room_players WHERE room_id = ?').get(code).n;
  if (count >= settings.max_players) return res.status(400).json({ error: 'La sala está llena' });

  const aiSuffix = Math.random().toString(36).substring(2, 6).toUpperCase();
  const aiUsername = `__ai_${aiSuffix}__`;
  const aiResult = db.prepare(
    "INSERT INTO users (username, email, password_hash, is_anonymous, display_name) VALUES (?, ?, '', 1, 'IA Jugadora')"
  ).run(aiUsername, `${aiUsername}@turing.local`);
  const aiUserId = aiResult.lastInsertRowid;

  const alias = uniqueAliasForRoom(code);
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

  if (!VALID_MODES.includes(mode))
    return res.status(400).json({ error: 'Modo inválido' });

  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(code);
  if (!room) return res.status(404).json({ error: 'Sala no encontrada' });
  if (room.status !== 'waiting') return res.status(400).json({ error: 'No se puede cambiar el modo durante la partida' });
  if (room.host_id !== req.user.id) return res.status(403).json({ error: 'Solo el anfitrión puede cambiar el modo' });

  const nextSettings = settingsForMode(mode, parseSettings(room.settings));
  db.prepare('UPDATE rooms SET mode = ?, settings = ? WHERE id = ?').run(mode, JSON.stringify(nextSettings), code);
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

  const VALID_ANSWER = room.mode === 'libre' ? [120, 180, 240, 300] : [30, 45, 60, 90, 120];
  const VALID_VOTING = [15, 30, 45, 60];

  const requestedSettings = {
    rounds: Math.min(10, Math.max(1, parseInt(rounds ?? current.rounds, 10) || current.rounds)),
    answer_duration: VALID_ANSWER.includes(parseInt(answer_duration, 10))
      ? parseInt(answer_duration, 10) : current.answer_duration,
    voting_duration: VALID_VOTING.includes(parseInt(voting_duration, 10))
      ? parseInt(voting_duration, 10) : current.voting_duration,
    min_players: 2,
    max_players: Math.min(8, Math.max(2, parseInt(max_players ?? current.max_players, 10) || current.max_players)),
  };
  const newSettings = settingsForMode(room.mode, requestedSettings);

  db.prepare('UPDATE rooms SET settings = ? WHERE id = ?').run(JSON.stringify(newSettings), code);

  const io = req.app.get('io');
  if (io) io.to(code).emit('room:settings_updated', { roomCode: code });

  res.json({ ok: true, settings: newSettings });
});

// DELETE /api/game/rooms/:code - deshacer sala completa (solo anfitrion)
router.delete('/rooms/:code', (req, res) => {
  const code = req.params.code.toUpperCase();
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(code);
  const io = req.app.get('io');

  if (!room) return res.status(404).json({ error: 'Sala no encontrada' });
  if (room.host_id !== req.user.id) return res.status(403).json({ error: 'Solo el anfitrion puede deshacer la sala' });

  if (room.status === 'closed') return res.json({ ok: true, closed: true });

  closeRoom(code, io, 'host_dissolved');
  res.json({ ok: true, closed: true });
});

// DELETE /api/game/rooms/:code/leave - salir de sala
router.delete('/rooms/:code/leave', (req, res) => {
  const code = req.params.code.toUpperCase();
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(code);
  const io = req.app.get('io');

  if (!room) return res.status(404).json({ error: 'Sala no encontrada' });
  if (room.status === 'closed') return res.json({ ok: true, closed: true });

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
      closeRoom(code, io, 'empty');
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
  if (closeRoomIfNoHumans(code, io, 'empty')) {
    return res.json({ ok: true, closed: true });
  }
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
  if (closeRoomIfNoHumans(code, io, 'empty')) {
    return res.json({ ok: true, closed: true });
  }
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
    WHERE r.status NOT IN ('finished', 'closed')
    ORDER BY r.created_at DESC LIMIT 5
  `).all(req.user.id);
  res.json({ rooms });
});

export default router;
