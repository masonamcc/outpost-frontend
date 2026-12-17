import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import {applyTheme} from './scripts/theme.js'
import {migrateStorage} from './scripts/migrate-storage.js'
import {BrowserRouter} from "react-router";

migrateStorage()
applyTheme() // before the first paint, so the saved look shows straight away

createRoot(document.getElementById('root')).render(
    <StrictMode>
        <BrowserRouter>
            <App />
        </BrowserRouter>
    </StrictMode>
)
