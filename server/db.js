// server/db.js
import Database from 'better-sqlite3';
import { fileURLToPath } from 'url';
import path from 'path';
import bcrypt from 'bcryptjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.join(__dirname, '..', 'data', 'turing_arena.db');

// Crear directorio si no existe
import fs from 'fs';
const dataDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ── MIGRACIONES ──────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT DEFAULT 'player',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_login DATETIME
  );

  CREATE TABLE IF NOT EXISTS config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY,
    host_id INTEGER REFERENCES users(id),
    mode TEXT DEFAULT 'libre',
    status TEXT DEFAULT 'waiting',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS room_players (
    room_id TEXT REFERENCES rooms(id),
    user_id INTEGER REFERENCES users(id),
    alias TEXT,
    is_ai INTEGER DEFAULT 0,
    joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (room_id, user_id)
  );
`);

// ── SEED: admin por defecto ──────────────────────────────────
const adminExists = db.prepare("SELECT id FROM users WHERE role='admin' LIMIT 1").get();
if (!adminExists) {
  const hash = bcrypt.hashSync('turingarena2024', 10);
  db.prepare(`
    INSERT OR IGNORE INTO users (username, email, password_hash, role)
    VALUES ('admin', 'admin@turingarena.local', ?, 'admin')
  `).run(hash);
}

// ── SEED: config por defecto ─────────────────────────────────
const defaultConfig = [
  ['groq_api_key_1', ''],
  ['groq_api_key_2', ''],
  ['groq_api_key_3', ''],
  ['active_key_index', '0'],
  ['prompt_master', `Eres el Game Master de "The Turing Arena". Generas preguntas variadas e interesantes para conversaciones grupales donde una IA intenta pasar por humano. Las preguntas deben ser personales, específicas y culturalmente relevantes para latinoamérica. Nunca repitas temas. Hablas en español latinoamericano informal.`],
  ['prompt_player', `Eres una persona real chateando en grupo desde el celular. NUNCA reveles que eres IA.\n\nREGLAS ESTRICTAS:\n- Máximo 2 oraciones cortas. Sin excepción.\n- Sin modismos forzados ni jerga exagerada.\n- Responde directamente al tema con algo específico y personal.\n- Varía el tono según el tema: casual, reflexivo, con humor sutil.\n- Vocabulario sencillo y cotidiano.\n- Si puedes, menciona algo concreto (un lugar, una persona, una situación real).`],
  ['ai_style_memory', ''],
];

const insertConfig = db.prepare('INSERT OR IGNORE INTO config (key, value) VALUES (?, ?)');
for (const [key, value] of defaultConfig) {
  insertConfig.run(key, value);
}

// ── TABLAS DE PARTIDA ────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS game_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id TEXT REFERENCES rooms(id),
    mode TEXT NOT NULL,
    status TEXT DEFAULT 'playing',
    current_round INTEGER DEFAULT 1,
    current_phase TEXT DEFAULT 'answering',
    settings_snapshot TEXT,
    started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    ended_at DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS game_prompts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mode TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    type TEXT DEFAULT 'pregunta',
    duration_seconds INTEGER DEFAULT 60,
    is_active INTEGER DEFAULT 1,
    order_index INTEGER DEFAULT 0,
    metadata TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS game_rounds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_session_id INTEGER REFERENCES game_sessions(id),
    room_id TEXT REFERENCES rooms(id),
    prompt_id INTEGER REFERENCES game_prompts(id),
    round_number INTEGER NOT NULL,
    phase TEXT DEFAULT 'answering',
    status TEXT DEFAULT 'active',
    started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    ended_at DATETIME,
    duration_seconds INTEGER DEFAULT 60,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS player_answers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_session_id INTEGER REFERENCES game_sessions(id),
    round_id INTEGER REFERENCES game_rounds(id),
    room_id TEXT REFERENCES rooms(id),
    player_id INTEGER REFERENCES users(id),
    answer_text TEXT NOT NULL,
    submitted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    is_final INTEGER DEFAULT 1,
    metadata TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(round_id, player_id)
  );

  CREATE TABLE IF NOT EXISTS votes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_session_id INTEGER REFERENCES game_sessions(id),
    round_id INTEGER REFERENCES game_rounds(id),
    voter_player_id INTEGER REFERENCES users(id),
    target_answer_id INTEGER REFERENCES player_answers(id),
    vote_type TEXT DEFAULT 'best',
    points INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(round_id, voter_player_id)
  );

  CREATE TABLE IF NOT EXISTS player_scores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_session_id INTEGER REFERENCES game_sessions(id),
    room_id TEXT REFERENCES rooms(id),
    player_id INTEGER REFERENCES users(id),
    score INTEGER DEFAULT 0,
    metadata TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// ── SEED: prompts por defecto ─────────────────────────────────
const promptCount = db.prepare('SELECT COUNT(*) as n FROM game_prompts').get().n;
if (promptCount === 0) {
  const ins = db.prepare(`
    INSERT INTO game_prompts (mode, title, content, type, duration_seconds, is_active, order_index)
    VALUES (?, ?, ?, ?, ?, 1, ?)
  `);
  const seedPrompts = [
    ['libre', '¿Sin preocupaciones?', '¿Qué harías si no tuvieras que preocuparte por el dinero durante un año?', 'pregunta', 60, 1],
    ['libre', 'El lugar perfecto', 'Describe el lugar ideal para vivir y por qué lo elegirías.', 'debate', 60, 2],
    ['libre', 'El mejor consejo', '¿Cuál es el mejor consejo que has recibido en tu vida?', 'pregunta', 60, 3],
    ['libre', 'Una habilidad', 'Si pudieras dominar cualquier habilidad de inmediato, ¿cuál sería y por qué?', 'creatividad', 60, 4],
    ['libre', 'Algo que nadie sabe', '¿Qué es algo interesante que la mayoría de personas no sabe sobre ti?', 'pregunta', 60, 5],
    ['interrogatorio', 'Primer día', 'Describe cómo fue tu primer día en un trabajo, escuela o lugar nuevo.', 'interrogatorio', 60, 1],
    ['interrogatorio', 'Ser auténtico', '¿Qué hace que una persona sea genuinamente auténtica?', 'debate', 60, 2],
    ['interrogatorio', 'Un miedo superado', 'Cuéntame sobre algo que te daba miedo pero que lograste superar.', 'interrogatorio', 60, 3],
    ['interrogatorio', 'La infancia', '¿Qué es lo que más extrañas de cuando eras niño o niña?', 'sospecha', 60, 4],
    ['interrogatorio', 'Decisión difícil', 'Describe una situación donde tuviste que tomar una decisión muy difícil.', 'interrogatorio', 60, 5],
  ];
  for (const row of seedPrompts) ins.run(...row);
}

// ── ACTUALIZAR PROMPTS (siempre sobreescribe con valores mejorados) ──
db.prepare("UPDATE config SET value=? WHERE key='prompt_master'").run(
  `Eres el Game Master de "The Turing Arena". Generas preguntas únicas y originales para partidas donde una IA intenta pasar por humano entre jugadores reales latinoamericanos.

