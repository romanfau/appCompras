import React from 'react';
import { AccountAndSystemCard } from './AccountAndSystemCard';
import { BackupAndDevToolsCard, type BackupAndDevToolsCardProps } from './BackupAndDevToolsCard';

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

export interface CoreSettingsLayoutProps {
  /** Top page title (defaults to "Configuración"). */
  title?: string;
  /** Optional Firestore collection names displayed in Section 1. */
  collections?: readonly string[];
  /**
   * Optional app-specific management sections placed between Section 1
   * (Account, App Identity & System) and the final Backup/Maintenance section.
   * Each render function receives its automatic 1-based section number (2, 3, ...).
   */
  sections?: Array<(sectionNumber: number) => React.ReactNode>;
  /**
   * Optional JSON Backup & Dev Maintenance configuration. When provided, it
   * renders automatically as the final numbered section.
   */
  backup?: Omit<BackupAndDevToolsCardProps, 'sectionNumber'>;
}

/**
 * Reusable template layout for the Settings tab:
 *   1. Account, App Identity (name, version, manifestDescription), Connectivity,
 *      Firebase Infrastructure, Accent Theme & PWA Install.
 *   2..N. App-specific domain management sections (optional, auto-numbered).
 *   N+1. JSON Backup & Dev-only Maintenance Tools (optional, auto-numbered).
 */
export const CoreSettingsLayout: React.FC<CoreSettingsLayoutProps> = ({
  title = 'Configuración',
  collections = [],
  sections = [],
  backup,
}) => {
  const backupSectionNumber = sections.length + 2;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 pt-1">
        <h1 className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900">
          {title}
        </h1>
      </div>

      <div className="space-y-6 max-w-5xl pb-8">
        <AccountAndSystemCard sectionNumber={1} collections={collections} />

        {sections.map((renderSection, index) => (
          <React.Fragment key={index}>{renderSection(index + 2)}</React.Fragment>
        ))}

        {backup && <BackupAndDevToolsCard {...backup} sectionNumber={backupSectionNumber} />}
      </div>
    </div>
  );
};
