import axios from 'axios';
import { notifyToast } from './toastEvents';
import { shouldClearAuthSession } from './authTokenGuard';

const defaultApiHost = typeof window === 'undefined' ? 'localhost' : window.location.hostname;
const configuredApiBase = import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL || `http://${defaultApiHost}:4000`;
const normalizedApiBase = configuredApiBase.replace(/\/+$/, '');
export const API_BASE_URL = /\/api$/i.test(normalizedApiBase) ? normalizedApiBase : `${normalizedApiBase}/api`;
export const API_ORIGIN = API_BASE_URL.replace(/\/api$/i, '');

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('fkams_token');
  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
    config._fkamsAccessToken = token;
  }
  return config;
});

api.interceptors.response.use(
  (response) => {
    const method = response.config.method?.toLowerCase();
    const isAnswerAutosave = /\/recruitment\/candidate\/examinations\/[^/]+\/answers(?:\?|$)/.test(response.config.url || '');
    if (['post', 'put', 'patch', 'delete'].includes(method)
      && !isAnswerAutosave
      && typeof response.data?.message === 'string') {
      notifyToast(response.data.message, 'success');
    }
    return response;
  },
  (error) => {
    const expiredAuthSession = shouldClearAuthSession(error, localStorage.getItem('fkams_token'));
    if (expiredAuthSession) {
      localStorage.removeItem('fkams_token');
      localStorage.removeItem('fkams_user');
      window.dispatchEvent(new CustomEvent('fkams-auth-expired'));
    }
    if (!error.config?.toastDisabled) {
      const message = expiredAuthSession
        ? 'Your session has expired. Please sign in again.'
        : error.response?.data?.error || error.response?.data?.message || error.message || 'The request could not be completed.';
      notifyToast(message, 'error');
    }
    return Promise.reject(error);
  },
);

export default api;
