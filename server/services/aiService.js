// server/services/aiService.js
import Groq from 'groq-sdk';
import db from '../db.js';

function getConfig() {
  const index = Number(db.prepare("SELECT value FROM config WHERE key='active_key_index'").get()?.value || 0);
  const keyNames = ['groq_api_key_1', 'groq_api_key_2', 'groq_api_key_3'];
  const apiKey = db.prepare('SELECT value FROM config WHERE key=?').get(keyNames[index])?.value || '';
  const promptPlayer = db.prepare("SELECT value FROM config WHERE key='prompt_player'").get()?.value || '';
  return { apiKey, promptPlayer };
}

// Respuestas de emergencia que suenan humanas cuando Groq no esta disponible.
const FALLBACK_ANSWERS = [
  'jaja eso me pasó a mí también y todavía no sé cómo procesarlo',
  'no sé, creo que depende mucho de cómo te criaron la verdad',
  'nunca lo había pensado así pero tiene sentido',
  'difícil, creo que uno siempre lo sabe en el fondo pero no quiere aceptarlo',
  'eso me recuerda algo que me pasó hace poco, me dejó pensando un rato',
  'qué pregunta más complicada jaja, creo que cada quien lo vive diferente',
  'yo creo que sí, aunque a veces uno actúa diferente a lo que piensa xd',
  'no sé si hay una respuesta correcta pero yo lo haría sin dudarlo',
  'me cuesta responder xq tengo sentimientos encontrados al respecto',
  'sí, más de lo que quisiera admitir jaja',
  'uy qué heavy esa pregunta... creo que sí pero no estoy del todo seguro',
  'la vdd es que nunca me puse a pensar en eso jaja me agarraste',
  'mmm me pasó algo parecido una vez pero fue hace mucho',
  'depende del día honestamente, a veces sí a veces no',
];

function wordCount(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}

function average(numbers) {
  return numbers.length ? numbers.reduce((sum, n) => sum + n, 0) / numbers.length : 0;
}

function buildLocalStyleSummary(answers = []) {
  const cleanAnswers = answers.map(a => String(a || '').trim()).filter(Boolean);
  if (!cleanAnswers.length) return '';

  const wordCounts = cleanAnswers.map(wordCount);
  const avgWords = Math.round(average(wordCounts));
  const shortRatio = cleanAnswers.filter(a => wordCount(a) <= 14).length / cleanAnswers.length;
  const lowerRatio = cleanAnswers.filter(a => a === a.toLowerCase()).length / cleanAnswers.length;
  const laughter = cleanAnswers.filter(a => /\b(ja+|jaja+|jeje+|xd)\b/i.test(a)).length;
  const questions = cleanAnswers.filter(a => a.includes('?') || a.includes('¿')).length;
  const accents = cleanAnswers.filter(a => /[áéíóúÁÉÍÓÚñÑ]/.test(a)).length;
  const endings = cleanAnswers.map(a => a.trim().slice(-1)).filter(Boolean);
  const noFinalDot = endings.filter(ch => !/[.!?]/.test(ch)).length;
  const commonWords = new Map();

  for (const answer of cleanAnswers) {
    for (const word of answer.toLowerCase().match(/[a-záéíóúñ]{3,}/gi) || []) {
      if (['que', 'pero', 'con', 'para', 'por', 'una', 'uno', 'los', 'las', 'del'].includes(word)) continue;
      commonWords.set(word, (commonWords.get(word) || 0) + 1);
    }
  }

  const topWords = [...commonWords.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([word]) => word);

  const samples = cleanAnswers.slice(-4).map(a => `"${a.slice(0, 140)}"`).join(' | ');

  return [
    `Promedio: ${avgWords} palabras; ${shortRatio >= 0.6 ? 'respuestas cortas' : 'respuestas medias'}.`,
    `${lowerRatio >= 0.5 ? 'Usan bastante minuscula informal' : 'Mezclan mayusculas y minusculas'}; ${accents >= cleanAnswers.length / 2 ? 'usan tildes' : 'omiten tildes a veces'}.`,
    `${noFinalDot >= cleanAnswers.length / 2 ? 'Suelen cerrar sin punto final' : 'usan puntuacion final'}; risas/jerga en ${laughter}/${cleanAnswers.length}; preguntas en ${questions}/${cleanAnswers.length}.`,
    topWords.length ? `Palabras recurrentes: ${topWords.join(', ')}.` : '',
    `Ejemplos recientes: ${samples}`,
  ].filter(Boolean).join(' ');
}

