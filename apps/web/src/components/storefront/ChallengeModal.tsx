import React, { useState, useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { CheckoutChallengeProvider } from '@ticketshield/api-client';

export interface ChallengeModalProps {
  onClose: () => void;
  onSuccess: (token: string, provider: CheckoutChallengeProvider) => void;
  onRetry: () => void;
  provider: CheckoutChallengeProvider;
  isSubmitting: boolean;
  retrySeconds: number;
  serverError: string | null;
}

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          callback: (token: string) => void;
          'error-callback'?: () => void;
          'expired-callback'?: () => void;
          language?: string;
          theme?: 'light' | 'dark' | 'auto';
        }
      ) => string;
      reset: (widgetId: string) => void;
      remove: (widgetId: string) => void;
    };
    grecaptcha?: {
      ready: (callback: () => void) => void;
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          callback: (token: string) => void;
          'error-callback'?: () => void;
          'expired-callback'?: () => void;
          theme?: 'light' | 'dark';
        }
      ) => number;
      reset: (widgetId?: number) => void;
    };
  }
}

// Official provider test keys are allowed only during local development.
const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY
  || (import.meta.env.DEV ? '1x00000000000000000000AA' : '');
const RECAPTCHA_SITE_KEY = import.meta.env.VITE_RECAPTCHA_SITE_KEY
  || (import.meta.env.DEV ? '6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI' : '');

export const ChallengeModal: React.FC<ChallengeModalProps> = ({
  onClose, onSuccess, onRetry, provider, isSubmitting, retrySeconds, serverError,
}) => {
  const [secondStep, setSecondStep] = useState(false);
  const [widgetError, setWidgetError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const successRef = useRef(onSuccess);
  useEffect(() => { successRef.current = onSuccess; }, [onSuccess]);

  const cloudflare = provider === 'turnstile' || (provider === 'sequential' && !secondStep);
  const showWidget = !isSubmitting && retrySeconds === 0 && !widgetError && !serverError;
  useEffect(() => {
    if (!showWidget) return;
    const container = containerRef.current;
    if (!container) return;
    const siteKey = cloudflare ? TURNSTILE_SITE_KEY : RECAPTCHA_SITE_KEY;
    if (!siteKey) {
      setWidgetError('Couldn’t load verification.');
      return;
    }
    const mount = document.createElement('div');
    container.appendChild(mount);
    let disposed = false;
    let answered = false;
    let turnstileId: string | undefined;
    let googleId: number | undefined;
    setWidgetError(null);
    const onError = () => {
      if (!disposed && !answered) setWidgetError('Couldn’t load verification.');
    };
    const onExpired = () => {
      if (!disposed && !answered) setWidgetError('Verification expired. Please try again.');
    };
    const answer = (token: string) => {
      if (disposed || answered || !token) return;
      answered = true;
      if (provider === 'sequential' && cloudflare) {
        setSecondStep(true);
      } else {
        successRef.current(token, provider);
      }
    };
    const render = () => {
      if (disposed) return;
      try {
        if (cloudflare && window.turnstile) {
          turnstileId = window.turnstile.render(mount, {
            sitekey: siteKey, theme: 'dark', language: 'en', callback: answer, 'error-callback': onError, 'expired-callback': onExpired,
          });
        } else if (!cloudflare && window.grecaptcha) {
          window.grecaptcha.ready(() => {
            if (disposed || !window.grecaptcha) return;
            try {
              googleId = window.grecaptcha.render(mount, {
                sitekey: siteKey, theme: 'light', callback: answer, 'error-callback': onError, 'expired-callback': onExpired,
              });
            } catch { onError(); }
          });
        } else { onError(); }
      } catch { onError(); }
    };
    const id = cloudflare ? 'cf-turnstile-script' : 'google-recaptcha-script';
    const existing = document.getElementById(id) as HTMLScriptElement | null;
    const script = existing ?? document.createElement('script');
    const loadError = () => { script.remove(); onError(); };
    if (cloudflare ? window.turnstile : window.grecaptcha?.ready) {
      render();
    } else {
      script.addEventListener('load', render);
      script.addEventListener('error', loadError);
      if (!existing) {
        script.id = id;
        script.async = true;
        script.src = cloudflare
          ? 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
          : 'https://www.google.com/recaptcha/api.js?render=explicit&hl=en';
        document.head.appendChild(script);
      }
    }
    return () => {
      disposed = true;
      script.removeEventListener('load', render);
      script.removeEventListener('error', loadError);
      try {
        if (turnstileId !== undefined) window.turnstile?.remove(turnstileId);
        if (googleId !== undefined) window.grecaptcha?.reset(googleId);
      } finally { mount.remove(); }
    };
  }, [cloudflare, provider, showWidget]);

  const retry = () => {
    if (serverError) setSecondStep(false);
    setWidgetError(null);
    onRetry();
  };

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-black/80 flex items-center justify-center p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="verification-title"
        className="w-full max-w-md rounded-2xl border border-white/10 bg-[#111622] p-6 text-white">
        <div className="flex items-center justify-between">
          <h3 id="verification-title" className="font-display font-bold">Verification</h3>
          <button type="button" aria-label="Back to checkout" onClick={onClose} disabled={isSubmitting}
            className="rounded p-1 text-slate-300 hover:text-white disabled:opacity-40"><X size={20} /></button>
        </div>
        {provider === 'sequential' && <p className="mt-2 text-xs text-slate-300">Step {secondStep ? 2 : 1} of 2</p>}
        <div className="min-h-[140px] py-5 flex flex-col items-center justify-center gap-3">
          {showWidget && <div ref={containerRef} />}
          {isSubmitting && <p role="status">Verifying your order…</p>}
          {!isSubmitting && (widgetError || serverError) && (
            <p role="alert" className="text-sm text-center text-slate-200">{widgetError || serverError}</p>
          )}
          {retrySeconds > 0 && <p className="text-sm text-slate-300">Try again in {retrySeconds}s.</p>}
          {!isSubmitting && (widgetError || serverError) && (
            <button type="button" onClick={retry} disabled={retrySeconds > 0}
              className="rounded-lg bg-white/10 px-4 py-2 text-sm font-semibold disabled:opacity-40">Try again</button>
          )}
        </div>
        <div className="flex items-center justify-between border-t border-white/10 pt-4">
          <button type="button" onClick={onClose} disabled={isSubmitting}
            className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:text-white disabled:opacity-40">Back</button>
          {import.meta.env.DEV && showWidget && (
            <div className="flex gap-3 text-xs text-slate-400">
              <button type="button" onClick={() => onSuccess(`simulated_${cloudflare ? 'turnstile' : 'recaptcha'}_${Date.now()}`, provider)}>Simulate Pass (Dev)</button>
              <button type="button" onClick={() => setWidgetError('Verification wasn’t accepted. Please try again.')}>Simulate Fail (Dev)</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
