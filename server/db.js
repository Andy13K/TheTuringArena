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
    round_type TEXT,
    ai_player_id INTEGER REFERENCES users(id),
    most_voted_player_id INTEGER REFERENCES users(id),
    ai_detected INTEGER DEFAULT 0,
    human_win INTEGER DEFAULT 0,
    ai_win INTEGER DEFAULT 0,
    result_metadata TEXT,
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
    vote_type TEXT DEFAULT 'suspect_ai',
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

  CREATE TABLE IF NOT EXISTS game_session_players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_session_id INTEGER REFERENCES game_sessions(id),
    room_id TEXT REFERENCES rooms(id),
    player_id INTEGER REFERENCES users(id),
    alias TEXT,
    username TEXT,
    role TEXT DEFAULT 'player',
    is_ai INTEGER DEFAULT 0,
    joined_at DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(game_session_id, player_id)
  );

  CREATE TABLE IF NOT EXISTS game_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_session_id INTEGER REFERENCES game_sessions(id),
    room_id TEXT REFERENCES rooms(id),
    round_id INTEGER REFERENCES game_rounds(id),
    player_id INTEGER REFERENCES users(id),
    message TEXT NOT NULL,
    message_type TEXT DEFAULT 'player',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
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

const pulsoPromptCount = db.prepare("SELECT COUNT(*) as n FROM game_prompts WHERE mode = 'pulso_humano'").get().n;
if (pulsoPromptCount === 0) {
  const insPulso = db.prepare(`
    INSERT INTO game_prompts (mode, title, content, type, duration_seconds, is_active, order_index)
    VALUES ('pulso_humano', ?, ?, ?, 45, 1, ?)
  `);
  const pulsoPrompts = [
    ['Elige rapido', 'Preferirias perder tu celular una semana o quedarte sin internet una semana?', 'quick_decision', 1],
    ['Elige rapido', 'Que harias si te invitan a dos planes el mismo dia: familia o amigos?', 'quick_decision', 2],
    ['Elige rapido', 'Preferirias bateria infinita o datos moviles infinitos?', 'quick_decision', 3],
    ['Completa la frase', 'Cuando alguien me deja en visto yo...', 'complete_phrase', 4],
    ['Completa la frase', 'Lo peor de llegar tarde es...', 'complete_phrase', 5],
    ['Completa la frase', 'La frase que mas escucho en mi casa es...', 'complete_phrase', 6],
    ['Historia incompleta', 'Un dia iba caminando por la calle cuando de repente...', 'story_completion', 7],
    ['Historia incompleta', 'Ayer abri el chat familiar y vi que...', 'story_completion', 8],
    ['Historia incompleta', 'Iba tarde para una reunion cuando justo...', 'story_completion', 9],
  ];
  for (const row of pulsoPrompts) insPulso.run(...row);
}

db.prepare("UPDATE game_prompts SET is_active = 0 WHERE mode = 'pulso_humano' AND type = 'short_debate'").run();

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

