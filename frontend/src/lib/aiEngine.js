const isLocalDevelopment = typeof window === 'undefined'
  || ['localhost', '127.0.0.1'].includes(window.location.hostname);
const defaultApiBase = isLocalDevelopment
  ? `http://${typeof window === 'undefined' ? 'localhost' : window.location.hostname}:8001`
  : `${window.location.origin}/ai`;
const configuredApiBase = import.meta.env.VITE_AI_ENGINE_URL;
const usesLocalApiHost = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(configuredApiBase || '');
const resolvedApiBase = !isLocalDevelopment && usesLocalApiHost
  ? `${window.location.origin}/ai`
  : configuredApiBase || defaultApiBase;

export const AI_ENGINE_URL = resolvedApiBase.replace(/\/+$/, '');
