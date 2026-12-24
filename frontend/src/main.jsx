
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';
import { AuthProvider } from './contexts/AuthContext.jsx';

// After a new release, a tab left open may ask for a file that no longer exists. Reload once to get the
// new version. The timestamp stops a loop if the file is really missing.
window.addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem('reloadedAt'));
  if (Date.now() - last < 60_000) return;
  sessionStorage.setItem('reloadedAt', Date.now());
  event.preventDefault();
  window.location.reload();
});

createRoot(document.getElementById('root')).render(
  <AuthProvider>
    <App />
  </AuthProvider>
);