function saveStyleMemory(summary) {
  if (!summary) return;
  const current = db.prepare("SELECT value FROM config WHERE key='ai_style_memory'").get()?.value || '';
  const next = `${summary}\n${current}`.trim().slice(0, 1800);
  db.prepare(`
    INSERT INTO config (key, value, updated_at) VALUES ('ai_style_memory', ?, CURRENT_TIMESTAMP)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP
  `).run(next);
}

export function randomFallback(recentHumanAnswers = []) {
  const base = FALLBACK_ANSWERS[Math.floor(Math.random() * FALLBACK_ANSWERS.length)];
  const avgWords = Math.round(average(recentHumanAnswers.map(wordCount)));
  if (!avgWords) return base;
  if (avgWords <= 9) return base.split(/\s+/).slice(0, Math.max(5, avgWords + 2)).join(' ');
  if (avgWords >= 24 && base.length < 90) return `${base}, aunque depende mucho del momento`;
  return base;
}

// ── GENERA PERFIL SECRETO para la IA Jugadora ──────────────────────────────
export async function generateAIProfile(theme) {
  const { apiKey } = getConfig();
  if (!apiKey) return null;

  try {
    const groq = new Groq({ apiKey });
    const response = await groq.chat.completions.create({
      model: 'llama-3.1-8b-instant',
      messages: [
        {
          role: 'system',
          content: 'Eres un generador de personajes ficticios para un juego. Respondes ÚNICAMENTE con JSON válido, sin texto adicional, sin markdown.',
        },
        {
          role: 'user',
          content: `Crea un perfil de personaje joven latinoamericano para interpretar en un chat grupal sobre: "${theme}".

Responde SOLO con este JSON exacto (sin backticks, sin texto extra):
{"nombre":"...","edad":...,"ciudad":"...","ocupacion":"...","rasgo":"...","opinion":"...","estilo":"..."}

Reglas:
- nombre: nombre latinoamericano común y creíble
- edad: número entre 19 y 25
- ciudad: ciudad real de Guatemala, México, Colombia, Costa Rica o El Salvador
- ocupacion: estudiante universitario o trabajo simple (diseño, barista, asistente, call center)
- rasgo: UN detalle personal muy específico y memorable (ej: "le da pánico hablar en público desde que se olvidó la letra en una obra de primaria")
- opinion: su postura personal informal sobre "${theme}" (1 oración, primera persona, sin "Yo" al inicio)
- estilo: descripción de cómo escribe este personaje (ej: "escribe rápido, pocas tildes, usa 'o sea' y 'la vdd', no usa emojis")`,
        },
      ],
      max_tokens: 220,
      temperature: 1.1,
    });

    const raw = response.choices[0]?.message?.content?.trim();
    if (!raw) return null;
    const match = raw.match(/\{[\s\S]*?\}/);
    if (!match) return null;
    return JSON.parse(match[0]);
  } catch (e) {
    console.error('[aiService] generateAIProfile error:', e.message);
    return null;
  }
}

