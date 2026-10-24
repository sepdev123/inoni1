import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { ToastViewport } from './lib/toast.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <>
      <App />
      <ToastViewport />
    </>
  </StrictMode>,
)

window.addEventListener('load', () => {
  if (!('serviceWorker' in navigator)) {
    console.info('ServiceWorker is not supported in this browser.');
    return;
  }

  navigator.serviceWorker.register('/service-worker.js')
    .then((registration) => {
      console.info('ServiceWorker registration successful with scope: ', registration.scope);
    })
    .catch((error) => {
      console.error('ServiceWorker registration failed: ', error);
    });
});
