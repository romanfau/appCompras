import React from 'react';
import { Cloud, CloudOff, RefreshCw, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useShoppingStore } from '../store/useShoppingStore';

interface ConnectivityBadgeProps {
  compact?: boolean;
  onClick?: () => void;
}

export const ConnectivityBadge: React.FC<ConnectivityBadgeProps> = ({
  compact = false,
  onClick,
}) => {
  const isOnline = useOnlineStatus();
  const { hasPendingWrites } = useShoppingStore();

  let icon: React.ReactNode;
  let label: string;
  let fullTitle: string;
  let toneClass: string;

  if (!isOnline) {
    icon = <WifiOff className="w-3.5 h-3.5 shrink-0" />;
    label = compact ? 'Sin conexión' : 'Sin conexión · Guardado local';
    fullTitle =
      'Sin conexión a internet — los cambios se guardan en este dispositivo y se sincronizarán al recuperar cobertura';
    toneClass = 'text-amber-700 bg-amber-50/90 border-amber-200/80';
  } else if (hasPendingWrites) {
    icon = <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />;
    label = compact ? 'Sincronizando' : 'Sincronizando cambios...';
    fullTitle = 'Subiendo cambios guardados offline a Firebase Firestore';
    toneClass = 'text-emerald-700 bg-emerald-50/80 border-emerald-200/70';
  } else {
    icon = <Cloud className="w-3.5 h-3.5 shrink-0" />;
    label = compact ? 'En línea' : 'En línea · Sincronizado';
    fullTitle = 'Conectado en tiempo real a Firebase Firestore con caché offline activa';
    toneClass = 'text-emerald-800 bg-emerald-50/70 border-emerald-200/70';
  }

  const content = (
    <span
      title={fullTitle}
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${toneClass}`}
    >
      {icon}
      <span>{label}</span>
    </span>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="min-h-[36px] flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-lg"
        aria-label={fullTitle}
      >
        {content}
      </button>
    );
  }

  return content;
};

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-amber-50 border-b border-amber-200/90 px-4 py-2 text-xs text-amber-900 flex items-center justify-center gap-2"
    >
      <CloudOff className="w-3.5 h-3.5 shrink-0 text-amber-700" />
      <span>
        <strong>Sin conexión</strong> — los cambios se guardan en este dispositivo y se sincronizarán
        al recuperar internet.
      </span>
    </div>
  );
};
