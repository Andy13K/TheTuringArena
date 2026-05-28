/* src/pages/Lobby.tsx */
import { useEffect, useState, useRef, useCallback, type CSSProperties } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { io, Socket } from 'socket.io-client';
import { useAuth } from '../context/AuthContext';
import { useAlerts } from '../context/AlertContext';
import { audioService } from '../services/audioService';
import './Lobby.css';

interface RoomPlayer {
  alias: string;
  is_ai: number;
  joined_at: string;
  username: string;
  user_id: number;
  role: string;
}

interface RoomSettings {
  rounds: number;
  answer_duration: number;
  voting_duration: number;
  min_players: number;
  max_players: number;
}

interface Room {
  id: string;
  host_id: number;
  mode: string;
  status: string;
  host_username: string;
  players: RoomPlayer[];
  settings: RoomSettings;
}

const DEFAULT_SETTINGS: RoomSettings = {
  rounds: 3,
  answer_duration: 60,
  voting_duration: 30,
  min_players: 2,
  max_players: 8,
};

const MODE_LABEL: Record<string, string> = {
  libre: 'Modo Libre',
  interrogatorio: 'Modo Interrogatorio',
  pulso_humano: 'Pulso Humano',
};

const HOME_MODE_OPTIONS = [
  {
    id: 'interrogatorio',
    code: '01',
    title: 'Interrogatorio',
    desc: 'Preguntas por rondas, respuestas breves y votación por sospecha.',
    meta: 'rondas / respuestas / votos',
  },
  {
    id: 'pulso_humano',
    code: '02',
    title: 'Pulso Humano',
    desc: 'Decisiones con opciones, frases populares e historias incompletas.',
    meta: 'opciones / frases / historias',
  },
  {
    id: 'libre',
    code: '03',
    title: 'Modo Libre',
    desc: 'Conversación abierta para descubrir quién no conversa como humano.',
    meta: 'chat / lectura / camuflaje',
  },
];

const ROOM_STATUS_LABEL: Record<string, string> = {
  waiting: 'Esperando',
  playing: 'En partida',
  finished: 'Finalizada',
  closed: 'Cerrada',
};

