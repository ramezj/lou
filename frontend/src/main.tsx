import React from 'react'
import {createRoot} from 'react-dom/client'
import './style.css'
import App from './App'

// Inside lou's own window the page is transparent over the system backdrop
// (Acrylic/vibrancy). In a plain browser tab it stays opaque.
const w = window as unknown as { chrome?: { webview?: unknown }; webkit?: { messageHandlers?: unknown } }
if (w.chrome?.webview || w.webkit?.messageHandlers) {
    document.documentElement.classList.add('translucent')
}

const container = document.getElementById('root')

const root = createRoot(container!)

root.render(
    <React.StrictMode>
        <App/>
    </React.StrictMode>
)
