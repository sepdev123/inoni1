const toastListeners = new Set();
let pendingToast;

export function notifyToast(message, type = 'success') {
  if (typeof window === 'undefined' || typeof message !== 'string' || !message.trim()) return;
  const toast = { message: message.trim(), type: type === 'error' ? 'error' : 'success' };
  if (!toastListeners.size) pendingToast = toast;
  else toastListeners.forEach((listener) => listener(toast));
}

export function subscribeToToasts(listener) {
  toastListeners.add(listener);
  if (pendingToast) {
    listener(pendingToast);
    pendingToast = undefined;
  }
  return () => toastListeners.delete(listener);
}
