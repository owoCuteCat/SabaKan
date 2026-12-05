import './styles/globals.css'
import './i18n'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { applyColorScheme } from './hooks/useAppearance'

// 最初の描画より前にダークモードを当てて、白い画面がチラつかないようにする
applyColorScheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
