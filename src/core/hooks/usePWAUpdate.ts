import { useSyncExternalStore } from 'react';
import {
  applyPwaUpdate,
  checkForPwaUpdate,
  dismissPwaUpdate,
  getPwaUpdateState,
  subscribePwaUpdate,
} from '../pwa/pwaUpdateManager';

export function usePWAUpdate() {
  const state = useSyncExternalStore(subscribePwaUpdate, getPwaUpdateState, getPwaUpdateState);
  return {
    ...state,
    applyUpdate: applyPwaUpdate,
    dismissUpdate: dismissPwaUpdate,
    checkForUpdate: checkForPwaUpdate,
  };
}
