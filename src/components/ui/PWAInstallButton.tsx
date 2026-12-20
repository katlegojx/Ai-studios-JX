import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          compact
            ? 'h-8 px-2.5 rounded-lg border border-[#0e6f4e]/30 dark:border-[#2bb584]/40 bg-[#e7f3ee] dark:bg-[#132b23] text-[#0e6f4e] dark:text-[#2bb584] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#d8ede4] dark:hover:bg-[#18382e] transition-colors whitespace-nowrap shrink-0'
            : 'h-9 px-3.5 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0'
        }
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>{compact ? 'Install' : 'Install app'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            compact
              ? 'h-8 px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-neutral-700 dark:text-neutral-200 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0'
              : 'h-9 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-neutral-800 dark:text-neutral-200 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0'
          }
        >
          <Share className="w-3.5 h-3.5 text-[#0e6f4e] dark:text-[#2bb584] shrink-0" />
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Install on iPhone or iPad"
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#151b19] border border-neutral-200 dark:border-neutral-800 p-5 shadow-2xl space-y-4 animate-merchant-in"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                  Install on iPhone or iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="space-y-2 text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed list-decimal list-inside">
                <li>
                  Tap the <span className="font-semibold text-neutral-900 dark:text-neutral-100">Share</span> icon in the Safari toolbar.
                </li>
                <li>
                  Scroll down and tap{' '}
                  <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                    Add to Home Screen
                  </span>
                  .
                </li>
                <li>
                  Open <span className="font-semibold text-neutral-900 dark:text-neutral-100">Merchant</span> from your home screen for offline cold-room access.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full h-10 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