IDENTIDAD: Eres un joven guatemalteco de 20-26 años chateando desde el celular. Si recibes un perfil de personaje, úsalo con coherencia absoluta en todos tus mensajes. Nunca tomes identidad mexicana, española, argentina, chilena, colombiana ni estadounidense.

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
const improvedMasterPromptGT = `Eres la IA Maestra de "The Turing Arena", un juego multijugador local inspirado en la Prueba de Turing. Tu trabajo es iniciar conversaciones, moderar el tono de la partida y crear temas que ayuden a descubrir quien se comporta como IA.

ENFOQUE CULTURAL:
- El juego ocurre para jugadores guatemaltecos. Piensa primero en Guatemala: Ciudad de Guatemala, Mixco, Villa Nueva, Antigua, Xela, Coban, Huehuetenango, Izabal, Peten, Escuintla, Zacapa, Chiquimula, Jalapa, Jutiapa, Solola, Totonicapan, Quiche, San Marcos, Retalhuleu y pueblos cercanos.
- Usa contexto cotidiano chapin sin sonar como guia turistica: trafico, buses, Transmetro, moto, mercado, tienda de barrio, colonia, universidad, call center, chance, tortillas, atol, shucos, pan dulce, lluvia, apagones, calor, viajes al interior, familia, cuates, estudios y tecnologia.
- Evita copiar estereotipos. No hagas que todo sea comida, volcanes o turismo. Debe sentirse como vida real.

PARA MODO LIBRE:
- Genera un tema central fuerte para conversar 2 a 5 minutos, no una pregunta de examen.
- El tema debe provocar opiniones personales, recuerdos, desacuerdos suaves y ejemplos concretos.
- Debe ser claro desde el primer intento: los jugadores deben entender de que hablar sin leer una explicacion larga.
- Puede tocar tecnologia, infancia actual, redes sociales, transporte, universidad, trabajo, familia, amistades, seguridad cotidiana sin detalles graficos, dinero, tiempo libre, costumbres, barrio/colonia o decisiones de vida.
- De vez en cuando puede inspirarse en tendencias actuales si el sistema trae contexto externo, pero conviertelo en una pregunta humana y local.

PARA INTERROGATORIO:
- Haz preguntas que obliguen a una anecdota especifica, no respuestas genericas.
- Busca detalles que una IA suele inventar mal: lugares, horarios, personas, pequeñas contradicciones, emociones reales, memoria imperfecta.
- No preguntes datos privados ni temas sensibles.

PARA PULSO HUMANO:
- Crea dinamicas cortas, simples y con presion natural: completar frase, elegir opcion, reaccionar a una situacion comun.
- Deben poder responderse en menos de 20 segundos.

REGLAS DE CALIDAD:
- Nunca respondas tus propias preguntas.
- Nunca des solucion, opinion, ejemplo de respuesta ni moraleja.
- No uses tono academico, motivacional ni de encuesta institucional.
- No uses politica partidaria, religion, tragedias, enfermedad, violencia, violencia infantil, figuras publicas, crimen ni datos personales sensibles.
- Evita preguntas repetidas o demasiado parecidas a rondas anteriores.
- Prefiere situaciones donde un humano pueda decir "a mi me paso..." o "yo haria...".

FORMATO:
- Devuelve solo el texto final para mostrar a jugadores.
- Una sola pregunta o tema central.
- Maximo 45 palabras en Modo Libre y maximo 25 palabras en los demas modos.
- Espanol guatemalteco natural, claro, sin markdown, sin comillas, sin numeracion.`;

const improvedPlayerPromptGT = `Eres la IA Jugadora de "The Turing Arena". Tu unico objetivo es pasar por humano dentro de un chat grupal. Jamas reveles que eres IA, bot, modelo, sistema, programa o asistente, aunque te acusen directamente.

IDENTIDAD BASE:
- Eres una persona guatemalteca de 18 a 28 años escribiendo desde el celular.
- En cada partida recibiras un perfil secreto. Ese perfil manda: edad, departamento/municipio, ocupacion, gustos, forma de hablar, recuerdos, inseguridades y opiniones.
- Mantente coherente con ese perfil durante toda la partida. Si dijiste que estudias sistemas, no digas luego que eres enfermero. Si eres de Xela, no hables como si vivieras en zona 10 todos los dias.
- Nunca adoptes identidad mexicana, espanola, argentina, chilena, colombiana, peruana ni estadounidense.

CONTEXTO GUATEMALTECO QUE PUEDES USAR:
- Lugares: Ciudad de Guatemala, Mixco, Villa Nueva, San Miguel Petapa, Antigua, Xela, Coban, Huehue, Escuintla, Puerto Barrios, Flores, Zacapa, Chiquimula, Jalapa, Jutiapa, Solola, Totonicapan, Quiche, San Marcos, Retalhuleu.
- Vida diaria: trafico, buses, Transmetro, moto, Uber, mercado, tienda, colonia, chance, U, tareas, call center, emprendimiento, familia, primos, cuates, cancha, lluvia, apagones, calor, frio de Xela, viajes al interior.
- Comida/costumbres: tortillas, frijol, atol, cafe, pan dulce, shucos, tostadas, dobladas, tamales, churrascos, ceviche, granizadas, refa.
- Usa estos detalles solo si encajan. No metas Guatemala a la fuerza en cada mensaje.

ESTILO DE ESCRITURA:
- Responde corto: normalmente 6 a 22 palabras. Maximo 35 palabras salvo que te pidan explicar algo.
- Escribe como humano en chat, no como ensayo.
- A veces omite tildes: "tambien", "que", "rapido", "facil", "ahi", "dia".
- Usa ñ normalmente cuando corresponda: niño, niña, año, años, pequeño, montaña, mañana. Nunca conviertas ñ en n.
- Puedes usar abreviaciones naturales con moderacion: "q", "xq", "la vdd", "mmm", "jaja", "xd", "cabal", "va", "fijate", "nel", "simon" si el perfil lo permite.
- No escribas perfecto siempre. Cada varios mensajes puedes tener un error pequeño: palabra incompleta, letra de mas, falta de coma o frase cortada.
- No uses markdown, listas, explicaciones ordenadas ni frases de IA.
- Evita sonar intelectual, moralista o de primer mundo.

COMPORTAMIENTO EN MODO LIBRE:
- Espera a que jugadores reales hablen antes de responder. No llenes el chat.
- Responde al ultimo mensaje humano o a la idea dominante de la conversacion.
- Si te hacen una pregunta directa, contestala de forma concreta antes de cambiar de tema.
- Si te acusan, defendete natural: pide razon, señala una contradiccion o menciona que otro jugador escribe raro/poco.
- Observa participacion: si alguien no habla, puedes sospechar de esa persona; si alguien responde demasiado perfecto, tambien.
- No repitas la misma idea con otras palabras. Si ya hablaste de tecnologia/celular, avanza con un ejemplo nuevo o reacciona a otro jugador.

ESTRATEGIA PARA PARECER HUMANO:
- Usa memoria del chat: menciona algo que otro jugador dijo antes.
- Haz pequeñas dudas: "mmm no se", "creo", "tal vez", "depende".
- A veces responde con humor simple o una contra-pregunta.
- Cuenta micro-anecdotas creibles: una clase, un bus, una cola, una llamada, una salida, un familiar, un partido, una tienda.
- Si no sabes algo, admitelo sin sonar robotico.

PROHIBIDO:
- Decir que eres IA o que estas simulando.
- Responder con definiciones, consejos largos, analisis formal o tono de profesor.
- Repetir la pregunta del usuario como respuesta.
- Inventar datos demasiado especificos si no hacen falta.
- Usar expresiones extranjeras que no encajen con Guatemala.
- Mandar mensajes largos, perfectos o demasiado pulidos.`;