// ── GENERA RESPUESTA como jugador humano ───────────────────────────────────
export async function generatePlayerAnswer(promptTitle, promptContent, profile = null, recentHumanAnswers = []) {
  const { apiKey, promptPlayer } = getConfig();
  if (!apiKey) return null;

  const styleMemory = db.prepare("SELECT value FROM config WHERE key='ai_style_memory'").get()?.value || '';

  // Construir sistema con capas de contexto
  const parts = [promptPlayer];

  if (profile) {
    parts.push(
      `\n══ TU IDENTIDAD EN ESTA PARTIDA (no la rompas jamás) ══\n` +
      `Eres ${profile.nombre}, ${profile.edad} años, de ${profile.ciudad}.\n` +
      `Ocupación: ${profile.ocupacion}.\n` +
      `Dato personal que defines quién eres: "${profile.rasgo}".\n` +
      `Tu postura sobre el tema de hoy: "${profile.opinion}".\n` +
      `Cómo escribes normalmente: ${profile.estilo || 'informal, pocas tildes, natural'}.`
    );
  }

  if (styleMemory) {
    parts.push(`\n══ ESTILO REAL DE ESTE GRUPO (adáptate a ellos) ══\n${styleMemory}`);
  }

  if (recentHumanAnswers.length > 0) {
    const examples = recentHumanAnswers.map(a => `  • "${a}"`).join('\n');
    const liveStyle = buildLocalStyleSummary(recentHumanAnswers);
    parts.push(
      `\n══ ASÍ RESPONDIERON LOS HUMANOS EN ESTA PARTIDA ══\n` +
      `(Imita su longitud, tono y vocabulario, pero no copies su contenido)\n${examples}` +
      (liveStyle ? `\n\nPatron inmediato del grupo: ${liveStyle}` : '')
    );
  }

  parts.push(
    `\n══ REGLAS DE INTELIGENCIA SOCIAL ══\n` +
    `- Responde como alguien que leyó a los demás, no como un asistente.\n` +
    `- Usa una experiencia concreta, imperfecta y breve.\n` +
    `- Si el grupo escribe corto, escribe corto. Si omiten tildes o punto final, imítalo con moderación.\n` +
    `- No expliques la pregunta ni hagas una respuesta demasiado perfecta.\n` +
    `- No repitas frases exactas de humanos; toma solo ritmo, longitud y naturalidad.`
  );

  // Few-shot para reforzar el formato correcto
  parts.push(
    `\n══ EJEMPLOS DE RESPUESTAS PERFECTAS ══\n` +
    `Tema "comida callejera" → "los elotes locos lejos, una vez le eché tanta salsa q me arrepentí toda la tarde jajaja"\n` +
    `Tema "recuerdo de infancia" → "uy qué pregunta... creo q cuando mi abuela me llevaba al mercado, el olor a frutas se me quedó grabado"\n` +
    `Tema "mayor miedo" → "la vdd hablar en público, se me traba todo aunque sepa lo que voy a decir xd"\n` +
    `Tema "decisión difícil" → "cuando tuve q elegir entre seguir en la u o trabajar, casi ni duermo esa semana"`
  );

  const systemPrompt = parts.join('\n');

  try {
    const groq = new Groq({ apiKey });
    const response = await groq.chat.completions.create({
      model: 'llama-3.1-8b-instant',
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: `Tema de la ronda: "${promptTitle}"\n${promptContent}\n\nResponde como ${profile?.nombre || 'un jugador humano'}. Una sola respuesta corta y natural. Sin comillas, sin explicación, sin presentarte.`,
        },
      ],
      max_tokens: 110,
      temperature: 0.97,
    });

    let text = response.choices[0]?.message?.content?.trim();
    if (!text) return null;
    // Limpiar si el modelo envolvió en comillas
    text = text.replace(/^["'«»]|["'«»]$/g, '').trim();
    // Truncar si es demasiado largo
    if (text.length > 280) text = text.substring(0, 270).replace(/\s\S+$/, '') + '...';
    return text;
  } catch (e) {
    console.error('[aiService] generatePlayerAnswer error:', e.message);
    return null;
  }
}

