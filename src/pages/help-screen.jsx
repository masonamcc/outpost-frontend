import {useRef, useState} from "react";
import {docs} from "../docs/index.js";

// ---------- A small Markdown renderer ----------
// Covers what the guides in src/docs use: # headings, paragraphs, - and 1.
// lists (with indented code blocks inside), ``` code blocks, | tables |, and
// inline `code`, **bold**, *italic* and [links](url). Builds React elements, so nothing
// is injected as HTML.

function renderInline(text, onDocLink, keyPrefix = '') {
    const parts = []
    const pattern = /`([^`]+)`|\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|\*([^*\s][^*]*)\*/g
    let last = 0
    let match
    while ((match = pattern.exec(text)) !== null) {
        if (match.index > last) parts.push(text.slice(last, match.index))
        const key = `${keyPrefix}${match.index}`
        if (match[1] !== undefined) {
            parts.push(<code key={key}>{match[1]}</code>)
        } else if (match[2] !== undefined) {
            parts.push(<strong key={key}>{renderInline(match[2], onDocLink, `${key}-`)}</strong>)
        } else if (match[5] !== undefined) {
            parts.push(<em key={key}>{match[5]}</em>)
        } else {
            const [, , , label, href] = match
            if (href.startsWith('doc:')) {
                parts.push(<a key={key} href={'#'} onClick={e => {
                    e.preventDefault()
                    onDocLink(href.slice(4))
                }}>{label}</a>)
            } else {
                parts.push(<a key={key} href={href} target={'_blank'} rel={'noreferrer'}>{label}</a>)
            }
        }
        last = pattern.lastIndex
    }
    if (last < text.length) parts.push(text.slice(last))
    return parts
}

const splitRow = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim())

// Markdown text -> a list of blocks: {type, ...}.
function parseBlocks(text) {
    const lines = text.replace(/\r\n/g, '\n').split('\n')
    const blocks = []
    let i = 0

    while (i < lines.length) {
        const line = lines[i]

        if (!line.trim()) { i++; continue }

        const fence = line.match(/^(\s*)```/)
        if (fence) {
            const indent = fence[1].length
            const code = []
            i++
            while (i < lines.length && !lines[i].trim().startsWith('```')) {
                code.push(lines[i].slice(indent))
                i++
            }
            i++ // closing fence
            blocks.push({type: 'code', text: code.join('\n')})
            continue
        }

        const heading = line.match(/^(#{1,3}) (.+)$/)
        if (heading) {
            blocks.push({type: 'heading', level: heading[1].length, text: heading[2]})
            i++
            continue
        }

        if (line.trim().startsWith('|')) {
            const rows = []
            while (i < lines.length && lines[i].trim().startsWith('|')) {
                if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(splitRow(lines[i]))
                i++
            }
            blocks.push({type: 'table', head: rows[0], rows: rows.slice(1)})
            continue
        }

        const listItem = /^(\s*)([-*]|\d+\.) (.*)$/
        if (listItem.test(line)) {
            const ordered = /\d/.test(line.match(listItem)[2])
            const items = []
            while (i < lines.length) {
                const item = lines[i].match(listItem)
                if (item && item[1].length === 0) {
                    items.push({text: item[3], children: []})
                    i++
                } else if (items.length && (lines[i].startsWith('  ') || !lines[i].trim())) {
                    // Indented continuation (e.g. a code block inside an item).
                    // A blank line only continues the list if more indented text follows.
                    if (!lines[i].trim()) {
                        const next = lines.slice(i + 1).find(l => l.trim())
                        if (!next || !(next.startsWith('  ') || listItem.test(next))) break
                    }
                    items.at(-1).children.push(lines[i])
                    i++
                } else {
                    break
                }
            }
            items.forEach(item => { item.blocks = parseBlocks(item.children.join('\n')) })
            blocks.push({type: ordered ? 'ol' : 'ul', items})
            continue
        }

        const paragraph = []
        while (i < lines.length && lines[i].trim() && !/^(#{1,3} |\s*```|\s*\||\s*([-*]|\d+\.) )/.test(lines[i])) {
            paragraph.push(lines[i].trim())
            i++
        }
        blocks.push({type: 'p', text: paragraph.join(' ')})
    }

    return blocks
}

function MarkdownBlocks({blocks, onDocLink}) {
    return blocks.map((block, index) => {
        const inline = (text) => renderInline(text, onDocLink)
        switch (block.type) {
            case 'heading': {
                const Tag = `h${block.level + 1}` // # -> h2: the page already has its own h1
                return <Tag key={index}>{inline(block.text)}</Tag>
            }
            case 'code':
                return <pre key={index} className={'help-code'}><code>{block.text}</code></pre>
            case 'table':
                return (
                    <div key={index} className={'help-table-wrap'}>
                        <table className={'help-table'}>
                            <thead><tr>{block.head.map((cell, c) => <th key={c}>{inline(cell)}</th>)}</tr></thead>
                            <tbody>
                                {block.rows.map((row, r) => (
                                    <tr key={r}>{row.map((cell, c) => <td key={c}>{inline(cell)}</td>)}</tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )
            case 'ul':
            case 'ol': {
                const Tag = block.type
                return (
                    <Tag key={index}>
                        {block.items.map((item, n) => (
                            <li key={n}>
                                {inline(item.text)}
                                <MarkdownBlocks blocks={item.blocks} onDocLink={onDocLink}/>
                            </li>
                        ))}
                    </Tag>
                )
            }
            default:
                return <p key={index}>{inline(block.text)}</p>
        }
    })
}

// ---------- Help screen ----------

// The setup guides: a list of guides beside the one being read.
export default function HelpScreen() {
    const [slug, setSlug] = useState(docs[0]?.slug)
    const articleRef = useRef(null)
    const doc = docs.find(d => d.slug === slug) || docs[0]

    function openDoc(next) {
        if (!docs.some(d => d.slug === next)) return
        setSlug(next)
        articleRef.current?.scrollTo(0, 0)
    }

    if (!doc) return <p className={'stat-detail'}>No guides found.</p>

    return (
        <div className={'help-screen fade-in'}>
            <nav className={'help-nav'} aria-label={'Guides'}>
                {docs.map((d, n) => (
                    <button key={d.slug} type={'button'}
                            className={`help-nav-item${d.slug === doc.slug ? ' is-active' : ''}`}
                            aria-current={d.slug === doc.slug ? 'page' : undefined}
                            onClick={() => openDoc(d.slug)}>
                        <span className={'help-nav-num mono'}>{String(n + 1).padStart(2, '0')}</span>
                        <span>{d.title}</span>
                    </button>
                ))}
            </nav>
            <article ref={articleRef} className={'help-article'}>
                <MarkdownBlocks blocks={parseBlocks(doc.text)} onDocLink={openDoc}/>
            </article>
        </div>
    )
}
