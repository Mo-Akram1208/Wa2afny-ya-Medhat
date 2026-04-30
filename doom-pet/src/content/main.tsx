import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './views/App.tsx'
import appStyles from './views/App.css?inline'

function mountApp(): void {
  if (!document.body) return
  if (document.getElementById('doom-pet-host')) return

  const host = document.createElement('div')
  host.id = 'doom-pet-host'
  document.body.appendChild(host)

  const shadowRoot = host.attachShadow({ mode: 'open' })
  const styleTag = document.createElement('style')
  styleTag.textContent = appStyles
  shadowRoot.appendChild(styleTag)
  const mountNode = document.createElement('div')
  shadowRoot.appendChild(mountNode)

  createRoot(mountNode).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

if (document.body) {
  mountApp()
} else {
  document.addEventListener('DOMContentLoaded', mountApp, { once: true })
}
