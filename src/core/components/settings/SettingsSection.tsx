import React from 'react';

export interface SettingsSectionProps {
  id: string;
  /** Optional leading icon rendered beside the card title. */
  icon?: React.ReactNode;
  title: string;
  subtitle?: string;
  /** Optional right-aligned header control (e.g. summary badge or action). */
  headerRight?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Reusable outer card container shared across all Settings sections
 * (both core template cards and app-specific domain cards).
 */
export const SettingsSection: React.FC<SettingsSectionProps> = ({
  id,
  icon,
  title,
  subtitle,
  headerRight,
  children,
}) => {
  return (
    <section
      aria-labelledby={id}
      className="bg-white p-3.5 sm:p-4 rounded-xl border border-slate-200 shadow-xs space-y-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="min-w-0">
          <h2
            id={id}
            className="font-display text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2"
          >
            {icon}
            <span>{title}</span>
          </h2>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        {headerRight}
      </div>

      <div className="space-y-3">{children}</div>
    </section>
  );
};
