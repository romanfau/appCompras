import React from 'react';

export interface SettingsSectionProps {
  id: string;
  /** Optional 1-based section index rendered before the title (e.g. "2. ..."). */
  number?: number;
  title: string;
  subtitle?: string;
  /** Optional right-aligned header control (e.g. sort selector or action button). */
  headerRight?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Consistent heading + content wrapper shared across all Settings sections
 * (both core template cards and app-specific domain sections).
 */
export const SettingsSection: React.FC<SettingsSectionProps> = ({
  id,
  number,
  title,
  subtitle,
  headerRight,
  children,
}) => {
  const fullTitle = typeof number === 'number' ? `${number}. ${title}` : title;

  return (
    <section aria-labelledby={id} className="space-y-2.5">
      <div className={headerRight ? 'flex flex-wrap items-end justify-between gap-2.5' : undefined}>
        <div>
          <h2 id={id} className="text-sm sm:text-base font-bold text-slate-900">
            {fullTitle}
          </h2>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        {headerRight}
      </div>
      {children}
    </section>
  );
};
