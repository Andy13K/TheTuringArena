/* src/pages/Landing.tsx */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useAlerts } from '../context/AlertContext';
import { audioService } from '../services/audioService';
import './Landing.css';

export default function LandingPage() {
  const { user, login, logout } = useAuth();
  const { notify } = useAlerts();
  const navigate = useNavigate();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [playerName, setPlayerName] = useState('');
  const [playLoading, setPlayLoading] = useState(false);

  function requestName() {
    notify('Coloque su nombre o apodo para entrar a la arena.', 'error', 'NOMBRE REQUERIDO');
    document.querySelector<HTMLInputElement>('.anon-input')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => document.querySelector<HTMLInputElement>('.anon-input')?.focus(), 250);
  }

  async function handlePlay(e: React.FormEvent) {
    e.preventDefault();
    const name = playerName.trim();
    if (name.length < 2) {
      requestName();
      return;
    }
    setPlayLoading(true);
    try {
      const res = await fetch('/api/auth/anonymous', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) {
        audioService.playSfx('error');
        notify(data.error ?? 'Error al iniciar sesion', 'error');
        setPlayLoading(false);
        return;
      }
      audioService.playSfx('success');
      login(data.token, data.user);
      navigate('/lobby');
    } catch {
      audioService.playSfx('error');
      notify('Error de conexion. Revise que el servidor este activo.', 'error');
      setPlayLoading(false);
    }
  }

  // Partículas animadas en canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    let animId: number;

    const resize = () => { canvas.width = window.innerWidth; canvas.height = window.innerHeight; };
    resize();
    window.addEventListener('resize', resize);

    interface Particle { x: number; y: number; vx: number; vy: number; size: number; alpha: number; color: string; }
    const colors = ['#00f5c4', '#8b5cf6', '#38bdf8', '#f59e0b'];
    const particles: Particle[] = Array.from({ length: 120 }, () => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      vx: (Math.random() - 0.5) * 0.6,
      vy: (Math.random() - 0.5) * 0.6,
      size: Math.random() * 2 + 0.5,
      alpha: Math.random() * 0.7 + 0.1,
      color: colors[Math.floor(Math.random() * colors.length)],
    }));

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      particles.forEach(p => {
        p.x += p.vx; p.y += p.vy;
        if (p.x < 0 || p.x > canvas.width) p.vx *= -1;
        if (p.y < 0 || p.y > canvas.height) p.vy *= -1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fillStyle = p.color + Math.floor(p.alpha * 255).toString(16).padStart(2, '0');
        ctx.fill();
      });
      // Líneas entre partículas cercanas
      for (let i = 0; i < particles.length; i++) {
        for (let j = i + 1; j < particles.length; j++) {
          const dx = particles[i].x - particles[j].x;
          const dy = particles[i].y - particles[j].y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < 100) {
            ctx.beginPath();
            ctx.moveTo(particles[i].x, particles[i].y);
            ctx.lineTo(particles[j].x, particles[j].y);
            ctx.strokeStyle = `rgba(0,245,196,${0.08 * (1 - dist / 100)})`;
            ctx.lineWidth = 0.5;
            ctx.stroke();
          }
        }
      }
      animId = requestAnimationFrame(draw);
    };
    draw();
    return () => { cancelAnimationFrame(animId); window.removeEventListener('resize', resize); };
  }, []);

  return (
    <div className="landing">
      <canvas ref={canvasRef} className="landing-canvas" />

      {/* NAV */}
      <nav className="landing-nav">
        <div className="landing-logo">
          <span className="logo-dot" />
          THE TURING ARENA
        </div>
        <div className="landing-nav-btns">
          {user ? (
            <>
              <span className="nav-user">Hola, {user.username}</span>
              <button className="btn-outline" onClick={() => navigate('/lobby')}>Jugar</button>
              <button className="btn-danger" onClick={() => { logout(); navigate('/', { replace: true }); }}>Cerrar sesión</button>
              {user.role === 'admin' && (
                <button className="btn-accent" onClick={() => navigate('/admin')}>Admin</button>
              )}
            </>
          ) : (
            <>
              <button className="btn-outline" onClick={() => navigate('/login?admin=1')}>Admin</button>
            </>
          )}
        </div>
      </nav>

      {/* HERO */}
      <section className="landing-hero">
        <div className="hero-brand" data-text="THE TURING ARENA">THE TURING ARENA</div>
        <div className="hero-badge">BASADO EN LA PRUEBA DE TURING</div>
        <h1 className="hero-title">
          <span className="title-line">¿Puedes detectar</span>
          <span className="title-line accent">a la máquina?</span>
        </h1>
        <p className="hero-desc">
          Un jugador es una IA que intenta pasar como humano. Los demás tienen que descubrirla.
          Nadie sabe quién es quién. Solo las palabras revelan la verdad.
        </p>
        {user ? (
          <div className="hero-cta">
            <button className="btn-hero" onClick={() => navigate('/lobby')}>
              Ir al Lobby
            </button>
            <button className="btn-hero-ghost" onClick={() => document.getElementById('how')?.scrollIntoView({ behavior: 'smooth' })}>
              ¿Cómo se juega?
            </button>
          </div>
        ) : (
          <form className="anon-entry" onSubmit={handlePlay}>
            <input
              className="anon-input"
              type="text"
              placeholder="Tu nombre o apodo..."
              value={playerName}
              onChange={e => setPlayerName(e.target.value)}
              maxLength={30}
              autoComplete="off"
              autoFocus
            />
            <button className="btn-hero" type="submit" disabled={playLoading}>
              {playLoading ? 'Entrando...' : 'Jugar'}
            </button>
            <button
              type="button"
              className="btn-hero-ghost anon-howto"
              onClick={() => document.getElementById('how')?.scrollIntoView({ behavior: 'smooth' })}
            >
              ¿Cómo se juega?
            </button>
          </form>
        )}
        <div className="hero-stats">
          <div className="stat"><span className="stat-n">3</span><span className="stat-l">Modos de juego</span></div>
          <div className="stat-sep" />
          <div className="stat"><span className="stat-n">4–8</span><span className="stat-l">Jugadores</span></div>
          <div className="stat-sep" />
          <div className="stat"><span className="stat-n">IA</span><span className="stat-l">Groq LLaMA 3</span></div>
        </div>
      </section>

      {/* HOW TO PLAY */}
      <section className="landing-how" id="how">
        <div className="section-label">CÓMO SE JUEGA</div>
        <h2 className="section-title">Habla, observa y vota al impostor.</h2>
        <div className="steps">
          {[
            { n: '01', title: 'Crea una sala', desc: 'El anfitrion elige el modo, comparte el codigo y configura tiempos. Al iniciar, cada jugador recibe un alias secreto.' },
            { n: '02', title: 'La IA entra al grupo', desc: 'La IA Jugadora participa como si fuera una persona real. Puede opinar, defenderse y adaptarse al tono de la conversacion.' },
            { n: '03', title: 'Voten con criterio', desc: 'Lean patrones, respuestas raras, silencios y contradicciones. Al final cada jugador vota por quien cree que era la IA.' },
          ].map(s => (
            <div key={s.n} className="step-card">
              <div className="step-num">{s.n}</div>
              <h3>{s.title}</h3>
              <p>{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* MODOS */}
      <section className="landing-modes">
        <div className="section-label">MODOS DE JUEGO</div>
        <h2 className="section-title modes-title">Elige el ritmo de la partida</h2>
        <div className="modes-grid">
          <div className="mode-card mode-inter">
            <div className="mode-kicker">MODO 01</div>
            <h3>Modo Interrogatorio</h3>
            <p>La IA Maestra lanza preguntas por rondas. Cada jugador responde y despues se vota por la respuesta mas sospechosa.</p>
            <ul className="mode-flow">
              <li>Preguntas cortas para revelar estilo, memoria y coherencia.</li>
              <li>Los jugadores comparan respuestas en cada ronda.</li>
              <li>Gana quien detecte mejor al impostor durante la partida.</li>
            </ul>
            <div className="mode-tag">rondas - respuestas - sospechas</div>
          </div>
          <div className="mode-card mode-pulso">
            <div className="mode-kicker">MODO 02</div>
            <h3>Pulso Humano</h3>
            <p>Partidas rapidas con desafios de reaccion humana. La IA tiene que sonar natural bajo presion y con poco tiempo.</p>
            <ul className="mode-flow">
              <li>Decisiones con opciones, frases populares e historias incompletas.</li>
              <li>Respuestas breves para notar reflejos, dudas y errores humanos.</li>
              <li>Ideal para jugar varias rondas seguidas sin conversaciones largas.</li>
            </ul>
            <div className="mode-tag">rapido - impulsivo - varias rondas</div>
          </div>
          <div className="mode-card mode-libre">
            <div className="mode-kicker">MODO 03</div>
            <h3>Modo Libre</h3>
            <p>Una sola conversacion central. La IA Maestra plantea un tema y todos hablan durante el tiempo que configure el anfitrion.</p>
            <ul className="mode-flow">
              <li>Tema inicial pensado para debatir sin respuestas obvias.</li>
              <li>La IA Jugadora espera participacion humana antes de responder.</li>
              <li>Al cerrar el chat, todos votan por quien creen que era la IA.</li>
            </ul>
            <div className="mode-tag">2-5 min - chat abierto - voto final</div>
          </div>
        </div>
      </section>

      {/* CTA FINAL */}
      <section className="landing-final">
        <div className="glitch-text" data-text="THE TURING ARENA">THE TURING ARENA</div>
        <p>¿Listo para el desafío?</p>
        <button
          className="btn-hero"
          onClick={() => {
            if (user) {
              navigate('/lobby');
              return;
            }
            requestName();
          }}
        >
          {user ? 'Ir al Lobby' : 'Jugar ahora'}
        </button>
      </section>

      {/* FOOTER */}
      <footer className="landing-footer">
        <span className="logo-dot small" /> THE TURING ARENA - Proyecto IA
        <span className="footer-admin" onClick={() => navigate('/admin')}>admin</span>
      </footer>
    </div>
  );
}
