// The look of the app, picked in Settings and kept in this browser.
//
// <html> gets three attributes:
//   data-theme  the theme's key; its own stylesheet (styles/theme-<key>.css)
//               is scoped to it. Tactical needs none: it is the base styles.
//   data-base   'plain' for themes built on theme-plain.css (which removes the
//               tactical decorations), 'tactical' for those that keep them.
//   data-tone   'light' or 'dark'; light themes share a few fixes in theme-plain.css.
// `swatch` is [page, surface, accent], for the picker's preview.

const THEME_KEY = 'carrier-theme'

// The first one is the default.
export const THEMES = [
    {key: 'studio', label: 'Studio', base: 'plain', tone: 'dark',
        description: 'Modern dashboard: sidebar, KPI header, Geist, blue glow.', swatch: ['#09090b', '#17171b', '#5cbeff']},
    {key: 'studio-light', label: 'Studio Light', base: 'plain', tone: 'light',
        description: 'Studio in daylight: white cards, soft shadows, blue.', swatch: ['#f6f6f8', '#ffffff', '#5cbeff']},
    {key: 'tactical', label: 'Tactical', base: 'tactical', tone: 'dark',
        description: 'Mono caps labels, sharp corners, plotting grid.', swatch: ['#0d0f0e', '#131614', '#5cbeff']},
    {key: 'professional', label: 'Professional', base: 'plain', tone: 'dark',
        description: 'Dark, softer corners, plain type, quiet surfaces.', swatch: ['#0b0d12', '#12151c', '#6891ff']},
    {key: 'enterprise', label: 'Enterprise', base: 'plain', tone: 'light',
        description: 'Light, dense and crisp, with a navy header.', swatch: ['#f2f4f7', '#141a2e', '#0f62fe']},
    {key: 'paper', label: 'Paper', base: 'plain', tone: 'light',
        description: 'Warm and editorial: serif headings, ink and terracotta.', swatch: ['#f6f1e7', '#1f1a14', '#c1502e']},
    {key: 'cozy', label: 'Cozy', base: 'plain', tone: 'dark',
        description: 'Dark pastels, big round corners, pill buttons.', swatch: ['#1e1e2e', '#2e2e42', '#cba6f7']},
    {key: 'minimal', label: 'Minimal', base: 'plain', tone: 'light',
        description: 'Plain and sleek: white, hairlines, black accent.', swatch: ['#fafafa', '#ffffff', '#0a0a0a']},
    {key: 'phosphor', label: 'Phosphor', base: 'tactical', tone: 'dark',
        description: 'Green-screen terminal: all mono, scanlines.', swatch: ['#050805', '#0c170f', '#39ff6a']},
]

export function getTheme() {
    const saved = localStorage.getItem(THEME_KEY)
    return THEMES.some(t => t.key === saved) ? saved : THEMES[0].key
}

export function applyTheme(key = getTheme()) {
    const theme = THEMES.find(t => t.key === key) || THEMES[0]
    const root = document.documentElement
    root.dataset.theme = theme.key
    root.dataset.base = theme.base
    root.dataset.tone = theme.tone
}

export function setTheme(key) {
    localStorage.setItem(THEME_KEY, key)
    applyTheme(key)
}
