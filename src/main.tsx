import { BackendStatus } from './components/BackendStatus'
import { Capacitor } from '@capacitor/core'
import { Browser } from '@capacitor/browser'
import { cleanRetiredMobileFeatures } from './lib/legacyMobileCleanup'
import { NativeAppLock } from './components/NativeAppLock'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

if (import.meta.env.MODE === 'android') {
  document.documentElement.dataset.platform = 'android'
}

void cleanRetiredMobileFeatures().catch(() => {})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <NativeAppLock><BackendStatus openExternal={Capacitor.isNativePlatform() ? url => Browser.open({ url }) : undefined}><App /></BackendStatus></NativeAppLock>
  </StrictMode>,
)