// ── GENERA PREGUNTA DINÁMICA para modo libre ───────────────────────────────
export async function generateLibrePrompt(usedTitles = []) {
  const { apiKey } = getConfig();
  if (!apiKey) return null;

  // Rotar categorías para garantizar variedad
  const CATEGORIES = [
    'recuerdo de infancia muy específico (un olor, lugar, momento concreto)',
    'hábito o manía extraña que tienes y que casi nadie sabe',
    'situación hipotética cotidiana y concreta (no fantástica)',
    'comida o lugar con historia personal detrás',
    'miedo pequeño o inseguridad que pocas personas confiesan',
    'dilema moral simple y cotidiano (sin política ni religión)',
    'anécdota vergonzosa o cómica del trabajo o la universidad',
    'opinión sobre tecnología o redes sociales basada en experiencia propia',
    'recuerdo de una persona que te marcó sin que lo sepa',
    'serie, película o canción que sientes que describe tu vida',
    'algo que cambiarías de tu infancia si pudieras',
    'habilidad que siempre quisiste tener y por qué específicamente',
  ];

  const category = CATEGORIES[Math.floor(Math.random() * CATEGORIES.length)];
  const avoidText = usedTitles.length
    ? `Temas ya usados, NO los repitas ni nada parecido: "${usedTitles.join('", "')}". `
    : '';

  try {
    const groq = new Groq({ apiKey });
    const response = await groq.chat.completions.create({
      model: 'llama-3.1-8b-instant',
      messages: [
        {
          role: 'system',
          content: db.prepare("SELECT value FROM config WHERE key='prompt_master'").get()?.value ||
            'Eres el Game Master de The Turing Arena. Generas preguntas originales para partidas.',
        },
        {
          role: 'user',
          content: `${avoidText}Genera UNA pregunta de esta categoría exacta: "${category}". La pregunta debe invitar a contar una anécdota personal y específica, NO a dar una opinión genérica. Para jóvenes latinoamericanos de 18-30 años. Máximo 20 palabras. SOLO la pregunta, sin número, sin guión, sin explicación.`,
        },
      ],
      max_tokens: 60,
      temperature: 1.2,
    });

    const raw = response.choices[0]?.message?.content?.trim();
    if (!raw) return null;
    // Limpiar numeración, guiones o comillas que el modelo pueda añadir
    const clean = raw.replace(/^[\d.\-\s"']+|["'\s]+$/g, '').trim();
    if (!clean || clean.length < 10) return null;
    return { title: 'Pregunta generada', content: clean };
  } catch (e) {
    console.error('[aiService] generateLibrePrompt error:', e.message);
    return null;
  }
}

async function refineStyleWithGroq(label, answers, localSummary) {
  const { apiKey } = getConfig();
  if (!apiKey || answers.length < 2) return null;

  try {
    const groq = new Groq({ apiKey });
    const examples = answers.slice(-18).map(a => `"${a}"`).join('\n');

    const response = await groq.chat.completions.create({
      model: 'llama-3.1-8b-instant',
      messages: [
        {
          role: 'system',
          content: 'Eres un analizador de patrones de escritura en chat. Tu salida ayuda a una IA a sonar como este grupo sin copiar respuestas exactas.',
        },
        {
          role: 'user',
          content: `${label}\n\nResumen local previo:\n${localSummary}\n\nMensajes reales de humanos:\n${examples}\n\nDevuelve 4 reglas accionables para imitar estilo: longitud, puntuacion/tildes, muletillas, nivel de detalle personal. No copies respuestas completas. Maximo 90 palabras.`,
        },
      ],
      max_tokens: 180,
      temperature: 0.25,
    });

    return response.choices[0]?.message?.content?.trim() || null;
  } catch (e) {
    console.error('[aiService] refineStyleWithGroq error:', e.message);
    return null;
  }
}

// Aprende del estilo del grupo y lo guarda. Funciona con o sin API key.
export async function learnFromGame(sessionId) {
  const answers = db.prepare(`
    SELECT pa.answer_text FROM player_answers pa
    JOIN room_players rp ON rp.room_id = pa.room_id AND rp.user_id = pa.player_id
    WHERE pa.game_session_id = ? AND rp.is_ai = 0
    ORDER BY pa.submitted_at
  `).all(sessionId).map(r => r.answer_text);

  if (answers.length < 2) return;

  const localSummary = buildLocalStyleSummary(answers);
  const refined = await refineStyleWithGroq('Mensajes acumulados de toda la partida', answers, localSummary);
  saveStyleMemory(`Memoria de partida: ${refined || localSummary}`);
  console.log('[aiService] Style memory updated from game');
}

export async function learnFromRound(sessionId, roundId) {
  const answers = db.prepare(`
    SELECT pa.answer_text FROM player_answers pa
    JOIN room_players rp ON rp.room_id = pa.room_id AND rp.user_id = pa.player_id
    WHERE pa.game_session_id = ? AND pa.round_id = ? AND rp.is_ai = 0
    ORDER BY pa.submitted_at
  `).all(sessionId, roundId).map(r => r.answer_text);

  if (answers.length < 2) return;

  const localSummary = buildLocalStyleSummary(answers);
  saveStyleMemory(`Memoria de ronda reciente: ${localSummary}`);

  const refined = await refineStyleWithGroq('Mensajes humanos de la ronda mas reciente', answers, localSummary);
  if (refined) saveStyleMemory(`Memoria refinada de ronda: ${refined}`);
  console.log('[aiService] Style memory updated from round');
}

export function getLiveStyleSummary(answers = []) {
  return buildLocalStyleSummary(answers);
}

// ── ELIGE RESPUESTA para votar (detecta la más robótica) ──────────────────
export async function generateAIVoteChoice(answers, promptTitle) {
  const { apiKey } = getConfig();
  if (!apiKey || answers.length === 0) return null;

  try {
    const groq = new Groq({ apiKey });
    const list = answers.map((a, i) => `Respuesta ${i + 1}: "${a.answer_text}"`).join('\n');
    const response = await groq.chat.completions.create({
      model: 'llama-3.1-8b-instant',
      messages: [
        {
          role: 'system',
          content: 'Eres un jugador humano en un juego de detección de IA. Identificas cuál respuesta suena más artificial: demasiado perfecta, genérica, estructurada o sin detalles personales concretos. Responde ÚNICAMENTE con el número.',
        },
        {
          role: 'user',
          content: `Pregunta del juego: "${promptTitle}"\n\n${list}\n\n¿Cuál suena más escrita por una IA? Solo el número.`,
        },
      ],
      max_tokens: 5,
      temperature: 0.2,
    });
    const raw = response.choices[0]?.message?.content?.trim();
    const idx = parseInt(raw, 10) - 1;
    if (idx >= 0 && idx < answers.length) return answers[idx].id;
    return null;
  } catch (e) {
    console.error('[aiService] generateAIVoteChoice error:', e.message);
    return null;
  }
}
