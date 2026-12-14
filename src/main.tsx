import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { App } from '@/app/App'
import './index.css'

registerSW({ immediate: true })

const root = document.getElementById('root')
if (!root) {
  throw new Error('Не найден корневой элемент #root')
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