export default function LobbyPage() {
  const { token, user } = useAuth();
  const { notify, confirmAlert } = useAlerts();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [view, setView] = useState<'home' | 'room'>('home');
  const [joinCode, setJoinCode] = useState('');
  const [mode, setMode] = useState('interrogatorio');
  const [room, setRoom] = useState<Room | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [switchingView, setSwitchingView] = useState(false);
  const [changingMode, setChangingMode] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [returnedFromGame, setReturnedFromGame] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const leavingRef = useRef(false);
  const userRef = useRef(user);
  useEffect(() => { userRef.current = user; }, [user]);
  useEffect(() => {
    if (view === 'room') setSwitchingView(false);
  }, [view]);

  const api = useCallback(async (path: string, opts?: RequestInit) => {
    const res = await fetch(path, {
      ...opts,
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json', ...(opts?.headers || {}) },
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error en la petición');
    return data;
  }, [token]);

  const loadRoom = useCallback(async (code: string) => {
    try {
      const data = await api(`/api/game/rooms/${code}`);
      setRoom(data.room);
    } catch {
      setView('home');
      setRoom(null);
      navigate('/lobby', { replace: true });
    }
  }, [api, navigate, user?.id]);

  // Inicializar Socket.IO
  useEffect(() => {
    const socket = io({ path: '/socket.io' });
    socketRef.current = socket;

    socket.on('room:player_joined', ({ roomCode }: { roomCode: string }) => {
      audioService.playSfx('success');
      if (roomCode) loadRoom(roomCode);
    });
    socket.on('room:player_left', ({ roomCode }: { roomCode: string }) => {
      if (roomCode) loadRoom(roomCode);
    });
    socket.on('room:updated', ({ roomCode }: { roomCode: string }) => {
      if (roomCode) loadRoom(roomCode);
    });
    socket.on('room:settings_updated', ({ roomCode }: { roomCode: string }) => {
      if (roomCode) loadRoom(roomCode);
    });
    socket.on('room:host_changed', ({ roomCode }: { roomCode: string }) => {
      if (roomCode) loadRoom(roomCode);
    });
    socket.on('room:dissolved', () => {
      if (leavingRef.current) { leavingRef.current = false; return; }
      setRoom(null);
      setView('home');
      navigate('/lobby', { replace: true });
      notify('El anfitrion disolvio la sala', 'warning', 'SALA CERRADA');
    });
    socket.on('room:player_kicked', ({ roomCode, userId }: { roomCode: string; userId: number }) => {
      if (userId === userRef.current?.id) {
        setRoom(null);
        setView('home');
        notify('Fuiste expulsado de la sala', 'error', 'EXPULSADO');
      } else if (roomCode) {
        loadRoom(roomCode);
      }
    });
    socket.on('game:started', ({ roomCode }: { roomCode: string }) => {
      audioService.playSfx('start');
      navigate(`/game/${roomCode}`);
    });

    return () => { socket.disconnect(); };
  }, [loadRoom, navigate, notify]);

  // Retorno desde partida: auto-carga sala si viene ?return=CODE
  useEffect(() => {
    const returnCode = searchParams.get('return');
    if (!returnCode) return;
    const code = returnCode.toUpperCase();
    setReturnedFromGame(true);
    setView('room');
    loadRoom(code);
    socketRef.current?.emit('room:join', { roomCode: code, username: user?.username, userId: user?.id });
  }, [searchParams, loadRoom, user?.username]);

  async function createRoom() {
    setLoading(true);
    setSwitchingView(true);
    try {
      const data = await api('/api/game/rooms', { method: 'POST', body: JSON.stringify({ mode }) });
      await new Promise(resolve => setTimeout(resolve, 180));
      setRoom(data.room);
      setView('room');
      audioService.playSfx('success');
      socketRef.current?.emit('room:join', { roomCode: data.room.id, username: user?.username, userId: user?.id });
    } catch (e: unknown) {
      setSwitchingView(false);
      notify(e instanceof Error ? e.message : 'Error al crear sala', 'error');
    } finally {
      setLoading(false);
    }
  }

  async function joinRoom(e: React.FormEvent) {
    e.preventDefault();
    const code = joinCode.trim().toUpperCase();
    if (code.length !== 6) { notify('El codigo debe tener 6 caracteres', 'error'); return; }
    setLoading(true);
    setSwitchingView(true);
    try {
      const data = await api(`/api/game/rooms/${code}/join`, { method: 'POST' });
      await new Promise(resolve => setTimeout(resolve, 180));
      setRoom(data.room);
      setView('room');
      audioService.playSfx('success');
      socketRef.current?.emit('room:join', { roomCode: data.room.id, username: user?.username, userId: user?.id });
    } catch (e: unknown) {
      setSwitchingView(false);
      notify(e instanceof Error ? e.message : 'Error al unirse', 'error');
    } finally {
      setLoading(false);
    }
  }

  async function leaveRoom() {
    if (!room) return;
    leavingRef.current = true;
    try {
      await api(`/api/game/rooms/${room.id}/leave`, { method: 'DELETE' });
      socketRef.current?.emit('room:leave', { roomCode: room.id, userId: user?.id });
      setRoom(null);
      setView('home');
      notify('Abandonaste la sala', 'info', 'SALA');
    } catch (e: unknown) {
      leavingRef.current = false;
      notify(e instanceof Error ? e.message : 'Error al salir', 'error');
    }
  }

  async function dissolveRoom() {
    if (!room) return;
    const ok = await confirmAlert('Se cerrara para todos y ya no podran unirse con este codigo.', 'DESHACER SALA', 'Deshacer', 'Cancelar');
    if (!ok) return;

    leavingRef.current = true;
    setLoading(true);
    try {
      await api(`/api/game/rooms/${room.id}`, { method: 'DELETE' });
      socketRef.current?.emit('room:leave', { roomCode: room.id, userId: user?.id });
      setRoom(null);
      setView('home');
      navigate('/lobby', { replace: true });
      notify('Sala deshecha y cerrada', 'warning', 'SALA CERRADA');
    } catch (e: unknown) {
      leavingRef.current = false;
      notify(e instanceof Error ? e.message : 'Error al deshacer sala', 'error');
    } finally {
      setLoading(false);
    }
  }

  async function kickPlayer(userId: number) {
    if (!room) return;
    try {
      await api(`/api/game/rooms/${room.id}/players/${userId}`, { method: 'DELETE' });
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Error al expulsar jugador', 'error');
    }
  }

  async function startGame() {
    if (!room) return;
    setLoading(true);
    try {
      await api(`/api/game/rooms/${room.id}/start`, { method: 'PUT' });
      audioService.playSfx('start');
      navigate(`/game/${room.id}`);
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Error al iniciar', 'error');
    } finally {
      setLoading(false);
    }
  }

  async function changeMode(newMode: string) {
    if (!room || newMode === room.mode) return;
    setChangingMode(true);
    try {
      await api(`/api/game/rooms/${room.id}/mode`, { method: 'PUT', body: JSON.stringify({ mode: newMode }) });
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Error al cambiar modo', 'error');
    } finally {
      setChangingMode(false);
    }
  }

  async function changeSettings(key: keyof RoomSettings, value: number) {
    if (!room) return;
    setSavingSettings(true);
    try {
      const current = room.settings ?? DEFAULT_SETTINGS;
      await api(`/api/game/rooms/${room.id}/settings`, {
        method: 'PUT',
        body: JSON.stringify({ ...current, [key]: value }),
      });
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Error al guardar configuracion', 'error');
    } finally {
      setSavingSettings(false);
    }
  }

  function copyCode() {
    if (!room) return;
    audioService.playSfx('click');
    navigator.clipboard.writeText(room.id).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {
      const el = document.createElement('input');
      el.value = room.id;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  // ── VISTA HOME ─────────────────────────────────────────────
  if (view === 'home') {
    return (
      <>
        <div className="lobby-shell">
          <div className="lobby-bg" />
          <nav className="lobby-nav">
            <div className="lobby-logo" onClick={() => navigate('/')} style={{ cursor: 'pointer' }}>
              <span className="logo-dot" />THE TURING ARENA
            </div>
            <div className="lobby-user">
              <span className="user-icon">
                {user?.isAnonymous ? 'ANON' : 'USER'}
              </span>
              {user?.username}
              {user?.isAnonymous && <span className="anon-badge">ANÓNIMO</span>}
            </div>
          </nav>

          <main className={`lobby-main ${switchingView ? 'lobby-main-exit' : ''}`}>
            <div className="lobby-grid">
              {/* CREAR SALA */}
              <div className="lobby-card lobby-card-create">
                <div className="lobby-card-head">
                  <div>
                    <h2 className="lobby-card-title">Crear Partida</h2>
                    <p className="lobby-card-desc">Elige el tipo de prueba y comparte el código con tus amigos.</p>
                  </div>
                  <span className="lobby-card-signal">HOST</span>
                </div>

                <div className="home-mode-grid" aria-label="Modo de juego">
                  {HOME_MODE_OPTIONS.map((option, index) => (
                    <button
                      key={option.id}
                      type="button"
                      className={`home-mode-card mode-${option.id} ${mode === option.id ? 'active' : ''}`}
                      style={{ '--mode-index': index } as CSSProperties}
                      onMouseEnter={() => audioService.playHover()}
                      onClick={() => {
                        if (mode !== option.id) audioService.playSfx('click');
                        setMode(option.id);
                      }}
                      aria-pressed={mode === option.id}
                    >
                      <span className="home-mode-code">MODO {option.code}</span>
                      <strong>{option.title}</strong>
                      <span className="home-mode-desc">{option.desc}</span>
                      <span className="home-mode-meta">{option.meta}</span>
                    </button>
                  ))}
                </div>

                <button className="btn-action primary" onClick={createRoom} disabled={loading}>
                  {loading ? 'Creando...' : 'Crear Sala'}
                </button>
              </div>

              <div className="lobby-divider">O</div>

              {/* UNIRSE A SALA */}
              <div className="lobby-card lobby-card-join">
                <h2 className="lobby-card-title">Unirse a Partida</h2>
                <p className="lobby-card-desc">Ingresa el código de 6 letras de una sala existente.</p>

                <form onSubmit={joinRoom} className="lobby-form-group">
                  <label>Código de sala</label>
                  <input
                    type="text"
                    value={joinCode}
                    onChange={e => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="Ej. AX5F9L"
                    maxLength={6}
                    className="lobby-input"
                  />
                  <button type="submit" className="btn-action outline" disabled={loading || joinCode.trim().length !== 6}>
                    {loading ? 'Entrando...' : 'Unirse'}
                  </button>
                </form>
              </div>
            </div>
          </main>
        </div>
      </>
    );
  }

  // ── VISTA SALA ─────────────────────────────────────────────
  const isHost = room?.host_id === user?.id;
  const settings = room?.settings ?? DEFAULT_SETTINGS;
  const playerCount = room?.players?.length ?? 0;
  const canStart = playerCount >= settings.min_players;
  const isLibreMode = room?.mode === 'libre';

  return (
    <>
      <div className="lobby-shell">
        <div className="lobby-bg" />
        <nav className="lobby-nav">
          <div className="lobby-logo">
            <span className="logo-dot" />THE TURING ARENA
          </div>
          <div className="lobby-nav-right">
            <span className="lobby-user">
              <span className="user-icon">{user?.isAnonymous ? 'ANON' : 'USER'}</span>
              {user?.username}
              {isHost && <span className="host-nav-badge">ANFITRIÓN</span>}
            </span>
            <button className="btn-leave" onClick={leaveRoom}>Salir</button>
          </div>
        </nav>

        <main className="room-main">
          {returnedFromGame && (
            <div className="game-over-banner">
              Partida terminada - Listo para jugar de nuevo
            </div>
          )}

          <div className="room-dashboard">
            <section className="room-left-column">
              {/* CABECERA DE SALA */}
              <div className="room-header">
                <div className="room-code-box">
                  <span className="room-code-label">CÓDIGO DE SALA</span>
                  <div className="room-code">{room?.id}</div>
                  <button className={`copy-btn ${copied ? 'copied' : ''}`} onClick={copyCode} title="Copiar código">
                    <span className="copy-check" aria-hidden="true" />
                    <span>{copied ? 'Copiado' : 'Copiar'}</span>
                  </button>
                </div>

                <div className="room-info">
                  <h1 className="room-title">Sala de Espera</h1>
                  <div className="room-meta">
                    <span className="room-tag">Anfitrión: {room?.host_username}</span>
                    <span className={`room-tag mode-tag-${room?.mode}`}>
                      {MODE_LABEL[room?.mode || ''] ?? room?.mode}
                    </span>
                    <span className="room-tag status-tag">
                      {ROOM_STATUS_LABEL[room?.status || ''] ?? room?.status}
                    </span>
                    <span className="room-tag settings-tag">{isLibreMode ? 'Chat unico' : `${settings.rounds} rondas`}</span>
                    <span className="room-tag settings-tag">{isLibreMode ? `Chat ${Math.round(settings.answer_duration / 60)} min` : `Respuesta ${settings.answer_duration}s`}</span>
                    <span className="room-tag settings-tag">Voto {settings.voting_duration}s</span>
                  </div>

                  {/* Selector de modo — solo para el host */}
                  {isHost && (
                    <div className="mode-selector">
                      <span className="mode-selector-label">Modo:</span>
                      <button
                        className={`mode-btn ${room?.mode === 'interrogatorio' ? 'active' : ''}`}
                        onClick={() => changeMode('interrogatorio')}
                        disabled={changingMode}
                      >
                        Interrogatorio
                      </button>
                      <button
                        className={`mode-btn ${room?.mode === 'pulso_humano' ? 'active' : ''}`}
                        onClick={() => changeMode('pulso_humano')}
                        disabled={changingMode}
                      >
                        Pulso Humano
                      </button>
                      <button
                        className={`mode-btn ${room?.mode === 'libre' ? 'active' : ''}`}
                        onClick={() => changeMode('libre')}
                        disabled={changingMode}
                      >
                        Libre
                      </button>
                    </div>
                  )}
                </div>

                <div className="room-actions">
                  {isHost ? (
                    <>
                      <button
                        className="btn-action primary pulse"
                        onClick={startGame}
                        disabled={loading || !canStart}
                      >
                        {loading ? 'Iniciando...' : 'Iniciar Partida'}
                      </button>
                      <button
                        className="btn-dissolve-room"
                        onClick={dissolveRoom}
                        disabled={loading}
                      >
                        Deshacer sala
                      </button>
                      {!canStart && (
                        <p className="start-hint">Necesitas al menos {settings.min_players} jugadores</p>
                      )}
                    </>
                  ) : (
                    <div className="waiting-msg">
                      <span className="loader-dots">...</span>
                      <span>Esperando al anfitrión</span>
                    </div>
                  )}
                </div>
              </div>

              {/* PANEL DE CONFIGURACIÓN — solo host */}
              {isHost && (
                <div className="room-settings-panel">
                  <div className="settings-panel-header">
                    <span className="settings-panel-title">Configuración de partida</span>
                    {savingSettings && <span className="settings-saving">Guardando...</span>}
                  </div>
                  <div className="settings-grid">
                    {!isLibreMode && (
                    <div className="setting-item">
                      <label className="setting-label">Rondas</label>
                      <select
                        className="setting-select"
                        value={settings.rounds}
                        onChange={e => changeSettings('rounds', +e.target.value)}
                        disabled={savingSettings}
                      >
                        {[1,2,3,4,5,6,7,8,9,10].map(n => (
                          <option key={n} value={n}>{n}</option>
                        ))}
                      </select>
                    </div>
                    )}
                    <div className="setting-item">
                      <label className="setting-label">{isLibreMode ? 'Duracion chat' : 'Tiempo respuesta'}</label>
                      <select
                        className="setting-select"
                        value={settings.answer_duration}
                        onChange={e => changeSettings('answer_duration', +e.target.value)}
                        disabled={savingSettings}
                      >
                        {isLibreMode ? (
                          <>
                            <option value={120}>2 min</option>
                            <option value={180}>3 min</option>
                            <option value={240}>4 min</option>
                            <option value={300}>5 min</option>
                          </>
                        ) : (
                          <>
                            <option value={30}>30 seg</option>
                            <option value={45}>45 seg</option>
                            <option value={60}>60 seg</option>
                            <option value={90}>90 seg</option>
                            <option value={120}>120 seg</option>
                          </>
                        )}
                      </select>
                    </div>
                    <div className="setting-item">
                      <label className="setting-label">Tiempo votación</label>
                      <select
                        className="setting-select"
                        value={settings.voting_duration}
                        onChange={e => changeSettings('voting_duration', +e.target.value)}
                        disabled={savingSettings}
                      >
                        <option value={15}>15 seg</option>
                        <option value={30}>30 seg</option>
                        <option value={45}>45 seg</option>
                        <option value={60}>60 seg</option>
                      </select>
                    </div>
                    <div className="setting-item">
                      <label className="setting-label">Máx. jugadores</label>
                      <select
                        className="setting-select"
                        value={settings.max_players}
                        onChange={e => changeSettings('max_players', +e.target.value)}
                        disabled={savingSettings}
                      >
                        {[2,3,4,5,6,7,8].map(n => (
                          <option key={n} value={n}>{n}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* ALIAS Y JUGADORES */}
            <aside className="players-section">
            <h3 className="players-title">
              Jugadores conectados ({playerCount}/{settings.max_players})
            </h3>
            <p className="players-desc">
              Estos son los nombres reales de quienes entraron. Los alias secretos se asignan solo dentro de cada ronda.
            </p>

            <div className="players-grid">
              {[...(room?.players ?? [])].sort((a, b) => a.joined_at.localeCompare(b.joined_at)).map((p, i) => {
                const isMe = p.user_id === user?.id;
                const playerIsHost = p.user_id === room?.host_id;
                const displayName = p.is_ai ? 'IA Jugadora' : p.username;
                return (
                  <div key={p.user_id} className={`player-card ${isMe ? 'is-me' : ''} ${playerIsHost ? 'is-host' : ''} ${p.is_ai ? 'is-ai' : ''}`}>
                    <div className="player-avatar">{i + 1}</div>
                    <div className="player-details">
                      <div className="player-name">
                        {displayName}
                        {playerIsHost && <span className="host-badge">HOST</span>}
                      </div>
                      <div className="player-status">
                        {p.is_ai ? 'IA lista' : isMe ? 'Tú' : 'Listo'}
                      </div>
                    </div>
                    {isHost && !isMe && !p.is_ai && (
                      <button
                        className="btn-kick"
                        onClick={() => kickPlayer(p.user_id)}
                        title="Expulsar jugador"
                      >
                        X
                      </button>
                    )}
                  </div>
                );
              })}

              {/* Slots vacíos */}
              {Array.from({ length: Math.max(0, settings.max_players - playerCount) }).map((_, i) => (
                <div key={`empty-${i}`} className="player-card empty">
                  <div className="player-avatar">?</div>
                  <div className="player-details">
                    <div className="player-name">Esperando...</div>
                  </div>
                </div>
              ))}
            </div>
            </aside>
          </div>
        </main>
      </div>
    </>
  );
}
