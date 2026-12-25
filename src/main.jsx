import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css' // Global Styles (Tailwind)
import './styles/j.css' // Board J screens and dark theme
import './styles/app-look.css' // Phone and app: green reel look (2 Dec 2026)
import './styles/dark.css' // Dark theme "Midnight" (5 Dec 2026)
import './styles/polish.css' // Glass + quiet motion (6 Dec 2026)
import './styles/glass-light.css' // Light theme "Daylight glass" (15 Dec 2026)
import './styles/app-speed.css' // Phones and app: no blur, instant pages (25 Dec 2026)
import './firebase' // Initialize Firebase
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary'
import { startFreshBuild } from './utils/freshBuild'
import { Capacitor } from '@capacitor/core'

// Inside the Android app: behave like an app, not a web page (see j.css .in-app).
if (Capacitor.isNativePlatform()) document.documentElement.classList.add('in-app')

// A deploy while a tab is open must not leave a white screen (17 Dec 2026).
startFreshBuild()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
