// src/main.jsx
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary fallbackTitle="cogniraAI encountered a rendering error" reloadOnReset={true}>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
