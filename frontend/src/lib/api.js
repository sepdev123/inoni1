import axios from 'axios';
import { notifyToast } from './toastEvents';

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
  if (token && !config.headers.Authorization) config.headers.Authorization = `Bearer ${token}`;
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
    if (error.response?.status === 401 && !error.config?.url?.includes('/auth/')) {
      localStorage.removeItem('fkams_token');
      localStorage.removeItem('fkams_user');
    }
    if (!error.config?.toastDisabled) {
      const message = error.response?.data?.error || error.response?.data?.message || error.message || 'The request could not be completed.';
      notifyToast(message, 'error');
    }
    return Promise.reject(error);
  },
);

export default api;