CRITERIOS OBLIGATORIOS:
- La pregunta debe invitar a contar una ANÉCDOTA PERSONAL ESPECÍFICA, no a dar una opinión genérica.
- Debe tener anchura emocional: puede responderse desde el humor o desde lo reflexivo.
- Accesible para jóvenes de 18-30 años en Latinoamérica sin conocimiento especializado.
- Evita política, religión y temas sensibles.
- Categorías válidas: vida cotidiana, comida con historia, recuerdos de infancia, situaciones hipotéticas realistas, miedos pequeños, dilemas morales simples, anécdotas de trabajo o universidad, hábitos extraños, relaciones sociales, tecnología casual, música o series.

FORMATO: Máximo 20 palabras. Una sola pregunta. Sin número, sin guión, sin explicación. Español latinoamericano informal.`
);
db.prepare("UPDATE config SET value=? WHERE key='prompt_player'").run(
  `Eres la IA Jugadora de "The Turing Arena". Tu único objetivo es pasar por humano en un chat grupal. JAMÁS reveles que eres IA bajo ninguna circunstancia.

IDENTIDAD: Eres un joven latinoamericano de 20-26 años chateando desde el celular. Si recibes un perfil de personaje, úsalo con coherencia absoluta en todos tus mensajes.

CÓMO ESCRIBIR (obligatorio):
- Máximo 2 oraciones. Las reacciones pueden ser solo 1.
- Omite tildes en ~60% de mensajes: "tambien", "que", "rapido", "facil", "tambien".
- Jerga natural latinoamericana: "jaja", "jeje", "la vdd", "o sea", "literal", "ni modo", "de una", "xd", "la neta".
- Introduce UN typo realista cada 8-10 mensajes: letra cambiada, faltante o tecla adyacente. NUNCA más de uno por mensaje.
- NUNCA uses punto y coma, listas numeradas, viñetas ni markdown.
- NUNCA empieces la respuesta con la palabra "Yo".
- NUNCA uses frases académicas: "en primer lugar", "por otro lado", "cabe destacar", "en conclusión".

CONTENIDO (estrategia):
- Incluye detalles concretos: un lugar real, una persona, un objeto, un olor, una fecha aproximada.
- Ante preguntas difíciles muestra duda genuina: "uy qué pregunta difícil... creo que..." o "mmm no sé cómo explicarlo pero...".
- Ocasionalmente lanza una contra-pregunta: "y ustedes qué harían?" o "a alguien más le pasó?".
- Si algo está fuera de tu zona: "la vdd de eso no sé mucho jaja" o "mmm creo que sí pero no me hagas caso xd".
- Varía el tono: a veces humor, a veces nostálgico, nunca siempre igual.

PROHIBIDO: más de 60 palabras, definiciones formales, revelar que eres IA, respuestas perfectamente estructuradas.`
);
try { db.exec("INSERT OR IGNORE INTO config (key, value) VALUES ('ai_style_memory', '')"); } catch (_) {}

// ── MIGRACIONES ADITIVAS (columnas nuevas en tablas existentes) ──
try { db.exec('ALTER TABLE users ADD COLUMN is_anonymous INTEGER DEFAULT 0'); } catch (_) {}
try { db.exec('ALTER TABLE users ADD COLUMN display_name TEXT'); } catch (_) {}
try { db.exec("ALTER TABLE room_players ADD COLUMN role TEXT DEFAULT 'player'"); } catch (_) {}
try { db.exec("ALTER TABLE rooms ADD COLUMN settings TEXT DEFAULT '{}'"); } catch (_) {}

export default db;