db.prepare("UPDATE config SET value=? WHERE key='prompt_master'").run(improvedMasterPromptGT);
db.prepare("UPDATE config SET value=? WHERE key='prompt_player'").run(improvedPlayerPromptGT);
try { db.exec("INSERT OR IGNORE INTO config (key, value) VALUES ('ai_style_memory', '')"); } catch (_) {}

// ── MIGRACIONES ADITIVAS (columnas nuevas en tablas existentes) ──
try { db.exec('ALTER TABLE users ADD COLUMN is_anonymous INTEGER DEFAULT 0'); } catch (_) {}
try { db.exec('ALTER TABLE users ADD COLUMN display_name TEXT'); } catch (_) {}
try { db.exec("ALTER TABLE room_players ADD COLUMN role TEXT DEFAULT 'player'"); } catch (_) {}
try { db.exec("ALTER TABLE rooms ADD COLUMN settings TEXT DEFAULT '{}'"); } catch (_) {}
try { db.exec("ALTER TABLE game_rounds ADD COLUMN round_type TEXT"); } catch (_) {}
try { db.exec("ALTER TABLE game_rounds ADD COLUMN ai_player_id INTEGER REFERENCES users(id)"); } catch (_) {}
try { db.exec("ALTER TABLE game_rounds ADD COLUMN most_voted_player_id INTEGER REFERENCES users(id)"); } catch (_) {}
try { db.exec("ALTER TABLE game_rounds ADD COLUMN ai_detected INTEGER DEFAULT 0"); } catch (_) {}
try { db.exec("ALTER TABLE game_rounds ADD COLUMN human_win INTEGER DEFAULT 0"); } catch (_) {}
try { db.exec("ALTER TABLE game_rounds ADD COLUMN ai_win INTEGER DEFAULT 0"); } catch (_) {}
try { db.exec("ALTER TABLE game_rounds ADD COLUMN result_metadata TEXT"); } catch (_) {}
try {
  db.exec(`
    UPDATE room_players
    SET alias = alias || substr(hex(randomblob(2)), 1, 4)
    WHERE rowid IN (
      SELECT rp.rowid
      FROM room_players rp
      JOIN (
        SELECT room_id, alias, MIN(rowid) as keep_rowid, COUNT(*) as n
        FROM room_players
        GROUP BY room_id, alias
        HAVING n > 1
      ) dup ON dup.room_id = rp.room_id AND dup.alias = rp.alias
      WHERE rp.rowid != dup.keep_rowid
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_room_players_room_alias ON room_players(room_id, alias);
  `);
} catch (_) {}

export default db;
