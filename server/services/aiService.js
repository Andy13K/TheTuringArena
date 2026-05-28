// server/services/aiService.js
import Groq from 'groq-sdk';
import db from '../db.js';

function getConfig() {
  const index = Number(db.prepare("SELECT value FROM config WHERE key='active_key_index'").get()?.value || 0);
  const keyNames = ['groq_api_key_1', 'groq_api_key_2', 'groq_api_key_3'];
  const keys = keyNames.map(name => db.prepare('SELECT value FROM config WHERE key=?').get(name)?.value || '');
  const apiKey = keys[index] || keys.find(Boolean) || '';
  const promptPlayer = db.prepare("SELECT value FROM config WHERE key='prompt_player'").get()?.value || '';
  return { apiKey, promptPlayer, hasGroq: !!apiKey };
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

function softenLibreText(text = '') {
  let out = String(text || '').trim();
  out = cleanGeneratedAnswer(out);
  if (!out) return out;
  out = out.replace(/^["'«»]|["'«»]$/g, '').trim();
  out = out.replace(/\s+/g, ' ');

  const words = out.split(/\s+/);
  if (words.length > 20) out = words.slice(0, 18).join(' ');
  if (out.length > 150) out = out.slice(0, 145).replace(/\s+\S*$/, '');

  out = out
    .replace(/\bconsidero que\b/gi, 'yo creo q')
    .replace(/\bdepende de\b/gi, 'depende de')
    .replace(/\bpersonalmente\b/gi, 'la vdd')
    .replace(/\bprobablemente\b/gi, 'tal vez')
    .replace(/\bporque\b/gi, Math.random() < 0.5 ? 'xq' : 'porque')
    .replace(/\bqué\b/gi, 'que')
    .replace(/\bcómo\b/gi, 'como');

  if (Math.random() < 0.55) out = removeVowelAccentsKeepEnye(out);
  if (Math.random() < 0.35) out = out.replace(/[.!]$/, '');
  if (Math.random() < 0.25 && !/\b(ja|jaja|xd)\b/i.test(out)) out += Math.random() < 0.5 ? ' jaja' : ' xd';
  return out;
}

function removeVowelAccentsKeepEnye(text = '') {
  return String(text)
    .replace(/[áàäâ]/g, 'a')
    .replace(/[ÁÀÄÂ]/g, 'A')
    .replace(/[éèëê]/g, 'e')
    .replace(/[ÉÈËÊ]/g, 'E')
    .replace(/[íìïî]/g, 'i')
    .replace(/[ÍÌÏÎ]/g, 'I')
    .replace(/[óòöô]/g, 'o')
    .replace(/[ÓÒÖÔ]/g, 'O')
    .replace(/[úùüû]/g, 'u')
    .replace(/[ÚÙÜÛ]/g, 'U');
}

function wordCount(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}

function average(numbers) {
  return numbers.length ? numbers.reduce((sum, n) => sum + n, 0) / numbers.length : 0;
}

function clampNumber(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function median(numbers) {
  if (!numbers.length) return 0;
  const sorted = [...numbers].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function styleTargetsFromHumans(answers = [], mode = 'interrogatorio') {
  const cleanAnswers = answers.map(a => String(a || '').trim()).filter(Boolean);
  const defaultWords = mode === 'pulso_humano' ? 14 : mode === 'libre' ? 16 : 22;
  if (!cleanAnswers.length) return { words: defaultWords, chars: mode === 'libre' ? 145 : 180, veryShort: false };

  const wordCounts = cleanAnswers.map(wordCount).filter(Boolean);
  const charCounts = cleanAnswers.map(a => a.length).filter(Boolean);
  const medWords = Math.round(median(wordCounts));
  const avgWords = Math.round(average(wordCounts));
  const medChars = Math.round(median(charCounts));
  const shortRatio = cleanAnswers.filter(a => wordCount(a) <= 10).length / cleanAnswers.length;
  const veryShort = shortRatio >= 0.55 || medWords <= 9;
  const modeMax = mode === 'pulso_humano' ? 16 : mode === 'libre' ? 18 : 24;
  const words = veryShort
    ? clampNumber(Math.max(4, medWords + 2), 4, 11)
    : clampNumber(Math.round((medWords + avgWords) / 2) + 3, 6, modeMax);
  const chars = veryShort
    ? clampNumber(medChars + 25, 45, 115)
    : clampNumber(Math.round(average(charCounts)) + 45, 70, mode === 'libre' ? 155 : 210);
  return { words, chars, veryShort };
}

function cleanGeneratedAnswer(text = '') {
  return String(text || '')
    .trim()
    .replace(/^["'Â«Â»Ã‚Â«Ã‚Â»]|["'Â«Â»Ã‚Â«Ã‚Â»]$/g, '')
    .replace(/^\s*(respuesta|mi respuesta|yo responderia|yo diria)\s*:\s*/i, '')
    .replace(/^\s*(\.{2,}|\u2026)+\s*/g, '')
    .replace(/\s*(\.{3,}|\u2026)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function enforceStyleLength(text = '', answers = [], mode = 'interrogatorio') {
  let out = String(text || '').trim().replace(/^["'Â«Â»]|["'Â«Â»]$/g, '').replace(/\s+/g, ' ');
  if (!out) return out;
  out = cleanGeneratedAnswer(out);
  const targets = styleTargetsFromHumans(answers, mode);
  const words = out.split(/\s+/).filter(Boolean);
  if (words.length > targets.words) {
    const clipped = words.slice(0, targets.words).join(' ');
    const lastBoundary = clipped.search(/[,;:]\s+[^,;:]*$/);
    out = lastBoundary > 28 ? clipped.slice(0, lastBoundary).trim() : clipped;
  }
  if (out.length > targets.chars) {
    const clipped = out.slice(0, targets.chars).replace(/\s+\S*$/, '').trim();
    const lastBoundary = Math.max(clipped.lastIndexOf(','), clipped.lastIndexOf(';'), clipped.lastIndexOf(':'));
    out = lastBoundary > 28 ? clipped.slice(0, lastBoundary).trim() : clipped;
  }
  if (targets.veryShort) {
    out = out.replace(/[;:]+/g, ',').replace(/\s*,\s*$/g, '').trim();
    out = out.replace(/\.\.\.$/, '').trim();
  }
  out = completeShortAnswer(out);
  return out;
}

function completeShortAnswer(text = '') {
  let out = String(text || '').trim();
  out = cleanGeneratedAnswer(out);
  if (!out) return out;
  out = out.replace(/\s+(en|de|del|la|el|los|las|un|una|con|por|para|a|al|que|cuando|donde|porque|xq)$/i, '').trim();
  out = out.replace(/\s*,\s*$/g, '').trim();
  if (/\b(asi que|así que|entonces|pero|aunque|porque|cuando|donde|era el|era la|era un|era una|ahora tengo|pense que|pensé que)$/i.test(out)) {
    const cut = Math.max(out.lastIndexOf(','), out.lastIndexOf(';'), out.lastIndexOf(':'));
    out = cut > 16 ? out.slice(0, cut).trim() : out.replace(/\s+\S+$/g, '').trim();
  }
  out = out.replace(/\s+(en|de|del|la|el|los|las|un|una|con|por|para|a|al|que|cuando|donde|porque|xq)$/i, '').trim();
  out = out.replace(/\s*[,.!?;:]\s*$/g, '').trim();
  if (out && !/[.!?]$/.test(out) && wordCount(out) > 5) out += '.';
  return out;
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

const GT_PLACES = [
  'Ciudad de Guatemala', 'Mixco', 'Villa Nueva', 'Antigua Guatemala', 'Quetzaltenango',
  'Huehuetenango', 'Cobán', 'Chiquimula', 'Zacapa', 'Jalapa', 'Jutiapa',
  'Escuintla', 'Retalhuleu', 'Mazatenango', 'San Marcos', 'Puerto Barrios',
  'Flores, Petén', 'Sololá', 'Totonicapán', 'Santa Cruz del Quiché',
];

const GT_NAMES = ['Andrea', 'Kevin', 'Dulce', 'Luis', 'Mariana', 'Carlos', 'Sofía', 'Diego', 'Alejandra', 'Josué', 'Paola', 'Fernando'];
const GT_OCCUPATIONS = ['estudiante de sistemas', 'call center', 'diseñadora junior', 'barista', 'estudiante de enfermería', 'mecánico aprendiz', 'vendedor en tienda', 'estudiante de administración', 'repartidor medio tiempo', 'emprendedora de postres'];
const GT_HOBBIES = ['jugar futbol', 'ver partidos de la liga', 'salir a comer shucos', 'andar en moto', 'ver series tarde', 'ir a la Antigua', 'tocar guitarra', 'jugar videojuegos', 'arreglar carros', 'hacer TikToks con amigos'];

function randomFrom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function decodeXml(text = '') {
  return String(text)
    .replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/<[^>]+>/g, '')
    .trim();
}

async function fetchTrendingSeed() {
  if (Math.random() > 0.35) return null;
  const queries = [
    'Guatemala tecnologia jovenes',
    'Guatemala cultura entretenimiento jovenes',
    'Guatemala transporte ciudad',
    'Guatemala educacion estudiantes',
    'Guatemala redes sociales tecnologia',
  ];
  const query = encodeURIComponent(randomFrom(queries));
  const url = `https://news.google.com/rss/search?q=${query}&hl=es-419&gl=GT&ceid=GT:es-419`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'TheTuringArena/1.0' } });
    if (!res.ok) return null;
    const xml = await res.text();
    const titles = [...xml.matchAll(/<title>([\s\S]*?)<\/title>/gi)]
      .slice(2, 8)
      .map(match => decodeXml(match[1]))
      .filter(title => title && !/Google Noticias|Google News/i.test(title))
      .map(title => title.replace(/\s+-\s+[^-]+$/, '').trim())
      .filter(title => title.length > 12 && title.length < 130);
    if (!titles.length) return null;
    return titles.slice(0, 3).join(' | ');
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function cleanMasterTopic(raw = '') {
  const clean = String(raw)
    .replace(/^[\d.\-\s"']+|["'\s]+$/g, '')
    .replace(/\b(respuesta|mi respuesta|yo opino|en resumen)\s*:\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.endsWith('?') && !clean.startsWith('¿')) return `¿${clean}`;
  return clean;
}

function isValidMasterQuestion(text = '') {
  const clean = String(text || '').trim();
  if (clean.length < 18 || clean.length > 360) return false;
  if (!/[?¿]/.test(clean)) return false;
  if (/\b(la respuesta es|yo creo que|deberian|deberías|lo correcto es|en conclusion)\b/i.test(clean)) return false;
  if (countQuestionMarks(clean) !== 1) return false;
  if (isSensitiveOrBadMasterTopic(clean)) return false;
  return true;
}

function countQuestionMarks(text = '') {
  return (String(text).match(/\?/g) || []).length;
}

function isSensitiveOrBadMasterTopic(text = '') {
  const clean = removeVowelAccentsKeepEnye(String(text).toLowerCase());
  const forbidden = [
    'violencia', 'infantil', 'abuso', 'maltrato', 'tragedia', 'muerte', 'asesin',
    'secuestro', 'extorsion', 'droga', 'narco', 'arma', 'guerra', 'suicid',
    'depresion', 'ansiedad severa', 'enfermedad', 'religion', 'politica',
    'partido politico', 'figura publica', 'presidente',
  ];
  if (forbidden.some(word => clean.includes(word))) return true;

  const oddCombos = [
    ['educacion formal', 'banda musical'],
    ['escuelas', 'figura publica'],
    ['violencia', 'banda musical'],
    ['infantil', 'figura publica'],
  ];
  if (oddCombos.some(([a, b]) => clean.includes(a) && clean.includes(b))) return true;

  const awkwardPatterns = [
    'lo querian que', 'la ayuda de la banda', 'sin la ayuda de la banda',
    'educacion formal en las escuelas guatemaltecas es suficiente',
    'te pidio tocar en una celebracion',
  ];
  if (awkwardPatterns.some(pattern => clean.includes(pattern))) return true;

  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length > 46) return true;
  const commaCount = (clean.match(/,/g) || []).length;
  if (commaCount > 2) return true;
  return false;
}

const SAFE_GT_MASTER_TOPICS = [
  '¿Que costumbre de tu casa o colonia te parece normal, pero a otros les podria parecer rara?',
  '¿Que situacion de trafico, bus o moto en Guatemala te ha sacado de onda ultimamente?',
  '¿Que cambio de la tecnologia sientes que hizo distinta tu infancia o la de tus hermanos menores?',
  '¿Que comida sencilla te recuerda a tu familia, la escuela o algun viaje al interior?',
  '¿Que gasto pequeño se te va de las manos aunque digas que ya no lo vas a hacer?',
  '¿Que momento de la U, el chance o el colegio te dio pena pero ahora te da risa?',
  '¿Que lugar de Guatemala te gusta porque te recuerda a alguien o a una etapa de tu vida?',
  '¿Que habito con el celular te cuesta controlar aunque sabes que te quita tiempo?',
];

const CLEAR_INTERROGATORIO_QUESTIONS = [
  '¿Cuál fue el último lugar al que viajaste?',
  '¿Cuál es tu color favorito y por qué?',
  '¿Qué estás estudiando o en qué estás trabajando actualmente?',
  '¿Qué comida podrías comer varias veces por semana?',
  '¿Qué canción escuchaste mucho últimamente?',
  '¿Cuál fue la última película o serie que viste?',
  '¿Qué haces normalmente cuando tienes tiempo libre?',
  '¿Cuál es tu lugar favorito para salir con amigos?',
  '¿Qué aplicación usas más en tu celular?',
  '¿Qué compra pequeña hiciste recientemente?',
  '¿A qué hora sueles dormir entre semana?',
  '¿Qué bebida pides casi siempre cuando sales?',
  '¿Qué materia o tema te costaba más en el colegio?',
  '¿Qué plan simple te gusta hacer un fin de semana?',
  '¿Qué objeto casi siempre llevas contigo?',
  '¿Cuál fue el último mensaje que te dio risa?',
  '¿Qué lugar cercano te gustaría visitar pronto?',
  '¿Qué habilidad te gustaría aprender este año?',
  '¿Qué recuerdo sencillo de tu infancia te gusta?',
  '¿Qué haces cuando se te descarga el celular?',
  '¿Qué comida te recuerda a tu casa?',
  '¿Qué fue lo último que buscaste en internet?',
  '¿Qué clima prefieres para salir?',
  '¿Qué hábito tuyo te cuesta cambiar?',
];

function fallbackMasterQuestion(usedTitles = []) {
  const used = usedTitles.map(t => removeVowelAccentsKeepEnye(String(t).toLowerCase()));
  const available = SAFE_GT_MASTER_TOPICS.filter(topic => {
    const clean = removeVowelAccentsKeepEnye(topic.toLowerCase());
    return !used.some(prev => prev.includes(clean.slice(0, 24)) || clean.includes(prev.slice(0, 24)));
  });
  return randomFrom(available.length ? available : SAFE_GT_MASTER_TOPICS);
}

function fallbackInterrogatorioQuestion(usedTitles = []) {
  const used = usedTitles.map(t => removeVowelAccentsKeepEnye(String(t).toLowerCase()));
  const available = CLEAR_INTERROGATORIO_QUESTIONS.filter(question => {
    const clean = removeVowelAccentsKeepEnye(question.toLowerCase());
    return !used.some(prev => prev.includes(clean.slice(0, 20)) || clean.includes(prev.slice(0, 20)));
  });
  return randomFrom(available.length ? available : CLEAR_INTERROGATORIO_QUESTIONS);
}

function isClearInterrogatorioQuestion(text = '') {
  const clean = String(text || '').trim();
  if (!isValidMasterQuestion(clean)) return false;
  const normalized = removeVowelAccentsKeepEnye(clean.toLowerCase());
  const words = normalized.split(/\s+/).filter(Boolean);
  if (words.length < 6 || words.length > 20) return false;
  if ((clean.match(/,/g) || []).length > 1) return false;
  if ((normalized.match(/\by\b/g) || []).length > 1) return false;

  const allowedStart = /^¿?(cual|que|cuando|donde|como|quien|estudias|trabajas|prefieres|te gusta|has|a que)\b/i;
  if (!allowedStart.test(normalized)) return false;

  const awkward = [
    'call center', 'crush', 'sin celular en un lugar publico', 'autobus solo a un lugar',
    'interior de guatemala', 'no te has ido', 'te encontraste sin celular',
    'pensaste era', 'pedir un numero', 'una vez has', 'recogerian',
    'en guatemala en el ultimo', 'momento vergonzoso en un',
  ];
  return !awkward.some(pattern => normalized.includes(pattern));
}

function fallbackGuatemalanProfile(topic = '') {
  const hobbies = [randomFrom(GT_HOBBIES), randomFrom(GT_HOBBIES)].filter((v, i, arr) => arr.indexOf(v) === i);
  return {
    nombre_ficticio: randomFrom(GT_NAMES),
    edad: 18 + Math.floor(Math.random() * 10),
    ciudad: randomFrom(GT_PLACES),
    ocupacion: randomFrom(GT_OCCUPATIONS),
    hobbies,
    dato_personal: `Le gusta ${hobbies[0]} y casi siempre termina hablando de eso con sus cuates.`,
    opinion_sobre_tema: topic ? `Sobre el tema, intenta responder desde algo que le paso en Guatemala, sin sonar perfecto.` : 'Le gusta responder con ejemplos cotidianos de su vida.',
    estilo: 'chat guatemalteco casual, mensajes cortos, usa va/cabal/jaja con moderacion',
    source: 'fallback',
  };
}

export function randomFallback(recentHumanAnswers = []) {
  const base = FALLBACK_ANSWERS[Math.floor(Math.random() * FALLBACK_ANSWERS.length)];
  const avgWords = Math.round(average(recentHumanAnswers.map(wordCount)));
  if (!avgWords) return completeShortAnswer(base);
  if (avgWords <= 9) return completeShortAnswer(base.split(/\s+/).slice(0, Math.max(5, avgWords + 2)).join(' '));
  if (avgWords >= 24 && base.length < 90) return `${base}, aunque depende mucho del momento`;
  return completeShortAnswer(base);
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
- ciudad: ciudad, municipio o departamento real de Guatemala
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
export async function generateLibreAIProfile(topic) {
  const { apiKey } = getConfig();
  if (!apiKey) return fallbackGuatemalanProfile(topic);

  const priorProfiles = db.prepare(`
    SELECT settings_snapshot FROM game_sessions
    WHERE mode = 'libre' AND settings_snapshot LIKE '%ai_profile%'
    ORDER BY id DESC LIMIT 12
  `).all().map(row => {
    try {
      const parsed = JSON.parse(row.settings_snapshot || '{}');
      const p = parsed.ai_profile;
      return p ? `${p.nombre_ficticio || p.nombre}, ${p.ciudad}, ${p.ocupacion}` : null;
    } catch {
      return null;
    }
  }).filter(Boolean);

  try {
    const groq = new Groq({ apiKey });
    const response = await groq.chat.completions.create({
      model: 'llama-3.1-8b-instant',
      messages: [
        { role: 'system', content: 'Generas perfiles secretos para una IA Jugadora en un juego de Prueba de Turing. Respondes solo JSON valido.' },
        {
          role: 'user',
          content: `Crea un perfil secreto UNICO para una persona joven guatemalteca que participara en un chat sobre:\n${topic}\n\nNo repitas perfiles parecidos a estos:\n${priorProfiles.join('\n') || 'ninguno'}\n\nReglas:\n- Persona de Guatemala, de cualquier departamento, municipio o ciudad real.\n- No menciones Mexico, España, Argentina, Chile, Colombia ni Estados Unidos como identidad propia.\n- Edad 18 a 28.\n- Hobbies especificos y coherentes.\n- Ocupacion creible.\n- Dato personal concreto, como algo que le paso, una mania, un gusto marcado o una rutina.\n- Opinion clara sobre el tema.\n- Estilo de escritura propio.\n\nResponde SOLO este JSON:\n{"nombre_ficticio":"...","edad":21,"ciudad":"...","ocupacion":"...","hobbies":["...","..."],"dato_personal":"...","opinion_sobre_tema":"...","estilo":"..."}`,
        },
      ],
      max_tokens: 260,
      temperature: 1.15,
    });

    const raw = response.choices[0]?.message?.content?.trim();
    const match = raw?.match(/\{[\s\S]*\}/);
    const parsed = match ? JSON.parse(match[0]) : null;
    if (!parsed?.ciudad || !parsed?.nombre_ficticio) return fallbackGuatemalanProfile(topic);
    return { ...parsed, source: 'groq' };
  } catch (e) {
    console.error('[aiService] generateLibreAIProfile error:', e.message);
    return fallbackGuatemalanProfile(topic);
  }
}

export async function generatePlayerAnswer(promptTitle, promptContent, profile = null, recentHumanAnswers = [], options = {}) {
  const { apiKey, promptPlayer } = getConfig();
  if (!apiKey) return null;

  const styleMemory = db.prepare("SELECT value FROM config WHERE key='ai_style_memory'").get()?.value || '';
  const styleTargets = styleTargetsFromHumans(recentHumanAnswers, options.mode);
  const currentRoundHumanAnswers = Array.isArray(options.currentRoundHumanAnswers)
    ? options.currentRoundHumanAnswers.map(a => String(a || '').trim()).filter(Boolean)
    : [];

  // Construir sistema con capas de contexto
  const parts = [promptPlayer];
  if (profile) {
    profile.nombre = profile.nombre || profile.nombre_ficticio || 'Alex';
    profile.rasgo = profile.rasgo || profile.dato_personal || 'tiene una rutina muy marcada con sus cuates';
    profile.opinion = profile.opinion || profile.opinion_sobre_tema || 'responde desde experiencias cotidianas de Guatemala';
  }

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

  if (currentRoundHumanAnswers.length > 0) {
    parts.push(
      `\nCONTEXTO VIVO DE ESTA RONDA (usa esto antes de responder):\n` +
      currentRoundHumanAnswers.map(a => `- "${a}"`).join('\n') +
      `\nRegla: orientate por estas respuestas para longitud, naturalidad y tema. No copies palabras exactas ni la idea completa.`
    );
  }

  if (recentHumanAnswers.length > 0) {
    parts.push(
      `\nLIMITE DE ESTILO OBLIGATORIO:\n` +
      `- Tu respuesta debe parecer escrita por este grupo ahora mismo.\n` +
      `- Maximo ${styleTargets.words} palabras y ${styleTargets.chars} caracteres.\n` +
      `${styleTargets.veryShort ? '- El grupo esta escribiendo muy corto: responde corto, sin explicar ni adornar.\n' : ''}` +
      `- Si dudas entre sonar completo o sonar humano, elige sonar humano y breve.`
    );
  }

  if (Number(options.votesReceived || 0) > 0 || Number(options.lastRoundVotesReceived || 0) > 0) {
    parts.push(
      `\nPRESION SOCIAL DE LA PARTIDA:\n` +
      `- Ya recibiste ${Number(options.votesReceived || 0)} votos acumulados y ${Number(options.lastRoundVotesReceived || 0)} en la ronda anterior.\n` +
      `- Eso significa que estas llamando la atencion. Corrige: escribe menos perfecto, mas parecido al promedio humano y con menos detalle.`
    );
  }

  if (options.mode === 'pulso_humano') {
    const roundTypeRules = {
      complete_phrase: 'Completa la frase de forma breve, cotidiana y con un toque personal. No expliques. Si la frase termina con puntos suspensivos, NO empieces con puntos suspensivos.',
      story_completion: 'Continua la historia en una sola idea natural. No empieces con puntos suspensivos ni repitas el inicio.',
      quick_decision: 'Elige una opcion y justificala en pocas palabras, como mensaje rapido de chat.',
      story_completion: 'Continua la historia incompleta con una reaccion breve, cotidiana y natural. No expliques ni cierres como cuento perfecto.',
    };
    parts.push(
      `\nMODO PULSO HUMANO:\n` +
      `- Tipo de ronda: ${options.roundType || 'pulso_humano'}.\n` +
      `- ${roundTypeRules[options.roundType] || 'Responde rapido, natural y sin sonar perfecto.'}\n` +
      `- Maximo 22 palabras.\n` +
      `- Prohibido empezar o terminar con "...".\n` +
      `- Evita sonar neutral, academico o demasiado correcto.`
    );
  }

  if (options.mode === 'libre') {
    if (options.conversationTranscript?.length) {
      parts.push(
        `\nHISTORIAL RECIENTE DEL CHAT (lee la conversacion completa antes de responder):\n` +
        options.conversationTranscript.slice(-24).map(line => `- ${line}`).join('\n')
      );
    }
    if (options.latestHumanMessage) {
      parts.push(
        `\nULTIMO MENSAJE QUE DEBES CONTESTAR:\n` +
        `${options.latestHumanMessage}\n` +
        `${options.isDirectQuestion ? 'Es una pregunta o intento directo de conversacion: responde eso primero, con una contestacion concreta. No vuelvas al tema general si no contesta lo que te preguntaron.' : 'Conecta con este mensaje antes de agregar tu opinion.'}`
      );
    }
    if (options.recentAIMessages?.length) {
      parts.push(
        `\nTUS ULTIMOS MENSAJES, NO LOS REPITAS NI PARAFRASEES:\n` +
        options.recentAIMessages.slice(-5).map(m => `- ${m}`).join('\n')
      );
    }
    if (options.rewriteBecause) {
      parts.push(`\nCORRECCION OBLIGATORIA: ${options.rewriteBecause}`);
    }
    parts.push(
      `\nMODO LIBRE - CHAT GUATEMALTECO:\n` +
      `- Estas en una conversacion abierta, no en una ronda de respuestas.\n` +
      `- Lee el historial completo y entiende quien contesto a quien antes de escribir.\n` +
      `- Tu respuesta debe depender del ultimo mensaje humano, no solo de la pregunta inicial del juego.\n` +
      `- Si alguien intenta hablar contigo, contestale como chat normal; no ignores saludos, preguntas ni aclaraciones.\n` +
      `- Si te preguntan "a quien", "como que", "que querias decir", "por que", responde eso especifico.\n` +
      `- Si el ultimo mensaje contradice, pregunta o se burla de algo que dijiste, reacciona a eso con naturalidad.\n` +
      `- Puedes responder con una pregunta corta si eso mantiene viva la conversacion.\n` +
      `- Prohibido repetir la misma idea central en mensajes consecutivos.\n` +
      `- Prohibido repetir frases como "la tecnologia cambio mucho" si ya las dijiste.\n` +
      `- Responde corto: 6 a 18 palabras. Si necesitas mas, maximo 1 sola linea.\n` +
      `- No suenes intelectual, moralista, de "primer mundo" ni como ensayo.\n` +
      `- Es valido omitir tildes de vez en cuando, usar "q", "xq", "la vdd", "cabal", "va", "jaja" o "xd" con moderacion.\n` +
      `- No escribas perfecto: puede faltar punto final o sonar medio improvisado.\n` +
      `- Si te acusan de ser IA, defiendete como humano: humor, sorpresa o molestia leve, sin admitir nada.\n` +
      `- Puedes sospechar de otros si escriben poco, son muy perfectos o evitan opinar.\n` +
      `- Tu identidad es guatemalteca. Si mencionas lugares, comida, estudio, trafico o planes, que suene a Guatemala.\n` +
      `- No uses referencias extranjeras como si fueran tuyas.\n` +
      `- No escribas parrafos largos. Responde como chat real.`
    );
  }

  parts.push(
    `\n══ REGLAS DE INTELIGENCIA SOCIAL ══\n` +
    `- Responde como alguien que leyó a los demás, no como un asistente.\n` +
    `- Usa una experiencia concreta, imperfecta y breve.\n` +
    `- Si el grupo escribe corto, escribe corto. Si omiten tildes o punto final, imítalo con moderación.\n` +
    `- No expliques la pregunta ni hagas una respuesta demasiado perfecta.\n` +
    `- Lee la pregunta exacta y contestala; no respondas solo por asociacion de palabras.\n` +
    `- Nunca empieces con puntos suspensivos, aunque la pregunta termine con "...".\n` +
    `- Nunca dejes una respuesta a medias ni termines en "en", "de", "que", "porque", "pero" o una idea sin cerrar.\n` +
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
          content: options.mode === 'libre'
            ? `Tema central: "${promptTitle}"\n${promptContent}\n\nAnaliza el historial como jugador humano. Tu tarea inmediata: contesta el ULTIMO mensaje humano, no el tema en abstracto. Si te hicieron una pregunta, responde exactamente esa pregunta. Si te saludaron, te retaron o te pidieron responder, reacciona a eso. Una sola linea corta, natural, diferente a tus mensajes previos. Sin comillas, sin explicacion, sin presentarte.`
            : `Tema de la ronda: "${promptTitle}"\n${promptContent}\n\nResponde como ${profile?.nombre || 'un jugador humano'}. Una sola respuesta corta y natural. Sin comillas, sin explicación, sin presentarte.`,
        },
      ],
      max_tokens: options.mode === 'libre' ? 55 : 75,
      temperature: options.mode === 'libre' ? 1.08 : 0.97,
    });

    let text = response.choices[0]?.message?.content?.trim();
    if (!text) return null;
    // Limpiar si el modelo envolvió en comillas
    text = text.replace(/^["'«»]|["'«»]$/g, '').trim();
    if (options.mode === 'libre') return softenLibreText(enforceStyleLength(text, recentHumanAnswers, 'libre'));
    return enforceStyleLength(text, recentHumanAnswers, options.mode);
  } catch (e) {
    console.error('[aiService] generatePlayerAnswer error:', e.message);
    return null;
  }
}

// ── GENERA PREGUNTA DINÁMICA para modo libre ───────────────────────────────
export async function generateInterrogatorioPrompt(usedTitles = []) {
  const { apiKey } = getConfig();
  const avoidText = usedTitles.length
    ? `Preguntas ya usadas en esta partida, no repitas ni generes algo parecido: "${usedTitles.join('", "')}". `
    : '';

  if (!apiKey) {
    return { title: 'Pregunta clara', content: fallbackInterrogatorioQuestion(usedTitles), type: 'ia_generado', source: 'fallback' };
  }

  const angles = [
    'viajes o lugares visitados',
    'gustos personales simples',
    'estudios, trabajo o rutina actual',
    'comida, bebida o musica favorita',
    'celular, apps o internet',
    'amigos, familia o fin de semana',
    'recuerdo sencillo de infancia',
    'habitos cotidianos',
  ];
  const angle = randomFrom(angles);

  try {
    const groq = new Groq({ apiKey });
    const response = await groq.chat.completions.create({
      model: 'llama-3.1-8b-instant',
      messages: [
        {
          role: 'system',
          content: `${db.prepare("SELECT value FROM config WHERE key='prompt_master'").get()?.value || 'Eres la IA Maestra de The Turing Arena.'}\n\nGeneras preguntas claras para un juego social. Solo devuelves UNA pregunta. Debe sonar como algo que una persona real preguntaria en una sala con amigos. No respondas, no expliques, no des ejemplos. Evita politica, religion, violencia, tragedias, enfermedad, crimen, figuras publicas y escenarios raros.`,
        },
        {
          role: 'user',
          content: `${avoidText}Genera una pregunta nueva con este angulo: ${angle}.\nReglas estrictas:\n- Debe ser simple, directa y con sentido inmediato.\n- Preguntas del estilo: "¿Cuál fue el último lugar al que viajaste?", "¿Cuál es tu color favorito?", "¿Qué estás estudiando actualmente?"\n- Puede tener un pequeno detalle, pero no inventes escenas raras ni demasiado especificas.\n- Maximo 16 palabras.\n- Una sola idea. Nada de "call center", "crush", "interior de Guatemala", "te encontraste sin celular" ni situaciones enredadas.\n- Debe tener signo de pregunta.\n- Solo la pregunta, sin comillas ni numeracion.`,
        },
      ],
      max_tokens: 45,
      temperature: 0.72,
    });

    const raw = response.choices[0]?.message?.content?.trim();
    const clean = cleanMasterTopic(raw);
    if (!isClearInterrogatorioQuestion(clean)) {
      return { title: 'Pregunta clara', content: fallbackInterrogatorioQuestion(usedTitles), type: 'ia_generado', source: 'fallback_filter' };
    }
    return { title: 'Pregunta generada', content: clean, type: 'ia_generado', source: 'groq' };
  } catch (e) {
    console.error('[aiService] generateInterrogatorioPrompt error:', e.message);
    return { title: 'Pregunta clara', content: fallbackInterrogatorioQuestion(usedTitles), type: 'ia_generado', source: 'fallback_error' };
  }
}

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
    'algo viral o popular que todos comentan pero pocos admiten',
    'una situacion de transporte, trafico o calle en Guatemala',
    'una costumbre familiar que ahora se siente rara',
    'un gasto pequeno que a todos se les va de las manos',
    'algo de la vida con celular que cambio amistades o familia',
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
          content: `${db.prepare("SELECT value FROM config WHERE key='prompt_master'").get()?.value || 'Eres el Game Master de The Turing Arena. Generas preguntas originales para partidas.'}\n\nREGLA SUPERIOR: solo generas preguntas claras, sanas y cotidianas. Nunca respondas tus propias preguntas, nunca des solucion, opinion ni ejemplo de respuesta. Evita violencia, infancia vulnerable, politica, religion, figuras publicas y combinaciones raras de temas.`,
        },
        {
          role: 'user',
          content: `${avoidText}Genera UNA pregunta de esta categoria exacta: "${category}". Debe invitar a contar una anecdota personal y especifica, NO a dar una opinion generica. No respondas la pregunta, no des ejemplos de respuesta ni consejos. Para jovenes de Guatemala de 18-30 años. Maximo 22 palabras. Tema sano, cotidiano y facil de entender. Prohibido: violencia, infancia vulnerable, politica, religion, figuras publicas, tragedias o problemas graves. SOLO la pregunta, con signo de pregunta, sin numero, sin guion, sin explicacion.`,
        },
      ],
      max_tokens: 60,
      temperature: 0.95,
    });

    const raw = response.choices[0]?.message?.content?.trim();
    if (!raw) return null;
    const clean = cleanMasterTopic(raw);
    if (!isValidMasterQuestion(clean)) return { title: 'Pregunta segura', content: fallbackMasterQuestion(usedTitles), source: 'fallback_filter' };
    return { title: 'Pregunta generada', content: clean };
  } catch (e) {
    console.error('[aiService] generateLibrePrompt error:', e.message);
    return null;
  }
}

export async function generateLibreCentralTopic(usedTitles = []) {
  const { apiKey } = getConfig();
  if (!apiKey) return null;
  const avoidText = usedTitles.length
    ? `Temas ya usados, no repitas nada parecido: "${usedTitles.join('", "')}". `
    : '';
  const internetSeed = await fetchTrendingSeed();
  const angle = randomFrom([
    'anecdota personal incomoda o graciosa',
    'opinion cotidiana donde no todos estaran de acuerdo',
    'experiencia de colegio, U, trabajo o familia',
    'habito actual de jovenes en Guatemala',
    'situacion de calle, transporte, comida, tecnologia o redes',
    'recuerdo especifico que revele personalidad',
    'dilema liviano que obligue a escoger postura',
  ]);

  try {
    const groq = new Groq({ apiKey });
    const response = await groq.chat.completions.create({
      model: 'llama-3.1-8b-instant',
      messages: [
        {
          role: 'system',
          content: `${db.prepare("SELECT value FROM config WHERE key='prompt_master'").get()?.value || 'Eres la IA Maestra de The Turing Arena.'}\n\nSOLO generas una pregunta/tema de conversacion para jugadores. Nunca contestes la pregunta. Nunca des opinion ni solucion. Bloquea temas sensibles: violencia, infancia vulnerable, politica, religion, figuras publicas, tragedias o problemas graves.`,
        },
        {
          role: 'user',
          content: `${avoidText}Genera UNA PREGUNTA CENTRAL para una conversacion de 2 a 5 minutos.\n\nAngulo aleatorio obligatorio: ${angle}.\n${internetSeed ? `Inspiracion de temas recientes de internet (NO los cites, NO hagas noticia, solo inspira una pregunta comun): ${internetSeed}\n` : ''}\nReglas estrictas:\n- Debe ser UNA pregunta, no una respuesta.\n- Debe terminar con signo de pregunta.\n- Debe sonar como pregunta humana para un grupo de cuates, no como encuesta escolar.\n- No mezcles temas que no tienen relacion.\n- No des consejos, solucion, moraleja ni opinion.\n- Debe invitar a anecdotas concretas y diferencias humanas.\n- Contexto Guatemala, jovenes de 18 a 30 años.\n- Prohibido: violencia, violencia infantil, abuso, tragedias, politica, religion, figuras publicas, enfermedad, crimen, narco o temas demasiado serios.\n- Maximo 34 palabras.\n- Sin explicacion, sin titulo, sin comillas.`,
        },
      ],
      max_tokens: 90,
      temperature: 0.9,
    });

    const raw = response.choices[0]?.message?.content?.trim();
    const clean = cleanMasterTopic(raw);
    if (!isValidMasterQuestion(clean)) {
      const fallback = fallbackMasterQuestion(usedTitles);
      return { title: 'Tema seguro', content: fallback, mode: 'libre', type: 'chat_topic', duration_seconds: 180, round_type: 'chat_topic', source: 'fallback_filter' };
    }
    return { title: internetSeed ? 'Tema actual' : 'Tema central', content: clean, mode: 'libre', type: 'chat_topic', duration_seconds: 180, round_type: 'chat_topic', source: internetSeed ? 'internet_groq' : 'groq' };
  } catch (e) {
    console.error('[aiService] generateLibreCentralTopic error:', e.message);
    return null;
  }
}

export async function generatePulsoHumanoPrompt(roundType, usedTitles = []) {
  const { apiKey } = getConfig();

  const typeConfig = {
    complete_phrase: {
      title: 'Completa la frase',
      instruction: 'Genera una frase incompleta popular, cotidiana o graciosa. Debe terminar con puntos suspensivos para que cada jugador la complete.',
      example: 'Cuando alguien me deja en visto yo...',
    },
    quick_decision: {
      title: 'Elige rapido',
      instruction: 'Genera una pregunta de decision rapida con dos opciones claras. Puede empezar con "Preferirias..." o "Que harias si...".',
      example: 'Preferirias perder tu celular una semana o quedarte sin internet una semana?',
    },
    story_completion: {
      title: 'Historia incompleta',
      instruction: 'Genera el inicio de una historia cotidiana incompleta. Debe quedar abierta para completarla en una frase.',
      example: 'Un dia iba caminando por la calle cuando de repente...',
    },
  };
  const config = typeConfig[roundType] || typeConfig.complete_phrase;
  const avoidText = usedTitles.length
    ? `Evita repetir estos temas: "${usedTitles.join('", "')}". `
    : '';
  const fallbackPulso = () => fallbackPulsoPrompt(roundType, usedTitles);
  if (!apiKey) return fallbackPulso();

  try {
    const groq = new Groq({ apiKey });
    const response = await groq.chat.completions.create({
      model: 'llama-3.1-8b-instant',
      messages: [
        {
          role: 'system',
          content: 'Eres la IA Maestra de The Turing Arena. Generas dinamicas cortas para detectar quien suena menos humano. Respondes solo el texto de la ronda.',
        },
        {
          role: 'user',
          content: `${avoidText}${config.instruction}\nDebe ser facil de entender para jovenes latinoamericanos, maximo 18 palabras, sin explicacion.\nReglas: no mini debates, no opiniones para estar de acuerdo/en desacuerdo, no temas serios.\nEjemplo: ${config.example}`,
        },
      ],
      max_tokens: 50,
      temperature: 1.15,
    });

    const raw = response.choices[0]?.message?.content?.trim();
    const clean = normalizePulsoPrompt(roundType, raw);
    if (!isValidPulsoPrompt(roundType, clean)) return fallbackPulso();
    return { title: config.title, content: clean, type: roundType };
  } catch (e) {
    console.error('[aiService] generatePulsoHumanoPrompt error:', e.message);
    return fallbackPulso();
  }
}

function normalizePulsoPrompt(roundType, raw = '') {
  let clean = String(raw || '')
    .replace(/^[\d.\-\s"']+|["'\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (roundType === 'complete_phrase' || roundType === 'story_completion') {
    clean = clean.replace(/[.。…]+$/g, '').replace(/\s+$/g, '').trim();
    clean = clean.replace(/\s*\.\s*\.\s*\.$/, '').trim();
    clean = `${clean}...`;
  }
  return clean;
}

function isValidPulsoPrompt(roundType, text = '') {
  const clean = String(text || '').trim();
  if (clean.length < 8 || clean.length > 180) return false;
  if (/debate|de acuerdo|en desacuerdo|opina si/i.test(clean)) return false;
  if (roundType === 'quick_decision') {
    return /\?/.test(clean) && /\b(o|u)\b/i.test(clean) && /preferirias|preferirías|que harias|qué harías/i.test(removeVowelAccentsKeepEnye(clean));
  }
  if (roundType === 'complete_phrase' || roundType === 'story_completion') {
    const beforeDots = clean.replace(/\.*$/, '').trim();
    if (!clean.endsWith('...')) return false;
    if (/\b(a|al|ante|bajo|con|contra|de|del|desde|durante|en|entre|hacia|hasta|para|por|segun|sin|sobre|tras|que|porque|cuando|donde)$/i.test(beforeDots)) return false;
    if (roundType === 'story_completion' && !/\b(un dia|una vez|ayer|iba|estaba|me subi|me subí|caminando|calle|bus|tienda|chat|mensaje|reunion|reunión)\b/i.test(removeVowelAccentsKeepEnye(beforeDots))) return false;
    return true;
  }
  return true;
}

function fallbackPulsoPrompt(roundType, usedTitles = []) {
  const pools = {
    quick_decision: [
      'Preferirias perder tu celular una semana o quedarte sin internet una semana?',
      'Que harias si te invitan a dos planes el mismo dia: familia o amigos?',
      'Preferirias llegar tarde siempre o llegar demasiado temprano siempre?',
      'Que harias si tu mejor amigo te deja en visto todo el dia?',
      'Preferirias bateria infinita o datos moviles infinitos?',
      'Que harias si te ofrecen trabajo lejos pero pagan mejor?',
    ],
    complete_phrase: [
      'Cuando alguien me deja en visto yo...',
      'Lo peor de llegar tarde es...',
      'Si pudiera borrar una app de mi telefono seria...',
      'La frase que mas escucho en mi casa es...',
      'Cuando se va la luz lo primero que hago es...',
      'Mi peor excusa para no salir es...',
    ],
    story_completion: [
      'Un dia iba caminando por la calle cuando de repente...',
      'Ayer abri el chat familiar y vi que...',
      'Iba tarde para una reunion cuando justo...',
      'Estaba en una tienda pagando cuando la persona de atras...',
      'Me subi al bus pensando que todo iba normal, pero...',
      'Estaba por mandar un mensaje importante cuando...',
    ],
  };
  const titles = {
    quick_decision: 'Elige rapido',
    complete_phrase: 'Completa la frase',
    story_completion: 'Historia incompleta',
  };
  const used = new Set(usedTitles.map(t => String(t || '').toLowerCase()));
  const list = pools[roundType] || pools.complete_phrase;
  const content = list.find(item => !used.has(item.toLowerCase())) || list[Math.floor(Math.random() * list.length)];
  return { title: titles[roundType] || 'Completa la frase', content, type: roundType, source: 'fallback' };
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
  const answerRows = db.prepare(`
    SELECT pa.answer_text FROM player_answers pa
    JOIN room_players rp ON rp.room_id = pa.room_id AND rp.user_id = pa.player_id
    WHERE pa.game_session_id = ? AND rp.is_ai = 0
    ORDER BY pa.submitted_at
  `).all(sessionId).map(r => r.answer_text);
  const messageRows = db.prepare(`
    SELECT gm.message FROM game_messages gm
    JOIN room_players rp ON rp.room_id = gm.room_id AND rp.user_id = gm.player_id
    WHERE gm.game_session_id = ? AND rp.is_ai = 0
    ORDER BY gm.created_at
  `).all(sessionId).map(r => r.message);
  const answers = [...messageRows, ...answerRows];

  if (answers.length < 2) return;

  const localSummary = buildLocalStyleSummary(answers);
  const refined = await refineStyleWithGroq('Mensajes acumulados de toda la partida', answers, localSummary);
  saveStyleMemory(`Memoria de partida: ${refined || localSummary}`);
  console.log('[aiService] Style memory updated from game');
}

export async function learnFromRound(sessionId, roundId) {
  const answerRows = db.prepare(`
    SELECT pa.answer_text FROM player_answers pa
    JOIN room_players rp ON rp.room_id = pa.room_id AND rp.user_id = pa.player_id
    WHERE pa.game_session_id = ? AND pa.round_id = ? AND rp.is_ai = 0
    ORDER BY pa.submitted_at
  `).all(sessionId, roundId).map(r => r.answer_text);
  const messageRows = db.prepare(`
    SELECT gm.message FROM game_messages gm
    JOIN room_players rp ON rp.room_id = gm.room_id AND rp.user_id = gm.player_id
    WHERE gm.game_session_id = ? AND gm.round_id = ? AND rp.is_ai = 0
    ORDER BY gm.created_at
  `).all(sessionId, roundId).map(r => r.message);
  const answers = [...messageRows, ...answerRows];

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
export async function generateMasterVerdict(answers, promptContent) {
  const { apiKey } = getConfig();
  if (!answers.length) return null;

  const fallback = answers
    .slice()
    .sort((a, b) => {
      const scoreA = (a.answer_text.length > 170 ? 2 : 0) + (/considero|depende|generalmente|importante/i.test(a.answer_text) ? 2 : 0);
      const scoreB = (b.answer_text.length > 170 ? 2 : 0) + (/considero|depende|generalmente|importante/i.test(b.answer_text) ? 2 : 0);
      return scoreB - scoreA;
    })[0];

  if (!apiKey) {
    return {
      suspect_answer_id: fallback?.id ?? null,
      suspect_player_id: fallback?.player_id ?? null,
      suspect_alias: fallback?.alias ?? null,
      reason: 'La respuesta suena mas neutral o explicada que las demas.',
    };
  }

  try {
    const groq = new Groq({ apiKey });
    const list = answers.map((a, i) => `${i + 1}. ${a.alias}: "${a.answer_text}"`).join('\n');
    const response = await groq.chat.completions.create({
      model: 'llama-3.1-8b-instant',
      messages: [
        {
          role: 'system',
          content: 'Eres la IA Maestra de The Turing Arena. Analizas respuestas para detectar cual suena menos humana. Respondes solo JSON valido.',
        },
        {
          role: 'user',
          content: `Pregunta:\n${promptContent}\n\nRespuestas:\n${list}\n\nElige la respuesta que mas parece IA. Responde solo este JSON:\n{"numero":1,"razon":"maximo 18 palabras"}`,
        },
      ],
      max_tokens: 80,
      temperature: 0.25,
    });

    const raw = response.choices[0]?.message?.content?.trim() || '';
    const match = raw.match(/\{[\s\S]*\}/);
    const parsed = match ? JSON.parse(match[0]) : null;
    const index = Number(parsed?.numero) - 1;
    const selected = answers[index] || fallback;
    return {
      suspect_answer_id: selected?.id ?? null,
      suspect_player_id: selected?.player_id ?? null,
      suspect_alias: selected?.alias ?? null,
      reason: String(parsed?.razon || 'Su respuesta parece menos espontanea que las demas.').slice(0, 180),
    };
  } catch (e) {
    console.error('[aiService] generateMasterVerdict error:', e.message);
    return {
      suspect_answer_id: fallback?.id ?? null,
      suspect_player_id: fallback?.player_id ?? null,
      suspect_alias: fallback?.alias ?? null,
      reason: 'La respuesta suena mas neutral o explicada que las demas.',
    };
  }
}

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
