/* src/pages/Login.tsx */
import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useAlerts } from '../context/AlertContext';
import './Login.css';

export default function LoginPage() {
  const [params] = useSearchParams();
  const [form, setForm] = useState({ username: '', password: '' });
  const [loading, setLoading] = useState(false);
  const { login, user } = useAuth();
  const { notify } = useAlerts();
  const navigate = useNavigate();
  const isAdmin = params.get('admin') === '1';

  useEffect(() => {
    if (user) navigate(user.role === 'admin' ? '/admin' : '/lobby', { replace: true });
  }, [user, navigate]);

  if (!isAdmin) return <Navigate to="/" replace />;

  const set = (k: 'username' | 'password', v: string) => {
    setForm(f => ({ ...f, [k]: v }));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: form.username, password: form.password }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || 'Error', 'error');
        return;
      }
      if (data.user.role !== 'admin') {
        notify('Este acceso es solo para administradores', 'error');
        return;
      }
      login(data.token, data.user);
      navigate('/admin', { replace: true });
    } catch {
      notify('No se pudo conectar con el servidor', 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-bg" />
      <button className="auth-back" onClick={() => navigate('/')}>← Volver</button>

      <div className="auth-card">
        <div className="auth-logo">
          <span className="logo-dot" />
          THE TURING ARENA
        </div>
        <p className="auth-sub">Acceso de administrador</p>

        <form onSubmit={submit} className="auth-form">
          <label>
            Usuario
            <input
              type="text"
              value={form.username}
              onChange={e => set('username', e.target.value)}
              placeholder="admin"
              autoFocus
              required
            />
          </label>
          <label>
            Contraseña
            <input
              type="password"
              value={form.password}
              onChange={e => set('password', e.target.value)}
              placeholder="••••••••"
              required
            />
          </label>

          <button type="submit" className="auth-submit" disabled={loading}>
            {loading ? 'Cargando...' : 'Entrar'}
          </button>
        </form>

        <p className="auth-hint">Credenciales por defecto: <code>admin</code> / <code>turingarena2024</code></p>
      </div>
    </div>
  );
}
