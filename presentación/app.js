const slides = Array.from(document.querySelectorAll('.slide'));
const prevBtn = document.getElementById('prevBtn');
const nextBtn = document.getElementById('nextBtn');
const progressBar = document.getElementById('progressBar');
const slideLabel = document.getElementById('slideLabel');
const termModal = document.getElementById('termModal');
const termTitle = document.getElementById('termTitle');
const termWhat = document.getElementById('termWhat');
const termUse = document.getElementById('termUse');
const termWhy = document.getElementById('termWhy');

let current = 0;

const glossary = {
  'Prueba de Turing': {
    what: 'Una prueba propuesta por Alan Turing para evaluar si una máquina puede comportarse de forma indistinguible de una persona en una conversación.',
    use: 'Es la idea central del juego: los humanos intentan descubrir si una respuesta o jugador pertenece a una IA.',
    why: 'Conecta el proyecto directamente con inteligencia artificial, lenguaje natural y evaluación humana.',
  },
  'React': {
    what: 'Una librería de JavaScript para construir interfaces web usando componentes reutilizables.',
    use: 'Construye las pantallas del juego: entrada, lobby, sala, partida, votación, resultados y administración.',
    why: 'Permite actualizar la interfaz rápidamente cuando cambian jugadores, rondas, votos o mensajes.',
  },
  'TypeScript': {
    what: 'Una versión de JavaScript con tipos, pensada para escribir código más ordenado y con menos errores.',
    use: 'Ayuda a definir estructuras como jugadores, salas, rondas, respuestas y votos en el frontend.',
    why: 'Reduce errores al trabajar con muchos datos que cambian durante una partida en tiempo real.',
  },
  'Vite': {
    what: 'Una herramienta moderna para ejecutar y compilar aplicaciones frontend de forma rápida.',
    use: 'Levanta la aplicación en el navegador durante desarrollo y genera los archivos finales para producción.',
    why: 'Hace que el desarrollo sea más ágil y permite probar cambios visuales casi al instante.',
  },
  'HTML': {
    what: 'El lenguaje de marcado que define la estructura de una página web.',
    use: 'Sirve como base para las pantallas y también para esta presentación.',
    why: 'Sin HTML no habría estructura para textos, botones, secciones o formularios.',
  },
  'CSS': {
    what: 'El lenguaje que define estilos visuales: colores, tamaños, posiciones, animaciones y diseño responsive.',
    use: 'Da la estética oscura, tecnológica, animaciones y adaptación móvil del proyecto.',
    why: 'Convierte una interfaz funcional en una experiencia clara, atractiva y presentable.',
  },
  'JavaScript': {
    what: 'El lenguaje principal de la web para agregar interacción y lógica en navegador y servidor.',
    use: 'Se usa en el frontend, en el backend con Node.js y en la lógica de esta presentación.',
    why: 'Permite que el proyecto sea interactivo y que las acciones del usuario tengan respuesta inmediata.',
  },
  'Node.js': {
    what: 'Un entorno que permite ejecutar JavaScript fuera del navegador, normalmente en el servidor.',
    use: 'Ejecuta el backend que controla salas, rondas, votos, usuarios y comunicación con la IA.',
    why: 'Permite usar JavaScript en todo el proyecto, tanto en frontend como en backend.',
  },
  'Express': {
    what: 'Un framework de Node.js para crear APIs y rutas HTTP de forma sencilla.',
    use: 'Define endpoints para autenticación, creación de salas, configuración, respuestas, votos y panel admin.',
    why: 'Organiza la lógica del servidor y facilita que el frontend pueda pedir o enviar información.',
  },
  'Socket.IO': {
    what: 'Una librería para comunicación en tiempo real entre navegador y servidor.',
    use: 'Sincroniza eventos como jugadores conectados, inicio de partida, votos, chat, cambio de ronda y revelación final.',
    why: 'Sin tiempo real, los jugadores tendrían que refrescar la página para ver cambios.',
  },
  'SQLite': {
    what: 'Una base de datos liviana que se guarda en un archivo local.',
    use: 'Guarda usuarios, salas, jugadores, partidas, rondas, respuestas, mensajes y votos.',
    why: 'Es práctica para un proyecto local, fácil de mover y suficiente para demostraciones con varios jugadores.',
  },
  'better-sqlite3': {
    what: 'Un paquete de Node.js para trabajar con SQLite de forma directa y eficiente.',
    use: 'Permite leer y escribir datos del juego desde el backend.',
    why: 'Simplifica consultas importantes como contar votos, guardar respuestas y recuperar partidas.',
  },
  'Groq API': {
    what: 'Un servicio externo que permite usar modelos de inteligencia artificial para generar texto.',
    use: 'Genera preguntas, perfiles y respuestas de la IA Jugadora desde el backend.',
    why: 'Da comportamiento dinámico a la IA y evita que el juego dependa solo de preguntas fijas.',
  },
  'JWT': {
    what: 'JSON Web Token: un token usado para identificar usuarios en una aplicación.',
    use: 'Permite que el servidor sepa qué jugador envía respuestas, mensajes o votos.',
    why: 'Evita confundir jugadores cuando varios celulares están conectados a la misma sala.',
  },
  'bcryptjs': {
    what: 'Una librería para proteger contraseñas usando hashing.',
    use: 'Protege el acceso del usuario administrador.',
    why: 'Las contraseñas no deben guardarse como texto plano en la base de datos.',
  },
  'Tone.js': {
    what: 'Una librería de audio para generar música y efectos desde el navegador.',
    use: 'Produce clicks, efectos, música de fondo, cuenta regresiva y sonidos de revelación.',
    why: 'Da sensación de juego sin depender de archivos de audio externos.',
  },
  'Frontend': {
    what: 'La parte visible de una aplicación: pantallas, botones, formularios, animaciones y experiencia de usuario.',
    use: 'Muestra el juego, recibe acciones del usuario y representa el estado de la partida.',
    why: 'Es la capa que convierte la lógica del sistema en una experiencia entendible para los jugadores.',
  },
  'Backend': {
    what: 'La parte del servidor que controla reglas, datos, seguridad y comunicación con servicios externos.',
    use: 'Valida la partida, administra salas, llama a la IA y guarda información en la base de datos.',
    why: 'Evita que el navegador pueda manipular reglas críticas del juego.',
  },
  'API REST': {
    what: 'Una forma de comunicación HTTP donde el frontend pide o envía datos al servidor usando rutas.',
    use: 'Se usa para crear salas, unirse, iniciar partidas, enviar respuestas y registrar votos.',
    why: 'Separa claramente las acciones del usuario de la lógica que decide el backend.',
  },
  'Base de datos': {
    what: 'Un sistema para guardar información de forma persistente.',
    use: 'Conserva el historial de jugadores, salas, rondas, respuestas, mensajes y votos.',
    why: 'Permite revisar partidas, calcular resultados y mantener el estado aunque cambie la pantalla.',
  },
  'Prompt': {
    what: 'La instrucción que se le da a un modelo de IA para guiar su respuesta.',
    use: 'Define cómo debe preguntar la IA Maestra o cómo debe comportarse la IA Jugadora.',
    why: 'Un buen prompt puede hacer que la IA sea más coherente, humana y útil dentro del juego.',
  },
  'Prompts': {
    what: 'Conjunto de instrucciones que orientan a la IA en diferentes situaciones.',
    use: 'Se usan para preguntas, respuestas, perfiles, contexto y comportamiento por modo de juego.',
    why: 'Permiten controlar mejor la personalidad y calidad de las respuestas de la IA.',
  },
  'IA': {
    what: 'Inteligencia artificial: sistemas capaces de realizar tareas que normalmente requieren razonamiento, lenguaje o aprendizaje.',
    use: 'En el proyecto aparece como IA Maestra y como IA Jugadora.',
    why: 'Es el centro del juego: no solo se usa IA, también se evalúa si puede parecer humana.',
  },
  'NLP': {
    what: 'Natural Language Processing o procesamiento de lenguaje natural: área de la IA que trabaja con texto y lenguaje humano.',
    use: 'El proyecto usa NLP cuando la IA interpreta preguntas, analiza mensajes y genera respuestas escritas.',
    why: 'Permite que la interacción sea conversacional y no solo basada en botones o datos numéricos.',
  },
  'Modelo generativo': {
    what: 'Un modelo de IA capaz de crear contenido nuevo, como texto, respuestas, preguntas o perfiles.',
    use: 'Groq API genera preguntas, perfiles y respuestas para la IA Jugadora.',
    why: 'Hace que cada partida pueda sentirse diferente y menos predecible.',
  },
  'Contexto': {
    what: 'Información previa que ayuda a entender mejor una pregunta o conversación.',
    use: 'La IA analiza respuestas y mensajes de otros jugadores para responder con más coherencia.',
    why: 'Sin contexto, la IA responde de forma genérica y es más fácil detectarla.',
  },
  'Evaluación humana': {
    what: 'Proceso donde personas juzgan el comportamiento o resultado de un sistema de IA.',
    use: 'Los jugadores votan por quien creen que es la IA basándose en respuestas y conversación.',
    why: 'La Prueba de Turing depende precisamente de cómo los humanos perciben el comportamiento de la máquina.',
  },
  'red local': {
    what: 'Una red donde varios dispositivos están conectados al mismo WiFi o router.',
    use: 'Permite que celulares y computadora jueguen juntos sin publicar el proyecto en internet.',
    why: 'Facilita hacer una demostración en clase con varios participantes reales.',
  },
};

