/* src/pages/Landing.tsx */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import './Landing.css';

export default function LandingPage() {
  const { user, login, logout } = useAuth();
  const navigate = useNavigate();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [playerName, setPlayerName] = useState('');
  const [playError, setPlayError] = useState('');
  const [playLoading, setPlayLoading] = useState(false);
  const [showNameAlert, setShowNameAlert] = useState(false);
  const [nameAlertClosing, setNameAlertClosing] = useState(false);
  const [nameAlertSeconds, setNameAlertSeconds] = useState(3);

  function requestName() {
    setShowNameAlert(true);
    setNameAlertClosing(false);
    setNameAlertSeconds(3);
    setPlayError('Escribe un nombre (mínimo 2 caracteres)');
    document.querySelector<HTMLInputElement>('.anon-input')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => document.querySelector<HTMLInputElement>('.anon-input')?.focus(), 250);
  }

  function hideNameAlert() {
    setNameAlertClosing(true);
    window.setTimeout(() => setShowNameAlert(false), 420);
  }

  async function handlePlay(e: React.FormEvent) {
    e.preventDefault();
    const name = playerName.trim();
    if (name.length < 2) {
      requestName();
      return;
    }
    setPlayError('');
    setPlayLoading(true);
    try {
      const res = await fetch('/api/auth/anonymous', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPlayError(data.error ?? 'Error al iniciar sesión');
        setPlayLoading(false);
        return;
      }
      login(data.token, data.user);
      navigate('/lobby');
    } catch {
      setPlayError('Error de conexión. ¿Está el servidor activo?');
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

  useEffect(() => {
    if (!showNameAlert) return;
    const countdown = window.setInterval(() => {
      setNameAlertSeconds(seconds => Math.max(1, seconds - 1));
    }, 1000);
    const timer = window.setTimeout(hideNameAlert, 3000);
    return () => {
      window.clearInterval(countdown);
      window.clearTimeout(timer);
    };
  }, [showNameAlert]);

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
              Ir al Lobby →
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
              onChange={e => { setPlayerName(e.target.value); setPlayError(''); hideNameAlert(); }}
              maxLength={30}
              autoComplete="off"
              autoFocus
            />
            <button className="btn-hero" type="submit" disabled={playLoading}>
              {playLoading ? 'Entrando...' : 'Jugar →'}
            </button>
            {playError && <span className="anon-error">{playError}</span>}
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
          <div className="stat"><span className="stat-n">2</span><span className="stat-l">Modos de juego</span></div>
          <div className="stat-sep" />
          <div className="stat"><span className="stat-n">4–8</span><span className="stat-l">Jugadores</span></div>
          <div className="stat-sep" />
          <div className="stat"><span className="stat-n">IA</span><span className="stat-l">Groq LLaMA 3</span></div>
        </div>
      </section>

      {/* HOW TO PLAY */}
      <section className="landing-how" id="how">
        <div className="section-label">CÓMO SE JUEGA</div>
        <h2 className="section-title">Tres fases. Un impostor.</h2>
        <div className="steps">
          {[
            { n: '01', title: 'Regístrate y únete', desc: 'Crea tu cuenta, obtén un código de sala o únete a la de un amigo. Todos reciben un alias aleatorio al empezar.' },
            { n: '02', title: 'La IA se infiltra', desc: 'Un slot es ocupado por la IA Jugadora con un perfil ficticio de persona real. Participa en el chat como uno más.' },
            { n: '03', title: 'Detecta al impostor', desc: 'Conversa, interroga, analiza los patrones. Al final vota a quién crees que es la máquina. ¿Acertarás?' },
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
        <div className="modes-grid">
          <div className="mode-card mode-libre">
            <div className="mode-icon">〜</div>
            <h3>Modo Libre</h3>
            <p>Conversación libre de 4 minutos sobre un tema aleatorio. La IA participa sola. Los jugadores votan al final.</p>
            <div className="mode-tag">4 min · chat libre · votación humana</div>
          </div>
          <div className="mode-card mode-inter">
            <div className="mode-icon">⚖</div>
            <h3>Modo Interrogatorio</h3>
            <p>La IA Maestra hace preguntas directas. Todos responden. Al final deduce quién es la IA basándose en las respuestas.</p>
            <div className="mode-tag">4 preguntas · la Maestra adivina</div>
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
          {user ? 'Ir al Lobby →' : 'Jugar ahora →'}
        </button>
      </section>

      {showNameAlert && (
        <div className={`name-alert ${nameAlertClosing ? 'is-closing' : ''}`} role="alert" aria-live="assertive">
          <div className="name-alert-panel">
            <div>
              <span className="name-alert-kicker">NOMBRE REQUERIDO</span>
              <p>Coloque su nombre o apodo para entrar a la arena.</p>
            </div>
            <span className="name-alert-loader" aria-hidden="true">{nameAlertSeconds}</span>
          </div>
        </div>
      )}

      {/* FOOTER */}
      <footer className="landing-footer">
        <span className="logo-dot small" /> THE TURING ARENA · Proyecto IA
        <span className="footer-admin" onClick={() => navigate('/admin')}>·admin·</span>
      </footer>
    </div>
  );
}
