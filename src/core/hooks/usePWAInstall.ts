import { useEffect, useState } from 'react';

export type ServiceWorkerCacheStatus = 'active' | 'registering' | 'unsupported';

export function usePWAInstall() {
  const [isInstalled, setIsInstalled] = useState(false);
  const [swStatus, setSwStatus] = useState<ServiceWorkerCacheStatus>('registering');

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const handleAppInstalled = () => {
      setIsInstalled(true);
    };

    window.addEventListener('appinstalled', handleAppInstalled);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => {
          if (regs.some((r) => r.active)) {
            setSwStatus('active');
          } else {
            navigator.serviceWorker.ready
              .then(() => setSwStatus('active'))
              .catch(() => setSwStatus('registering'));
          }
        })
        .catch(() => setSwStatus('unsupported'));
    } else {
      setSwStatus('unsupported');
    }

    return () => {
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  return {
    isInstalled,
    swStatus,
  };
}
