import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { missingConfig } from './data/api'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {missingConfig ? (
      <div style={{ fontFamily: 'sans-serif', padding: 32, maxWidth: 560 }}>
        <h1>WAN ADVERTISING HUB is not set up</h1>
        <p>This build has no database settings. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in Netlify, then build again. (See HANDOVER.md, section 3.)</p>
      </div>
    ) : (
      <App />
    )}
  </StrictMode>,
)
