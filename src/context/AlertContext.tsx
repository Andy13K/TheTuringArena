import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import './AlertContext.css';

type AlertType = 'info' | 'success' | 'warning' | 'error';

interface AlertItem {
  id: number;
  title: string;
  message: string;
  type: AlertType;
  createdAt: number;
  duration: number;
  confirm?: {
    okText: string;
    cancelText: string;
    resolve: (value: boolean) => void;
  };
}

interface AlertContextValue {
  notify: (message: string, type?: AlertType, title?: string, duration?: number) => void;
  confirmAlert: (message: string, title?: string, okText?: string, cancelText?: string) => Promise<boolean>;
}

const TITLES: Record<AlertType, string> = {
  info: 'AVISO',
  success: 'OPERACION LISTA',
  warning: 'ATENCION',
  error: 'ERROR',
};

const AlertContext = createContext<AlertContextValue | null>(null);

export function AlertProvider({ children }: { children: ReactNode }) {
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [now, setNow] = useState(Date.now());
  const nextId = useRef(1);

  const pushAlert = useCallback((item: AlertItem) => {
    setAlerts(items => {
      const next = [item, ...items];
      for (const dropped of next.slice(4)) dropped.confirm?.resolve(false);
      return next.slice(0, 4);
    });
  }, []);

  const removeAlert = useCallback((id: number) => {
    setAlerts(items => items.filter(item => item.id !== id));
  }, []);

  const notify = useCallback((message: string, type: AlertType = 'info', title = TITLES[type], duration = 4000) => {
    const id = nextId.current++;
    const item: AlertItem = { id, title, message, type, createdAt: Date.now(), duration };
    pushAlert(item);
    window.setTimeout(() => removeAlert(id), duration);
  }, [pushAlert, removeAlert]);

  const confirmAlert = useCallback((message: string, title = 'CONFIRMAR ACCION', okText = 'Confirmar', cancelText = 'Cancelar') => {
    const id = nextId.current++;
    return new Promise<boolean>(resolve => {
      const item: AlertItem = {
        id,
        title,
        message,
        type: 'warning',
        createdAt: Date.now(),
        duration: 0,
        confirm: { okText, cancelText, resolve },
      };
      pushAlert(item);
    });
  }, [pushAlert]);

  const handleConfirm = useCallback((item: AlertItem, value: boolean) => {
    item.confirm?.resolve(value);
    removeAlert(item.id);
  }, [removeAlert]);

  const value = useMemo(() => ({ notify, confirmAlert }), [notify, confirmAlert]);

  useEffect(() => {
    if (!alerts.some(item => !item.confirm)) return;
    const interval = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(interval);
  }, [alerts]);

  return (
    <AlertContext.Provider value={value}>
      {children}
      <div className="global-alert-stack" aria-live="assertive" aria-atomic="false">
        {alerts.map(item => (
          <div className={`global-alert ${item.type}`} key={item.id} role="alert">
            <div className="global-alert-panel">
              <div className="global-alert-copy">
                <span className="global-alert-kicker">{item.title}</span>
                <p>{item.message}</p>
                {item.confirm && (
                  <div className="global-alert-actions">
                    <button className="global-alert-action confirm" onClick={() => handleConfirm(item, true)}>
                      {item.confirm.okText}
                    </button>
                    <button className="global-alert-action cancel" onClick={() => handleConfirm(item, false)}>
                      {item.confirm.cancelText}
                    </button>
                  </div>
                )}
              </div>
              <button className="global-alert-meter" onClick={() => item.confirm ? handleConfirm(item, false) : removeAlert(item.id)} aria-label="Cerrar alerta">
                {item.confirm ? 'X' : Math.max(1, Math.ceil((item.duration - (now - item.createdAt)) / 1000))}
              </button>
            </div>
          </div>
        ))}
      </div>
    </AlertContext.Provider>
  );
}

export function useAlerts() {
  const ctx = useContext(AlertContext);
  if (!ctx) throw new Error('useAlerts debe usarse dentro de AlertProvider');
  return ctx;
}
