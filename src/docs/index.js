// The setup guides behind the Help tile. Each .md file in this folder is one
// guide, bundled into the app at build time (nothing is fetched at runtime).
// Files are listed in name order, so number them: 01-getting-started.md.
// The first "# " line is the guide's title. Link to another guide with
// [text](doc:02-network).

const files = import.meta.glob('./*.md', {query: '?raw', import: 'default', eager: true})

export const docs = Object.entries(files)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, text]) => {
        const slug = path.replace(/^\.\//, '').replace(/\.md$/, '')
        const title = text.match(/^# (.+)$/m)?.[1].trim() || slug
        return {slug, title, text}
    })
