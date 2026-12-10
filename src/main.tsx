import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import AppErrorBoundary from './components/app-error-boundary'
import { AuthProvider } from './features/auth/components/auth-provider'
import { ToastProvider } from './components/toast-provider'
import { ConfirmDialogProvider } from './components/confirm-dialog-provider'
import './styles.css'

const root = document.getElementById('root')
if (!root) throw new Error('Root element not found')

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <ConfirmDialogProvider>
            <AppErrorBoundary><App /></AppErrorBoundary>
          </ConfirmDialogProvider>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
)
