/* src/pages/Lobby.tsx */
import { useEffect, useState, useRef, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { io, Socket } from 'socket.io-client';
import { useAuth } from '../context/AuthContext';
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

interface Toast {
  message: string;
  type: 'info' | 'error' | 'warning';
  id: number;
}

const DEFAULT_SETTINGS: RoomSettings = {
  rounds: 3,
  answer_duration: 60,
  voting_duration: 30,
  min_players: 2,
  max_players: 8,
};

export default function LobbyPage() {
  const { token, user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [view, setView] = useState<'home' | 'room'>('home');
  const [joinCode, setJoinCode] = useState('');
  const [mode, setMode] = useState('libre');
  const [room, setRoom] = useState<Room | null>(null);
  const [myAlias, setMyAlias] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [changingMode, setChangingMode] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [returnedFromGame, setReturnedFromGame] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const leavingRef = useRef(false);
  const userRef = useRef(user);
  useEffect(() => { userRef.current = user; }, [user]);

  const showToast = useCallback((message: string, type: Toast['type'] = 'info') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, type, id: Date.now() });
    toastTimerRef.current = setTimeout(() => setToast(null), 4000);
  }, []);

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
      const me = data.room.players.find((p: RoomPlayer) => p.user_id === user?.id);
      if (me) setMyAlias(me.alias);
    } catch {
      setView('home');
      setRoom(null);
    }
  }, [api, user?.id]);

  // Inicializar Socket.IO
  useEffect(() => {
    const socket = io({ path: '/socket.io' });
    socketRef.current = socket;

    socket.on('room:player_joined', ({ roomCode }: { roomCode: string }) => {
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
      showToast('El anfitrión disolvió la sala', 'warning');
    });
    socket.on('room:player_kicked', ({ roomCode, userId }: { roomCode: string; userId: number }) => {
      if (userId === userRef.current?.id) {
        setRoom(null);
        setView('home');
        showToast('Fuiste expulsado de la sala', 'error');
      } else if (roomCode) {
        loadRoom(roomCode);
      }
    });
    socket.on('game:started', ({ roomCode }: { roomCode: string }) => {
      navigate(`/game/${roomCode}`);
    });

    return () => { socket.disconnect(); };
  }, [loadRoom, navigate, showToast]);

  // Retorno desde partida: auto-carga sala si viene ?return=CODE
  useEffect(() => {
    const returnCode = searchParams.get('return');
    if (!returnCode) return;
    const code = returnCode.toUpperCase();
    setReturnedFromGame(true);
    setView('room');
    loadRoom(code);
    socketRef.current?.emit('room:join', { roomCode: code, username: user?.username });
  }, [searchParams, loadRoom, user?.username]);

  async function createRoom() {
    setLoading(true); setError('');
    try {
      const data = await api('/api/game/rooms', { method: 'POST', body: JSON.stringify({ mode }) });
      setRoom(data.room);
      setMyAlias(data.alias);
      setView('room');
      socketRef.current?.emit('room:join', { roomCode: data.room.id, username: user?.username });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error al crear sala');
    } finally {
      setLoading(false);
    }
  }

  async function joinRoom(e: React.FormEvent) {
    e.preventDefault();
    const code = joinCode.trim().toUpperCase();
    if (code.length !== 6) { setError('El código debe tener 6 caracteres'); return; }
    setLoading(true); setError('');
    try {
      const data = await api(`/api/game/rooms/${code}/join`, { method: 'POST' });
      setRoom(data.room);
      setMyAlias(data.alias);
      setView('room');
      socketRef.current?.emit('room:join', { roomCode: data.room.id, username: user?.username });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error al unirse');
    } finally {
      setLoading(false);
    }
  }

  async function leaveRoom() {
    if (!room) return;
    leavingRef.current = true;
    try {
      await api(`/api/game/rooms/${room.id}/leave`, { method: 'DELETE' });
      socketRef.current?.emit('room:leave', { roomCode: room.id });
      setRoom(null);
      setView('home');
      setError('');
      showToast('Abandonaste la sala', 'info');
    } catch (e: unknown) {
      leavingRef.current = false;
      setError(e instanceof Error ? e.message : 'Error al salir');
    }
  }

  async function kickPlayer(userId: number) {
    if (!room) return;
    try {
      await api(`/api/game/rooms/${room.id}/players/${userId}`, { method: 'DELETE' });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error al expulsar jugador');
    }
  }

  async function startGame() {
    if (!room) return;
    setLoading(true); setError('');
    try {
      await api(`/api/game/rooms/${room.id}/start`, { method: 'PUT' });
      navigate(`/game/${room.id}`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error al iniciar');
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
      setError(e instanceof Error ? e.message : 'Error al cambiar modo');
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
      setError(e instanceof Error ? e.message : 'Error al guardar configuración');
    } finally {
      setSavingSettings(false);
    }
  }

  function copyCode() {
    if (!room) return;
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

  const toastEl = toast ? (
    <div className={`lobby-toast ${toast.type}`} key={toast.id}>
      <div className="lobby-toast-panel">
        <div>
          <span className="lobby-toast-kicker">
            {toast.type === 'error' ? 'EXPULSADO' : toast.type === 'warning' ? 'SALA CERRADA' : 'SALA'}
          </span>
          <p>{toast.message}</p>
        </div>
      </div>
    </div>
  ) : null;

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
                {user?.isAnonymous ? '👤' : '★'}
              </span>
              {user?.username}
              {user?.isAnonymous && <span className="anon-badge">ANÓNIMO</span>}
            </div>
          </nav>

          <main className="lobby-main">
            {error && <div className="lobby-error">{error}</div>}

            <div className="lobby-grid">
              {/* CREAR SALA */}
              <div className="lobby-card">
                <h2 className="lobby-card-title">Crear Partida</h2>
                <p className="lobby-card-desc">Sé el anfitrión de una nueva partida y comparte el código con tus amigos.</p>

                <div className="lobby-form-group">
                  <label>Modo de juego</label>
                  <select value={mode} onChange={e => setMode(e.target.value)} className="lobby-select">
                    <option value="libre">Libre — Conversación abierta</option>
                    <option value="interrogatorio">Interrogatorio — Detecta a la IA</option>
                  </select>
                </div>

                <button className="btn-action primary" onClick={createRoom} disabled={loading}>
                  {loading ? 'Creando...' : 'Crear Sala'}
                </button>
              </div>

              <div className="lobby-divider">O</div>

              {/* UNIRSE A SALA */}
              <div className="lobby-card">
                <h2 className="lobby-card-title">Unirse a Partida</h2>
                <p className="lobby-card-desc">Ingresa el código de 6 letras de una sala existente.</p>

                <form onSubmit={joinRoom} className="lobby-form-group">
                  <label>Código de sala</label>
                  <input
                    type="text"
                    value={joinCode}
                    onChange={e => { setJoinCode(e.target.value.toUpperCase()); setError(''); }}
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
        {toastEl}
      </>
    );
  }

  // ── VISTA SALA ─────────────────────────────────────────────
  const isHost = room?.host_id === user?.id;
  const settings = room?.settings ?? DEFAULT_SETTINGS;
  const playerCount = room?.players?.length ?? 0;
  const canStart = playerCount >= settings.min_players;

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
              <span className="user-icon">{user?.isAnonymous ? '👤' : '★'}</span>
              {user?.username}
              {isHost && <span className="host-nav-badge">ANFITRIÓN</span>}
            </span>
            <button className="btn-leave" onClick={leaveRoom}>Salir</button>
          </div>
        </nav>

        <main className="room-main">
          {error && <div className="lobby-error">{error}</div>}

          {returnedFromGame && (
            <div className="game-over-banner">
              Partida terminada · Listo para jugar de nuevo
            </div>
          )}

          {/* CABECERA DE SALA */}
          <div className="room-header">
            <div className="room-code-box">
              <span className="room-code-label">CÓDIGO DE SALA</span>
              <div className="room-code">{room?.id}</div>
              <button className="copy-btn" onClick={copyCode} title="Copiar código">
                {copied ? '✓ Copiado' : 'Copiar'}
              </button>
            </div>

            <div className="room-info">
              <h1 className="room-title">Sala de Espera</h1>
              <div className="room-meta">
                <span className="room-tag">Anfitrión: {room?.host_username}</span>
                <span className={`room-tag mode-tag-${room?.mode}`}>
                  {room?.mode === 'libre' ? 'Modo Libre' : 'Modo Interrogatorio'}
                </span>
                <span className="room-tag status-tag">
                  {room?.status === 'waiting' ? 'Esperando' : room?.status}
                </span>
                <span className="room-tag settings-tag">🔄 {settings.rounds} rondas</span>
                <span className="room-tag settings-tag">⏱ {settings.answer_duration}s</span>
                <span className="room-tag settings-tag">🗳 {settings.voting_duration}s</span>
              </div>

              {/* Selector de modo — solo para el host */}
              {isHost && (
                <div className="mode-selector">
                  <span className="mode-selector-label">Modo:</span>
                  <button
                    className={`mode-btn ${room?.mode === 'libre' ? 'active' : ''}`}
                    onClick={() => changeMode('libre')}
                    disabled={changingMode}
                  >
                    Libre
                  </button>
                  <button
                    className={`mode-btn ${room?.mode === 'interrogatorio' ? 'active' : ''}`}
                    onClick={() => changeMode('interrogatorio')}
                    disabled={changingMode}
                  >
                    Interrogatorio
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
                  {!canStart && (
                    <p className="start-hint">Necesitas al menos {settings.min_players} jugadores</p>
                  )}
                </>
              ) : (
                <div className="waiting-msg">
                  <span className="loader-dots">●●●</span>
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
                <div className="setting-item">
                  <label className="setting-label">Tiempo respuesta</label>
                  <select
                    className="setting-select"
                    value={settings.answer_duration}
                    onChange={e => changeSettings('answer_duration', +e.target.value)}
                    disabled={savingSettings}
                  >
                    <option value={30}>30 seg</option>
                    <option value={45}>45 seg</option>
                    <option value={60}>60 seg</option>
                    <option value={90}>90 seg</option>
                    <option value={120}>120 seg</option>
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

          {/* ALIAS Y JUGADORES */}
          <div className="players-section">
            <h3 className="players-title">
              Jugadores conectados ({playerCount}/{settings.max_players})
            </h3>
            <p className="players-desc">
              Los alias son secretos hasta que comience la partida. Nadie sabe quién es quién.
            </p>

            {myAlias && (
              <div className="my-alias-card">
                <span className="alias-label">TU ALIAS SECRETO</span>
                <span className="alias-value">{myAlias}</span>
                <span className="alias-hint">Solo tú puedes ver esto</span>
              </div>
            )}

            <div className="players-grid">
              {[...(room?.players ?? [])].sort((a, b) => a.alias.localeCompare(b.alias)).map((p, i) => {
                const isMe = p.user_id === user?.id;
                const playerIsHost = p.user_id === room?.host_id;
                return (
                  <div key={i} className={`player-card ${isMe ? 'is-me' : ''} ${playerIsHost ? 'is-host' : ''}`}>
                    <div className="player-avatar">{i + 1}</div>
                    <div className="player-details">
                      <div className="player-name">
                        Jugador {i + 1}
                        {playerIsHost && <span className="host-badge">HOST</span>}
                      </div>
                      <div className="player-status">
                        {isMe ? 'Tú' : 'Listo'}
                      </div>
                    </div>
                    {isHost && !isMe && !p.is_ai && (
                      <button
                        className="btn-kick"
                        onClick={() => kickPlayer(p.user_id)}
                        title="Expulsar jugador"
                      >
                        ✕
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
          </div>
        </main>
      </div>
      {toastEl}
    </>
  );
}
