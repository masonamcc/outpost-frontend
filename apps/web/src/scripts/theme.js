// The look of the app, picked in Settings and kept in this browser.
//
// <html> gets data-theme, the appearance's key. Studio (dark) is the base
// styles; styles/theme-studio.css adds Studio's look and layout for both
// appearances, and Studio Light's palette.
// `swatch` is [page, surface, accent], for the picker's preview.

const THEME_KEY = 'carrier-theme'

// The first one is the default. A saved key that's no longer listed (one of
// the old themes) falls back to it.
export const THEMES = [
    {key: 'studio', label: 'Studio',
        description: 'Modern dashboard: sidebar, KPI header, Geist, blue glow.', swatch: ['#09090b', '#17171b', '#5cbeff']},
    {key: 'studio-light', label: 'Studio Light',
        description: 'Studio in daylight: white cards, soft shadows, blue.', swatch: ['#f6f6f8', '#ffffff', '#5cbeff']},
]

export function getTheme() {
    const saved = localStorage.getItem(THEME_KEY)
    return THEMES.some(t => t.key === saved) ? saved : THEMES[0].key
}

export function applyTheme(key = getTheme()) {
    const theme = THEMES.find(t => t.key === key) || THEMES[0]
    const root = document.documentElement
    root.dataset.theme = theme.key
}

export function setTheme(key) {
    localStorage.setItem(THEME_KEY, key)
    applyTheme(key)
}
