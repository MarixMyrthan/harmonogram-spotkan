import { NativeAppLock } from './components/NativeAppLock'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

if (import.meta.env.MODE === 'android') {
  document.documentElement.dataset.platform = 'android'
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <NativeAppLock><App /></NativeAppLock>
  </StrictMode>,
)
