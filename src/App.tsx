// src/App.tsx  — Router principal
import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AlertProvider } from './context/AlertContext';
import { AudioProvider } from './context/AudioProvider';
import LandingPage from './pages/Landing';
import LoginPage from './pages/Login';
import AdminPage from './pages/Admin';
import LobbyPage from './pages/Lobby';
import GamePage from './pages/Game';
import type { ReactNode } from 'react';

function ProtectedAdmin({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="splash">Cargando...</div>;
  if (!user || user.role !== 'admin') return <Navigate to="/login?admin=1" replace />;
  return <>{children}</>;
}

function ProtectedPlayer({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="splash">Cargando...</div>;
  if (!user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/admin" element={<ProtectedAdmin><AdminPage /></ProtectedAdmin>} />
      <Route path="/lobby" element={<ProtectedPlayer><LobbyPage /></ProtectedPlayer>} />
      <Route path="/game/:code" element={<ProtectedPlayer><GamePage /></ProtectedPlayer>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AlertProvider>
        <AudioProvider>
          <AppRoutes />
        </AudioProvider>
      </AlertProvider>
    </AuthProvider>
  );
}
