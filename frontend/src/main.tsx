import React from 'react';
import ReactDOM from 'react-dom/client';
import { ExcelImportDialog } from './components/common/ExcelImportDialog';
import { App } from './App';
import { watchWebVersion } from './utils/webVersion';
import './index.css';

watchWebVersion();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <ExcelImportDialog />
  </React.StrictMode>
);
