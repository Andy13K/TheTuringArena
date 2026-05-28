import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { audioService, type AudioPrefs, type AudioScene } from '../services/audioService';
import './AudioProvider.css';

function sceneForPath(pathname: string): AudioScene {
  if (pathname.startsWith('/lobby')) return 'lobby';
  if (pathname.startsWith('/game')) return 'game';
  if (pathname.startsWith('/admin')) return 'none';
  if (pathname.startsWith('/login')) return 'landing';
  return 'landing';
}

export function AudioProvider({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const [prefs, setPrefs] = useState<AudioPrefs>(audioService.getPrefs());
  const [menuOpen, setMenuOpen] = useState(false);
  const inGame = location.pathname.startsWith('/game');

  useEffect(() => audioService.subscribe(setPrefs), []);

  useEffect(() => {
    audioService.startScene(sceneForPath(location.pathname));
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest('.audio-control')) setMenuOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menuOpen]);

  useEffect(() => {
    const unlock = () => audioService.unlock();
    const handlePointerDown = (event: PointerEvent) => {
      unlock();
      const target = event.target as HTMLElement | null;
      const interactive = target?.closest('button, a, [role="button"], select, input[type="submit"]') as HTMLButtonElement | null;
      if (!interactive || interactive.disabled || interactive.getAttribute('aria-disabled') === 'true') return;
      audioService.playSfx('click');
    };
    const handlePointerOver = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      const interactive = target?.closest('button, a, [role="button"]');
      if (interactive) audioService.playHover();
    };

    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    window.addEventListener('pointerover', handlePointerOver, { passive: true });

    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('pointerover', handlePointerOver);
    };
  }, []);

  return (
    <>
      {children}
      <div className={`audio-control ${inGame ? 'in-game' : ''} ${menuOpen ? 'menu-open' : ''}`} aria-label="Controles de audio">
        <button
          className={`audio-toggle ${prefs.enabled ? 'is-on' : 'is-off'}`}
          onClick={() => setMenuOpen(open => !open)}
          title="Abrir controles de audio"
          type="button"
          aria-expanded={menuOpen}
        >
          <span className="audio-speaker" aria-hidden="true">
            <svg viewBox="0 0 24 24" focusable="false">
              <path d="M4 9.5v5h3.6L13 19V5L7.6 9.5H4Z" />
              <path className="audio-wave audio-wave-one" d="M16 9c.8.8 1.2 1.8 1.2 3s-.4 2.2-1.2 3" />
              <path className="audio-wave audio-wave-two" d="M18.5 6.8A7.4 7.4 0 0 1 20.8 12a7.4 7.4 0 0 1-2.3 5.2" />
            </svg>
          </span>
          <span className="audio-status">{prefs.enabled ? 'Audio On' : 'Audio Off'}</span>
        </button>
        <div className="audio-menu">
          <button
            className={prefs.enabled ? 'active' : ''}
            onClick={() => audioService.toggleEnabled()}
            type="button"
          >
            {prefs.enabled ? 'Audio Off' : 'Audio On'}
          </button>
          <button
            className={prefs.music ? 'active' : ''}
            onClick={() => audioService.setMusic(!prefs.music)}
            type="button"
            disabled={!prefs.enabled}
          >
            Musica {prefs.music ? 'On' : 'Off'}
          </button>
          <button
            className={prefs.sfx ? 'active' : ''}
            onClick={() => audioService.setSfx(!prefs.sfx)}
            type="button"
            disabled={!prefs.enabled}
          >
            FX {prefs.sfx ? 'On' : 'Off'}
          </button>
          <label className="audio-volume">
            <span>Intensidad</span>
            <input
              aria-label="Volumen"
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={prefs.volume}
              onChange={e => audioService.setVolume(Number(e.target.value))}
              disabled={!prefs.enabled}
            />
          </label>
        </div>
      </div>
    </>
  );
}
