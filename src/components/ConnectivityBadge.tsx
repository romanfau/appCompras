import React from 'react';
import { Cloud, CloudOff, RefreshCw } from 'lucide-react';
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

  let badgeClass: string;
  let icon: React.ReactNode;
  let label: string;
  let fullTitle: string;

  if (!isOnline) {
    badgeClass =
      'bg-amber-100 text-amber-900 border-amber-200/90 hover:bg-amber-50';
    icon = <CloudOff className="w-3.5 h-3.5 shrink-0 text-amber-700" />;
    label = compact ? 'Sin conexión' : 'Sin conexión · Guardado local';
    fullTitle =
      'Sin conexión a internet — los cambios se guardan en este dispositivo y se sincronizarán al recuperar cobertura';
  } else if (hasPendingWrites) {
    badgeClass =
      'bg-emerald-50 text-emerald-900 border-emerald-200/90 hover:bg-white';
    icon = <RefreshCw className="w-3.5 h-3.5 shrink-0 text-emerald-600 animate-spin" />;
    label = compact ? 'Sincronizando' : 'Sincronizando cambios...';
    fullTitle = 'Subiendo cambios guardados offline a Firebase Firestore';
  } else {
    badgeClass =
      'bg-emerald-100 text-emerald-900 border-emerald-200/90 hover:bg-emerald-50';
    icon = <Cloud className="w-3.5 h-3.5 shrink-0 text-emerald-600" />;
    label = compact ? 'En línea' : 'En línea · Sincronizado';
    fullTitle = 'Conectado en tiempo real a Firebase Firestore con caché offline activa';
  }

  const content = (
    <span
      title={fullTitle}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${badgeClass}`}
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
        className="flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded-full cursor-pointer"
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
