import React from 'react';
import {
  AccountAndSystemCard,
  type OfflineQueueStatusConfig,
} from './AccountAndSystemCard';
import { BackupAndDevToolsCard, type BackupAndDevToolsCardProps } from './BackupAndDevToolsCard';

export { SettingsSection, type SettingsSectionProps } from './SettingsSection';

export interface CoreSettingsLayoutProps {
  /** Top page title (defaults to "Configuración"). */
  title?: string;
  /** Optional Firestore collection names displayed in the Account & App card. */
  collections?: readonly string[];
  /** Optional LWW offline queue status & manual sync trigger. */
  offlineQueue?: OfflineQueueStatusConfig;
  /**
   * Optional app-specific management cards placed between the Account/App card
   * and the final Backup & Maintenance card.
   */
  sections?: Array<() => React.ReactNode>;
  /**
   * Optional JSON Backup & Dev Maintenance configuration. When provided, it
   * renders as the final card.
   */
  backup?: BackupAndDevToolsCardProps;
}

/**
 * Reusable 3-tier template layout for the Settings tab (unnumbered cards):
 *   - Account, App Identity, System Status, Firebase Info, LWW Offline Queue, Accent Theme & PWA Guide.
 *   - App-specific domain management card(s).
 *   - JSON Backup & Dev-only Maintenance Tools.
 */
export const CoreSettingsLayout: React.FC<CoreSettingsLayoutProps> = ({
  title = 'Configuración',
  collections = [],
  offlineQueue,
  sections = [],
  backup,
}) => {
  return (
    <div className="space-y-3 sm:space-y-4 pb-8">
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <h1 className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900">
          {title}
        </h1>
      </div>

      <div className="space-y-3.5 sm:space-y-4">
        <AccountAndSystemCard collections={collections} offlineQueue={offlineQueue} />

        {sections.map((renderSection, index) => (
          <React.Fragment key={index}>{renderSection()}</React.Fragment>
        ))}

        {backup && <BackupAndDevToolsCard {...backup} />}
      </div>
    </div>
  );
};
