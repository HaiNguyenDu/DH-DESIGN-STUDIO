import '@fontsource-variable/inter/opsz.css';
import '@fontsource-variable/jetbrains-mono';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { vi } from './i18n/vi.js';
import './styles/tokens.css';
import './styles/components.css';
import './styles/app.css';
import './styles/comments.css';
import './styles/prototype.css';
import './styles/review.css';

document.title = vi.app.title;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
