/* src/pages/Admin.tsx */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import './Admin.css';

type Section = 'dashboard' | 'users' | 'keys' | 'prompts' | 'game-prompts' | 'rooms';

interface UserRow { id: number; username: string; email: string; role: string; created_at: string; last_login: string | null; }
interface Stats {
  totalUsers: number; totalRooms: number; activeRooms: number;
  totalSessions: number; totalAnswers: number; totalVotes: number; topMode: string;
  recentUsers: UserRow[];
}
interface Keys { key1: string; key2: string; key3: string; activeIndex: number; }
interface AIPrompts { master: string; player: string; }
interface GamePromptRow {
  id: number; mode: string; title: string; content: string;
  type: string; duration_seconds: number; is_active: number; order_index: number;
}
interface RoomRow {
  id: string; mode: string; status: string; player_count: number;
  host_username: string; created_at: string;
  current_round?: number; current_phase?: string;
}

const PROMPT_TYPES = ['pregunta', 'debate', 'interrogatorio', 'sospecha', 'creatividad'];
const DURATIONS = [30, 45, 60, 90, 120];
const EMPTY_FORM: Partial<GamePromptRow> = {
  mode: 'libre', title: '', content: '', type: 'pregunta', duration_seconds: 60, order_index: 0,
};

export default function AdminPage() {
  const { token, user, logout } = useAuth();
  const navigate = useNavigate();
  const [section, setSection] = useState<Section>('dashboard');
  const [stats, setStats] = useState<Stats | null>(null);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [keys, setKeys] = useState<Keys>({ key1: '', key2: '', key3: '', activeIndex: 0 });
  const [aiPrompts, setAiPrompts] = useState<AIPrompts>({ master: '', player: '' });
  const [gamePrompts, setGamePrompts] = useState<GamePromptRow[]>([]);
  const [promptFilter, setPromptFilter] = useState<'all' | 'libre' | 'interrogatorio'>('all');
  const [promptForm, setPromptForm] = useState<Partial<GamePromptRow> | null>(null);
  const [savingPrompt, setSavingPrompt] = useState(false);
  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  const api = async (path: string, opts?: RequestInit) => {
    const res = await fetch(path, { ...opts, headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json', ...(opts?.headers || {}) } });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error');
    return data;
  };

  const flash = (m: string, isErr = false) => {
    if (isErr) setErr(m); else setMsg(m);
    setTimeout(() => { setMsg(''); setErr(''); }, 3000);
  };

  useEffect(() => {
    if (!token) return;
    if (section === 'dashboard') api('/api/admin/stats').then(setStats).catch(() => {});
    if (section === 'users') api('/api/admin/users').then(d => setUsers(d.users)).catch(() => {});
    if (section === 'keys') api('/api/admin/keys').then(setKeys).catch(() => {});
    if (section === 'prompts') api('/api/admin/prompts').then(setAiPrompts).catch(() => {});
    if (section === 'game-prompts') api('/api/admin/game-prompts').then(d => setGamePrompts(d.prompts)).catch(() => {});
    if (section === 'rooms') api('/api/admin/rooms').then(d => setRooms(d.rooms)).catch(() => {});
  }, [section, token]);

  async function saveKeys() {
    setLoading(true);
    try { await api('/api/admin/keys', { method: 'PUT', body: JSON.stringify(keys) }); flash('API Keys guardadas ✓'); }
    catch (e: unknown) { flash(e instanceof Error ? e.message : 'Error', true); }
    finally { setLoading(false); }
  }

  async function saveAiPrompts() {
    setLoading(true);
    try { await api('/api/admin/prompts', { method: 'PUT', body: JSON.stringify(aiPrompts) }); flash('Prompts guardados ✓'); }
    catch (e: unknown) { flash(e instanceof Error ? e.message : 'Error', true); }
    finally { setLoading(false); }
  }

  async function deleteUser(id: number) {
    if (!confirm('¿Eliminar este usuario?')) return;
    try { await api(`/api/admin/users/${id}`, { method: 'DELETE' }); setUsers(u => u.filter(x => x.id !== id)); flash('Usuario eliminado'); }
    catch (e: unknown) { flash(e instanceof Error ? e.message : 'Error', true); }
  }

  async function changeRole(id: number, role: string) {
    try { await api(`/api/admin/users/${id}/role`, { method: 'PUT', body: JSON.stringify({ role }) }); setUsers(u => u.map(x => x.id === id ? { ...x, role } : x)); flash('Rol actualizado'); }
    catch (e: unknown) { flash(e instanceof Error ? e.message : 'Error', true); }
  }

  async function saveGamePrompt() {
    if (!promptForm) return;
    if (!promptForm.title?.trim() || !promptForm.content?.trim())
      return flash('Título y contenido son requeridos', true);
    setSavingPrompt(true);
    try {
      if (promptForm.id) {
        await api(`/api/admin/game-prompts/${promptForm.id}`, { method: 'PUT', body: JSON.stringify(promptForm) });
        setGamePrompts(ps => ps.map(p => p.id === promptForm.id ? { ...p, ...promptForm } as GamePromptRow : p));
        flash('Prompt actualizado ✓');
      } else {
        const data = await api('/api/admin/game-prompts', { method: 'POST', body: JSON.stringify(promptForm) });
        setGamePrompts(ps => [...ps, data.prompt]);
        flash('Prompt creado ✓');
      }
      setPromptForm(null);
    } catch (e: unknown) { flash(e instanceof Error ? e.message : 'Error', true); }
    finally { setSavingPrompt(false); }
  }

  async function toggleGamePrompt(id: number) {
    try {
      await api(`/api/admin/game-prompts/${id}/toggle`, { method: 'PUT' });
      setGamePrompts(ps => ps.map(p => p.id === id ? { ...p, is_active: p.is_active ? 0 : 1 } : p));
    } catch (e: unknown) { flash(e instanceof Error ? e.message : 'Error', true); }
  }

  async function deleteGamePrompt(id: number) {
    if (!confirm('¿Eliminar este prompt?')) return;
    try {
      await api(`/api/admin/game-prompts/${id}`, { method: 'DELETE' });
      setGamePrompts(ps => ps.filter(p => p.id !== id));
      flash('Prompt eliminado');
    } catch (e: unknown) { flash(e instanceof Error ? e.message : 'Error', true); }
  }

  async function forceCloseRoom(code: string) {
    if (!confirm(`¿Cerrar la sala ${code}?`)) return;
    try {
      await api(`/api/admin/rooms/${code}`, { method: 'DELETE' });
      setRooms(rs => rs.filter(r => r.id !== code));
      flash('Sala cerrada');
    } catch (e: unknown) { flash(e instanceof Error ? e.message : 'Error', true); }
  }

  const fmt = (d: string | null) => d ? new Date(d).toLocaleDateString('es-GT', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
  const filteredPrompts = promptFilter === 'all' ? gamePrompts : gamePrompts.filter(p => p.mode === promptFilter);

  return (
    <div className="admin-shell">
      <aside className="admin-side">
        <div className="admin-brand">
          <span className="logo-dot" />
          <div><div className="admin-brand-title">THE TURING ARENA</div><div className="admin-brand-sub">Panel de Admin</div></div>
        </div>
        <nav className="admin-nav">
          {([
            ['dashboard', '📊', 'Dashboard'],
            ['users', '👥', 'Usuarios'],
            ['game-prompts', '🎯', 'Prompts Juego'],
            ['rooms', '🏠', 'Salas Activas'],
            ['keys', '🔑', 'API Keys'],
            ['prompts', '🤖', 'Prompts IA'],
          ] as const).map(([s, icon, label]) => (
            <button key={s} className={`admin-nav-item ${section === s ? 'active' : ''}`} onClick={() => setSection(s)}>
              <span>{icon}</span>{label}
            </button>
          ))}
        </nav>
        <div className="admin-side-footer">
          <div className="admin-user-info"><span className="logo-dot small" />{user?.username}<span className="admin-role-tag">ADMIN</span></div>
          <button className="admin-logout" onClick={() => { logout(); navigate('/'); }}>Salir →</button>
        </div>
      </aside>

      <main className="admin-main">
        {msg && <div className="admin-flash ok">{msg}</div>}
        {err && <div className="admin-flash error">{err}</div>}

        {/* ── DASHBOARD ─────────────────────────────────────── */}
        {section === 'dashboard' && (
          <div className="admin-section">
            <h2 className="admin-section-title">Dashboard</h2>
            <div className="stats-grid">
              <div className="stat-card"><div className="stat-card-n">{stats?.totalUsers ?? '—'}</div><div className="stat-card-l">Jugadores</div></div>
              <div className="stat-card"><div className="stat-card-n">{stats?.totalSessions ?? '—'}</div><div className="stat-card-l">Partidas totales</div></div>
              <div className="stat-card accent"><div className="stat-card-n">{stats?.activeRooms ?? '—'}</div><div className="stat-card-l">En curso</div></div>
              <div className="stat-card"><div className="stat-card-n">{stats?.totalAnswers ?? '—'}</div><div className="stat-card-l">Respuestas</div></div>
              <div className="stat-card"><div className="stat-card-n">{stats?.totalVotes ?? '—'}</div><div className="stat-card-l">Votos</div></div>
              <div className="stat-card"><div className="stat-card-n stat-mode">{stats?.topMode ?? '—'}</div><div className="stat-card-l">Modo más usado</div></div>
            </div>
            <h3 className="admin-subtitle">Últimos registros</h3>
            <table className="admin-table">
              <thead><tr><th>#</th><th>Usuario</th><th>Email</th><th>Registro</th><th>Último acceso</th></tr></thead>
              <tbody>
                {(stats?.recentUsers ?? []).map(u => (
                  <tr key={u.id}><td>#{u.id}</td><td>{u.username}</td><td>{u.email}</td><td>{fmt(u.created_at)}</td><td>{fmt(u.last_login)}</td></tr>
                ))}
                {!stats?.recentUsers?.length && <tr><td colSpan={5} className="empty-row">Sin usuarios aún</td></tr>}
              </tbody>
            </table>
          </div>
        )}

        {/* ── USUARIOS ──────────────────────────────────────── */}
        {section === 'users' && (
          <div className="admin-section">
            <h2 className="admin-section-title">Usuarios <span className="count-badge">{users.length}</span></h2>
            <table className="admin-table">
              <thead><tr><th>#</th><th>Usuario</th><th>Email</th><th>Rol</th><th>Registro</th><th>Acciones</th></tr></thead>
              <tbody>
                {users.map(u => (
                  <tr key={u.id}>
                    <td>#{u.id}</td>
                    <td><strong>{u.username}</strong></td>
                    <td>{u.email}</td>
                    <td>
                      <select className="role-select" value={u.role} onChange={e => changeRole(u.id, e.target.value)} disabled={u.id === user?.id}>
                        <option value="player">Jugador</option>
                        <option value="admin">Admin</option>
                      </select>
                    </td>
                    <td>{fmt(u.created_at)}</td>
                    <td>{u.id !== user?.id && <button className="btn-del" onClick={() => deleteUser(u.id)}>Eliminar</button>}</td>
                  </tr>
                ))}
                {!users.length && <tr><td colSpan={6} className="empty-row">Sin usuarios</td></tr>}
              </tbody>
            </table>
          </div>
        )}

        {/* ── GAME PROMPTS ──────────────────────────────────── */}
        {section === 'game-prompts' && (
          <div className="admin-section">
            <h2 className="admin-section-title">
              Prompts de Juego <span className="count-badge">{gamePrompts.length}</span>
            </h2>

            {promptForm !== null ? (
              <div className="gp-form-card">
                <div className="gp-form-title">{promptForm.id ? 'Editar Prompt' : 'Nuevo Prompt'}</div>
                <div className="gp-form-grid">
                  <div className="gp-form-group gp-span-2">
                    <label className="gp-label">Título</label>
                    <input
                      className="gp-input"
                      placeholder="Título del prompt..."
                      value={promptForm.title ?? ''}
                      onChange={e => setPromptForm(f => ({ ...f, title: e.target.value }))}
                    />
                  </div>
                  <div className="gp-form-group">
                    <label className="gp-label">Modo</label>
                    <select className="gp-select" value={promptForm.mode ?? 'libre'} onChange={e => setPromptForm(f => ({ ...f, mode: e.target.value }))}>
                      <option value="libre">Libre</option>
                      <option value="interrogatorio">Interrogatorio</option>
                    </select>
                  </div>
                  <div className="gp-form-group">
                    <label className="gp-label">Tipo</label>
                    <select className="gp-select" value={promptForm.type ?? 'pregunta'} onChange={e => setPromptForm(f => ({ ...f, type: e.target.value }))}>
                      {PROMPT_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </div>
                  <div className="gp-form-group">
                    <label className="gp-label">Duración</label>
                    <select className="gp-select" value={promptForm.duration_seconds ?? 60} onChange={e => setPromptForm(f => ({ ...f, duration_seconds: +e.target.value }))}>
                      {DURATIONS.map(d => <option key={d} value={d}>{d}s</option>)}
                    </select>
                  </div>
                  <div className="gp-form-group">
                    <label className="gp-label">Orden</label>
                    <input
                      type="number" className="gp-input" min={0} max={99}
                      value={promptForm.order_index ?? 0}
                      onChange={e => setPromptForm(f => ({ ...f, order_index: +e.target.value }))}
                    />
                  </div>
                  <div className="gp-form-group gp-span-2">
                    <label className="gp-label">Contenido / Pregunta</label>
                    <textarea
                      className="gp-textarea"
                      placeholder="Escribe el contenido del prompt..."
                      rows={4}
                      value={promptForm.content ?? ''}
                      onChange={e => setPromptForm(f => ({ ...f, content: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="gp-form-actions">
                  <button className="admin-save-btn" onClick={saveGamePrompt} disabled={savingPrompt}>
                    {savingPrompt ? 'Guardando...' : (promptForm.id ? 'Actualizar' : 'Crear Prompt')}
                  </button>
                  <button className="btn-cancel" onClick={() => setPromptForm(null)}>Cancelar</button>
                </div>
              </div>
            ) : (
              <button className="btn-new-prompt" onClick={() => setPromptForm({ ...EMPTY_FORM })}>
                + Nuevo Prompt
              </button>
            )}

            <div className="gp-filter-tabs">
              {(['all', 'libre', 'interrogatorio'] as const).map(f => (
                <button
                  key={f}
                  className={`gp-filter-btn ${promptFilter === f ? 'active' : ''}`}
                  onClick={() => setPromptFilter(f)}
                >
                  {f === 'all' ? 'Todos' : f === 'libre' ? 'Libre' : 'Interrogatorio'}
                  <span className="gp-filter-count">
                    {f === 'all' ? gamePrompts.length : gamePrompts.filter(p => p.mode === f).length}
                  </span>
                </button>
              ))}
            </div>

            <div className="gp-list">
              {filteredPrompts.length === 0 && (
                <div className="empty-row" style={{ padding: 32 }}>Sin prompts en esta categoría</div>
              )}
              {filteredPrompts.map(p => (
                <div key={p.id} className={`gp-row ${!p.is_active ? 'inactive' : ''}`}>
                  <div className="gp-row-main">
                    <div className="gp-row-header">
                      <span className={`gp-mode-badge mode-${p.mode}`}>{p.mode}</span>
                      <span className="gp-type-badge">{p.type}</span>
                      <span className="gp-dur-badge">{p.duration_seconds}s</span>
                      {!p.is_active && <span className="gp-inactive-badge">INACTIVO</span>}
                    </div>
                    <div className="gp-row-title">{p.title}</div>
                    <div className="gp-row-content">{p.content}</div>
                  </div>
                  <div className="gp-row-actions">
                    <button className="btn-edit" onClick={() => setPromptForm({ ...p })}>Editar</button>
                    <button className="btn-toggle" onClick={() => toggleGamePrompt(p.id)}>
                      {p.is_active ? 'Desactivar' : 'Activar'}
                    </button>
                    <button className="btn-del" onClick={() => deleteGamePrompt(p.id)}>Eliminar</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── SALAS ACTIVAS ─────────────────────────────────── */}
        {section === 'rooms' && (
          <div className="admin-section">
            <h2 className="admin-section-title">
              Salas Activas <span className="count-badge">{rooms.length}</span>
            </h2>
            <button className="btn-refresh" onClick={() => api('/api/admin/rooms').then(d => setRooms(d.rooms)).catch(() => {})}>
              ↺ Actualizar
            </button>
            <table className="admin-table" style={{ marginTop: 16 }}>
              <thead>
                <tr>
                  <th>CÓDIGO</th><th>MODO</th><th>ESTADO</th><th>JUGADORES</th>
                  <th>ANFITRIÓN</th><th>RONDA/FASE</th><th>CREADA</th><th>ACCIÓN</th>
                </tr>
              </thead>
              <tbody>
                {rooms.map(r => (
                  <tr key={r.id}>
                    <td><strong className="room-code-cell">{r.id}</strong></td>
                    <td><span className={`gp-mode-badge mode-${r.mode}`}>{r.mode}</span></td>
                    <td><span className={`room-status-badge status-${r.status}`}>{r.status}</span></td>
                    <td>{r.player_count}</td>
                    <td>{r.host_username}</td>
                    <td>{r.current_round ? `R${r.current_round} · ${r.current_phase}` : '—'}</td>
                    <td>{fmt(r.created_at)}</td>
                    <td><button className="btn-del" onClick={() => forceCloseRoom(r.id)}>Cerrar</button></td>
                  </tr>
                ))}
                {!rooms.length && <tr><td colSpan={8} className="empty-row">No hay salas activas</td></tr>}
              </tbody>
            </table>
          </div>
        )}

        {/* ── API KEYS ──────────────────────────────────────── */}
        {section === 'keys' && (
          <div className="admin-section">
            <h2 className="admin-section-title">API Keys de Groq</h2>
            <p className="admin-hint">Ingresa hasta 3 API Keys de cuentas diferentes. El sistema las rotará automáticamente para evitar límites de rate. Obtén tu key en <code>console.groq.com</code></p>
            <div className="keys-form">
              {([['key1', 'Cuenta 1'], ['key2', 'Cuenta 2'], ['key3', 'Cuenta 3']] as const).map(([k, label], i) => (
                <div key={k} className={`key-row ${keys.activeIndex === i ? 'key-active' : ''}`}>
                  <div className="key-label-row">
                    <label className="key-label">{label}</label>
                    {keys.activeIndex === i && <span className="key-badge">ACTIVA</span>}
                  </div>
                  <div className="key-input-row">
                    <input type="password" className="key-input" placeholder="gsk_..." value={keys[k]} onChange={e => setKeys(kk => ({ ...kk, [k]: e.target.value }))} />
                    <button className={`key-set-btn ${keys.activeIndex === i ? 'active' : ''}`} onClick={() => setKeys(kk => ({ ...kk, activeIndex: i }))}>
                      {keys.activeIndex === i ? '✓ Activa' : 'Usar esta'}
                    </button>
                  </div>
                </div>
              ))}
              <button className="admin-save-btn" onClick={saveKeys} disabled={loading}>
                {loading ? 'Guardando...' : 'Guardar API Keys'}
              </button>
            </div>
          </div>
        )}

        {/* ── PROMPTS IA ────────────────────────────────────── */}
        {section === 'prompts' && (
          <div className="admin-section">
            <h2 className="admin-section-title">Prompts IA</h2>
            <p className="admin-hint">Edita los prompts del sistema. Los cambios aplican desde la siguiente partida.</p>
            <div className="prompts-form">
              <label className="prompt-label">
                🎭 IA Maestra (Game Master)
                <span className="prompt-hint">Controla el juego, genera temas y deduce al impostor.</span>
                <textarea className="prompt-textarea" value={aiPrompts.master} onChange={e => setAiPrompts(p => ({ ...p, master: e.target.value }))} rows={12} spellCheck={false} />
              </label>
              <label className="prompt-label">
                🤖 IA Jugadora (Impostor)
                <span className="prompt-hint">Intenta pasar como humano en el chat.</span>
                <textarea className="prompt-textarea" value={aiPrompts.player} onChange={e => setAiPrompts(p => ({ ...p, player: e.target.value }))} rows={16} spellCheck={false} />
              </label>
              <button className="admin-save-btn" onClick={saveAiPrompts} disabled={loading}>
                {loading ? 'Guardando...' : 'Guardar Prompts'}
              </button>
            </div>
          </div>
        )}

      </main>
    </div>
  );
}
