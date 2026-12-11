'use client';
import { useEffect, useState } from 'react';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

function isStandalone() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    ('standalone' in navigator && (navigator as Navigator & { standalone?: boolean }).standalone === true)
  );
}

function isIos() {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function registerSw() {
  if (!('serviceWorker' in navigator)) return;
  const base = process.env.NEXT_PUBLIC_BASE_PATH || '';
  navigator.serviceWorker
    .register(`${base}/sw.js`, { scope: `${base}/`, updateViaCache: 'none' })
    .then((reg) => {
      // 열린 탭에서도 주기적으로 새 SW 확인
      reg.update().catch(() => {});
    })
    .catch(() => {
      /* ignore offline/register errors in dev */
    });
}

export default function PwaRegister() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [iosTip, setIosTip] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    registerSw();

    if (isStandalone()) {
      setInstalled(true);
      return;
    }

    const onBip = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setDeferred(null);
      setIosTip(false);
    };
    window.addEventListener('beforeinstallprompt', onBip);
    window.addEventListener('appinstalled', onInstalled);

    if (isIos() && !sessionStorage.getItem('pwa-ios-dismissed')) {
      setIosTip(true);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onBip);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (installed) return null;

  if (deferred) {
    return (
      <button
        type="button"
        className="pwa-install"
        onClick={async () => {
          await deferred.prompt();
          const { outcome } = await deferred.userChoice;
          if (outcome === 'accepted') setDeferred(null);
        }}
      >
        앱으로 설치
      </button>
    );
  }

  if (iosTip) {
    return (
      <div className="pwa-ios-tip" role="status">
        <span>
          홈 화면에 추가: Safari <strong>공유</strong> → <strong>홈 화면에 추가</strong>
        </span>
        <button
          type="button"
          aria-label="닫기"
          onClick={() => {
            sessionStorage.setItem('pwa-ios-dismissed', '1');
            setIosTip(false);
          }}
        >
          ×
        </button>
      </div>
    );
  }

  return null;
}