const termNames = Object.keys(glossary).sort((a, b) => b.length - a.length);

function pad(value) {
  return String(value).padStart(2, '0');
}

function render() {
  slides.forEach((slide, index) => {
    slide.classList.toggle('is-active', index === current);
    slide.classList.toggle('is-exiting', index < current);
  });

  prevBtn.disabled = current === 0;
  nextBtn.disabled = current === slides.length - 1;
  slideLabel.textContent = `${pad(current + 1)} / ${pad(slides.length)}`;
  progressBar.style.width = `${((current + 1) / slides.length) * 100}%`;

  document.title = `The Turing Arena - ${slides[current].dataset.title || `Slide ${current + 1}`}`;
  const nextHash = `#${current + 1}`;
  if (window.location.hash !== nextHash) {
    history.replaceState(null, '', nextHash);
  }
}

function goTo(index) {
  current = Math.max(0, Math.min(slides.length - 1, index));
  render();
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function enhanceTechnicalTerms() {
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(${termNames.map(escapeRegExp).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  const walker = document.createTreeWalker(
    document.querySelector('.deck'),
    NodeFilter.SHOW_TEXT,
    {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent || parent.closest('.tech-term, button, script, style')) return NodeFilter.FILTER_REJECT;
        if (!node.nodeValue || !pattern.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
        pattern.lastIndex = 0;
        return NodeFilter.FILTER_ACCEPT;
      },
    }
  );

  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);

  for (const node of nodes) {
    const fragment = document.createDocumentFragment();
    const text = node.nodeValue;
    let lastIndex = 0;
    pattern.lastIndex = 0;

    for (const match of text.matchAll(pattern)) {
      const term = termNames.find(name => name.toLowerCase() === match[0].toLowerCase()) || match[0];
      const index = match.index || 0;
      if (index > lastIndex) fragment.append(document.createTextNode(text.slice(lastIndex, index)));

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tech-term';
      button.dataset.term = term;
      button.textContent = match[0];
      fragment.append(button);
      lastIndex = index + match[0].length;
    }

    if (lastIndex < text.length) fragment.append(document.createTextNode(text.slice(lastIndex)));
    node.parentNode.replaceChild(fragment, node);
  }
}

function openTerm(term) {
  const info = glossary[term];
  if (!info) return;
  termTitle.textContent = term;
  termWhat.textContent = info.what;
  termUse.textContent = info.use;
  termWhy.textContent = info.why;
  termModal.classList.add('is-open');
  termModal.setAttribute('aria-hidden', 'false');
}

function closeTerm() {
  termModal.classList.remove('is-open');
  termModal.setAttribute('aria-hidden', 'true');
}

prevBtn.addEventListener('click', () => goTo(current - 1));
nextBtn.addEventListener('click', () => goTo(current + 1));

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && termModal.classList.contains('is-open')) {
    event.preventDefault();
    closeTerm();
    return;
  }

  if (termModal.classList.contains('is-open')) return;
  if (event.target instanceof HTMLElement && event.target.closest('.tech-term')) return;

  if (event.key === 'ArrowRight' || event.key === 'PageDown' || event.key === ' ') {
    event.preventDefault();
    goTo(current + 1);
  }

  if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
    event.preventDefault();
    goTo(current - 1);
  }

  if (event.key === 'Home') {
    event.preventDefault();
    goTo(0);
  }

  if (event.key === 'End') {
    event.preventDefault();
    goTo(slides.length - 1);
  }
});

let touchStartX = null;
window.addEventListener('touchstart', (event) => {
  touchStartX = event.changedTouches[0]?.clientX ?? null;
}, { passive: true });

window.addEventListener('touchend', (event) => {
  if (touchStartX === null) return;
  const touchEndX = event.changedTouches[0]?.clientX ?? touchStartX;
  const delta = touchEndX - touchStartX;

  if (Math.abs(delta) > 50) {
    goTo(delta < 0 ? current + 1 : current - 1);
  }

  touchStartX = null;
}, { passive: true });

document.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;

  const termButton = target.closest('.tech-term');
  if (termButton) {
    openTerm(termButton.dataset.term);
    return;
  }

  if (target.closest('[data-close-term]')) closeTerm();
});

const initialSlide = Number.parseInt(window.location.hash.replace('#', ''), 10);
if (Number.isFinite(initialSlide)) {
  current = Math.max(0, Math.min(slides.length - 1, initialSlide - 1));
}

enhanceTechnicalTerms();
render();
