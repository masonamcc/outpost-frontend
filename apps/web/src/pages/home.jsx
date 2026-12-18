import {useEffect, useLayoutEffect, useRef, useState} from "react";
import {createPortal} from "react-dom";
import Keyboard from 'react-simple-keyboard'
import 'react-simple-keyboard/build/css/index.css'
import {executeOnTerminal} from "../scripts/server-scripts.js";
import {can, hasAllServers} from "../scripts/access.js";
import {save} from "../scripts/database-scripts.js";
import {processDiscoverResult} from "../scripts/processors/discoverProcessor.js";
import HelpScreen from "./help-screen.jsx";
import {docs} from "../docs/index.js";
import {useNavigate} from "react-router";
import {listScripts} from "../scripts/saved-scripts.js";
import {SHORTCUTS, loadTiles, resetTiles, saveTiles, shortcut} from "../scripts/home-shortcuts.js";
import TileIcon from "../constants/tile-icon.jsx";

// The scope behind the QUICK tile (and its fullscreen view): a plotting grid
// with an accent-coloured sweep, all in CSS (see .quick-fx in global-styles.css).
function QuickFx() {
    return <div className={'quick-fx'} aria-hidden={'true'}/>
}

// Must match the transition length of .quick-overlay in global-styles.css.
const QUICK_EXPAND_MS = 550

// The large QUICK tile. Tapping it grows a copy of the tile from the tile's
// exact position to fill the screen; the X shrinks it back.
// phase: closed -> opening (overlay drawn over the tile) -> open (fullscreen)
//        -> closing (shrinking back over the tile) -> closed
function QuickTile({className, children}) {
    const tileRef = useRef(null)
    const [phase, setPhase] = useState('closed')
    const [rect, setRect] = useState(null)

    function measureTile() {
        const r = tileRef.current.getBoundingClientRect()
        return {top: r.top, left: r.left, width: r.width, height: r.height}
    }

    function open() {
        if (phase !== 'closed') return
        setRect(measureTile())
        setPhase('opening')
        // Wait until the overlay has been drawn at the tile's size, then grow it.
        requestAnimationFrame(() => requestAnimationFrame(() =>
            setPhase(current => current === 'opening' ? 'open' : current)))
    }

    function close() {
        if (phase !== 'open' && phase !== 'opening') return
        setRect(measureTile()) // the tile may have moved (e.g. window resized)
        setPhase('closing')
        // Backup in case the browser skips the transitionend event.
        window.setTimeout(() =>
            setPhase(current => current === 'closing' ? 'closed' : current), QUICK_EXPAND_MS + 200)
    }

    function handleTransitionEnd(e) {
        if (e.target === e.currentTarget && e.propertyName === 'width' && phase === 'closing') {
            setPhase('closed')
        }
    }

    // Esc closes the fullscreen view on a keyboard.
    useEffect(() => {
        if (phase !== 'open') return
        const onKeyDown = (e) => { if (e.key === 'Escape') close() }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [phase]);

    const overlayStyle = phase === 'open'
        ? {top: 0, left: 0, width: '100vw', height: '100vh'}
        : rect

    return (
        <>
            <div
                ref={tileRef}
                className={`${className} quick-tile${phase !== 'closed' ? ' is-lifted' : ''}`}
                role={'button'}
                tabIndex={0}
                aria-label={'Open quick actions'}
                onClick={open}
                onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        open()
                    }
                }}
            >
                <QuickFx/>
                {children}
            </div>

            {phase !== 'closed' && rect && createPortal(
                <div
                    className={`quick-overlay is-${phase}`}
                    style={overlayStyle}
                    onTransitionEnd={handleTransitionEnd}
                    role={'dialog'}
                    aria-modal={'true'}
                    aria-label={'Quick actions'}
                >
                    <QuickFx/>

                    {/* The tile's own label, so the handoff between tile and overlay is seamless. */}
                    <div className={'quick-overlay-label'}>{children}</div>

                    <div className={'quick-overlay-content'}>
                        <h2 className={'quick-prompt'}>What would you like to do?</h2>
                    </div>

                    <button className={'quick-close'} onClick={close} aria-label={'Close'}>
                        <svg width={'22'} height={'22'} viewBox={'0 0 24 24'} fill={'none'} stroke={'currentColor'}
                             strokeWidth={'2.5'} strokeLinecap={'round'} aria-hidden={'true'}>
                            <path d={'M6 6l12 12M18 6L6 18'}/>
                        </svg>
                    </button>
                </div>,
                document.body
            )}
        </>
    )
}

// A Home tile: icon and a live number at the top, the name and a one-line
// hint at the bottom, and the icon again, large and faint, as its background.
function InfoTile({icon, label, readout, hint, busy, onClick}) {
    return (
        <button onClick={onClick} className={`discover-tile info-tile${busy ? ' is-busy' : ''}`}>
            <TileIcon name={icon} className={'tile-watermark'}/>
            <span className={'tile-top'}>
                <TileIcon name={icon} className={'tile-icon'}/>
                {readout !== undefined && readout !== null &&
                    <span className={'tile-readout'}>{readout}</span>}
            </span>
            <span className={'tile-bottom'}>
                <label>{label}</label>
                {hint && <span className={'tile-hint'}>{hint}</span>}
            </span>
        </button>
    )
}

// A tile while customizing Home: what it is, with buttons to move it
// earlier or later, or take it off Home.
// Drag it anywhere on the tile except its buttons to move it (see useTileDrag).
function EditTile({id, first, last, onMove, onRemove, dragging, onDragStart}) {
    const item = shortcut(id)
    return (
        <div className={`home-tile info-tile edit-tile${dragging ? ' is-dragging' : ''}`}
             data-tile-id={id} onPointerDown={(e) => onDragStart(e, id)}
             title={'Drag to move'}>
            <TileIcon name={id} className={'tile-watermark'}/>
            <span className={'tile-top'}>
                <TileIcon name={id} className={'tile-icon'}/>
                <span className={'edit-tile-controls'}>
                    <button type={'button'} className={'btn-ghost button-small'} disabled={first}
                            onClick={() => onMove(-1)} aria-label={`Move ${item.label} earlier`}>◀</button>
                    <button type={'button'} className={'btn-ghost button-small'} disabled={last}
                            onClick={() => onMove(1)} aria-label={`Move ${item.label} later`}>▶</button>
                    <button type={'button'} className={'btn-ghost button-small edit-tile-remove'}
                            onClick={onRemove} aria-label={`Remove ${item.label} from Home`}>✕</button>
                </span>
            </span>
            <span className={'tile-bottom'}>
                <label>{item.label}</label>
                <span className={'tile-hint'}>{item.description}</span>
            </span>
        </div>
    )
}

const FLIP_MS = 160

// Drag-to-reorder for the tiles while customizing, with pointer events so it
// works with a mouse and on touch screens. The dragged tile follows the
// pointer; when it's over another tile it takes that tile's place, and the
// others slide to their new spots (FLIP). The order is saved on release.
// order(ids) shows a new order; commit(ids) saves it.
function useTileDrag(gridRef, tiles, order, commit) {
    const drag = useRef(null) // {id, order, grabX, grabY, tx, ty, x, y, lockUntil}
    const before = useRef(null) // tile positions before a reorder, for FLIP
    const [dragId, setDragId] = useState(null)

    const tileEl = (id) => gridRef.current?.querySelector(`[data-tile-id="${id}"]`)

    // Moves the dragged tile so the point where it was grabbed stays under the pointer.
    function follow() {
        const d = drag.current
        const el = d && tileEl(d.id)
        if (!el) return
        const rect = el.getBoundingClientRect()
        d.tx = d.x - d.grabX - (rect.left - d.tx)
        d.ty = d.y - d.grabY - (rect.top - d.ty)
        el.style.transform = `translate(${d.tx}px, ${d.ty}px)`
    }

    function onMove(e) {
        const d = drag.current
        if (!d) return
        d.x = e.clientX
        d.y = e.clientY
        follow()

        if (timestamp() < d.lockUntil) return // let the last reorder settle first
        const over = document.elementsFromPoint(e.clientX, e.clientY)
            .map(node => node.closest?.('[data-tile-id]'))
            .find(node => node && node.dataset.tileId !== d.id)
        if (!over) return
        const from = d.order.indexOf(d.id)
        const to = d.order.indexOf(over.dataset.tileId)
        if (from < 0 || to < 0) return

        before.current = Object.fromEntries(d.order
            .filter(id => id !== d.id)
            .map(id => [id, tileEl(id)?.getBoundingClientRect()]))
        const next = [...d.order]
        next.splice(from, 1)
        next.splice(to, 0, d.id)
        d.order = next
        d.lockUntil = timestamp() + FLIP_MS
        order(next)
    }

    function onEnd() {
        const d = drag.current
        if (!d) return
        window.removeEventListener('pointermove', d.onMove)
        window.removeEventListener('pointerup', d.onEnd)
        window.removeEventListener('pointercancel', d.onEnd)
        const el = tileEl(d.id)
        if (el) {
            // Glide into its slot.
            el.style.transition = `transform ${FLIP_MS}ms ease`
            el.style.transform = ''
            el.addEventListener('transitionend', () => { el.style.transition = '' }, {once: true})
        }
        commit(d.order)
        drag.current = null
        setDragId(null)
    }

    function start(e, id) {
        if (e.button !== 0 || e.target.closest('button') || drag.current) return
        e.preventDefault()
        const rect = e.currentTarget.getBoundingClientRect()
        drag.current = {
            id, order: tiles, tx: 0, ty: 0, x: e.clientX, y: e.clientY, lockUntil: 0,
            grabX: e.clientX - rect.left, grabY: e.clientY - rect.top, onMove, onEnd,
        }
        setDragId(id)
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onEnd)
        window.addEventListener('pointercancel', onEnd)
    }

    // After a reorder: keep the dragged tile under the pointer, and slide the
    // others from where they were to where they are now.
    useLayoutEffect(() => {
        const old = before.current
        before.current = null
        if (!old) return
        follow()
        for (const [id, rect] of Object.entries(old)) {
            const el = tileEl(id)
            if (!el || !rect) continue
            const now = el.getBoundingClientRect()
            const dx = rect.left - now.left
            const dy = rect.top - now.top
            if (!dx && !dy) continue
            el.style.transition = 'none'
            el.style.transform = `translate(${dx}px, ${dy}px)`
            el.getBoundingClientRect() // apply the starting position before animating
            el.style.transition = `transform ${FLIP_MS}ms ease`
            el.style.transform = ''
            el.addEventListener('transitionend', () => { el.style.transition = '' }, {once: true})
        }
    // Only reacts to reorders; follow and tileEl read refs, so stale copies are fine.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tiles]);

    // Leaving customize mode mid-drag.
    useEffect(() => () => {
        const d = drag.current
        if (!d) return
        window.removeEventListener('pointermove', d.onMove)
        window.removeEventListener('pointerup', d.onEnd)
        window.removeEventListener('pointercancel', d.onEnd)
        drag.current = null
    }, []);

    return {dragId, start}
}

// "just now", "4m ago", "2h ago"
function timeAgo(time, now) {
    const minutes = Math.floor((now - time) / 60000)
    if (minutes < 1) return 'just now'
    if (minutes < 60) return `${minutes}m ago`
    return `${Math.floor(minutes / 60)}h ago`
}

// Outside the component: the React compiler doesn't allow Date.now() inside it.
const timestamp = () => Date.now()

const plural = (n, word) => `${word}${n === 1 ? '' : 's'}`

const newComponentId = () => Date.now()

// Results of a network scan, with an Add button that saves a device to Servers.
function DiscoverScreen({scan, scanning, onRescan, components, setComponents, canAdd}) {
    const [adding, setAdding] = useState(null) // ip being saved
    const [error, setError] = useState('')

    const savedIps = new Set((components || []).map(c => c.ipAddress))

    async function addDevice(device) {
        setAdding(device.ip)
        setError('')
        const next = [...(components || []), {
            id: newComponentId(),
            name: (device.hostname || '').replace(/\.(lan|local|home|lab)$/, '') || device.vendor || device.ip,
            ipAddress: device.ip,
            category: '',
            // Kept for Wake-on-LAN. Randomized (private) MACs change, so they're skipped.
            macAddress: device.mac && !device.privateMac ? device.mac : '',
        }]
        try {
            await save('components', next)
            setComponents(next)
        } catch (err) {
            console.error(err)
            setError(`Could not save ${device.ip}`)
        }
        setAdding(null)
    }

    const devices = scan?.devices || []

    return (
        <div className={'discover-screen flex-column gap-half fade-in'}>
            <div className={'discover-header'}>
                <div className={'discover-summary'}>
                    {scanning
                        ? <span>Scanning {scan?.subnet || 'the local network'}… this takes a few seconds</span>
                        : scan?.error
                            ? <span className={'warning'}>{scan.error}</span>
                            : <span>
                                <strong>{devices.length}</strong> device{devices.length === 1 ? '' : 's'} on <span className={'mono'}>{scan?.subnet}</span>
                                {scan?.iface && <span className={'stat-detail'}> · {scan.iface}</span>}
                              </span>}
                </div>
                <button className={'button-small'} onClick={onRescan} disabled={scanning}>
                    {scanning ? 'Scanning…' : 'Rescan'}
                </button>
            </div>

            {error && <p className={'warning'}>{error}</p>}

            <div className={'discover-list'}>
                {scanning && devices.length === 0 && [0, 1, 2].map(i => (
                    <div key={i} className={'discover-item'}><span className={'skeleton'}/></div>
                ))}

                {devices.map(device => (
                    <div key={device.ip} className={'discover-item'}>
                        <span className={'discover-ip mono'}>{device.ip}</span>
                        <span className={'discover-name'} title={device.vendor || undefined}>
                            {device.hostname || device.vendor || <span className={'stat-detail'}>Unknown device</span>}
                            {device.hostname && device.vendor && <span className={'stat-detail'}> · {device.vendor}</span>}
                        </span>
                        <span className={'discover-mac mono stat-detail'}
                              title={device.privateMac ? 'Randomized (private) MAC address, usually a phone or laptop' : undefined}>
                            {device.mac || '—'}{device.privateMac && ' · private'}
                        </span>
                        {/* One fixed-size slot, so tags and buttons line up row to row. */}
                        <span className={'discover-action'}>
                            {device.isSelf
                                ? <span className={'discover-tag'}>This server</span>
                                : savedIps.has(device.ip)
                                    ? <span className={'discover-tag'}>Saved</span>
                                    : canAdd && <button className={'button-small'} onClick={() => addDevice(device)}
                                              disabled={adding !== null}>
                                        {adding === device.ip ? 'Saving…' : 'Save Server'}
                                      </button>}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    )
}

// Title for a tile the user's groups don't include.

function Home({user, components, setComponents, handleTerminalOutput}) {


    const [value, setValue] = useState('')
    const [show, setShow] = useState(false)
    const [layout, setLayout] = useState('default')
    const [screen, setScreen] = useState('home')

    const [scan, setScan] = useState(null)
    const [scanning, setScanning] = useState(false)

    const navigate = useNavigate()
    const canSeeScripts = can(user, 'scripts', 'scriptsEdit')
    const [scriptCount, setScriptCount] = useState(null) // null = not loaded

    useEffect(() => {
        if (!canSeeScripts) return
        listScripts()
            .then(list => setScriptCount(list.length))
            .catch(err => console.error('listScripts error', err))
    }, [canSeeScripts]);

    // Keeps "last scan 4m ago" current.
    const [now, setNow] = useState(() => Date.now())
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 30000)
        return () => clearInterval(timer)
    }, []);

    // The tiles on Home: shortcut ids, chosen per user (home-shortcuts.jsx).
    // Shortcuts the user's groups don't include are left out.
    const [tileIds, setTileIds] = useState(() => loadTiles(user))
    const tiles = tileIds.filter(id => shortcut(id)?.allowed(user))
    const [customizing, setCustomizing] = useState(false)
    const [picking, setPicking] = useState(false)
    const addable = SHORTCUTS.filter(s => s.allowed(user) && !tiles.includes(s.id))

    const updateTiles = (next) => {
        setTileIds(next)
        saveTiles(user, next)
    }
    const moveTile = (index, step) => {
        const next = [...tiles]
        const [item] = next.splice(index, 1)
        next.splice(index + step, 0, item)
        updateTiles(next)
    }
    const removeTile = (id) => updateTiles(tiles.filter(t => t !== id))

    const gridRef = useRef(null)
    const tileDrag = useTileDrag(gridRef, tiles, setTileIds, (next) => saveTiles(user, next))
    const addTile = (id) => {
        updateTiles([...tiles, id])
        setPicking(false)
    }

    const saved = (components || []).filter(c => c.ipAddress)
    const wakeable = saved.filter(c => c.macAddress)

    const discoverHint = scanning
        ? 'Scanning…'
        : scan?.error
            ? 'Last scan failed'
            : scan?.scannedAt
                ? `Last scan ${timeAgo(scan.scannedAt, now)}`
                : 'Scan your network'

    // The live number and hint on each kind of tile.
    function tileInfo(id) {
        switch (id) {
            case 'discover':
                return {busy: scanning, hint: discoverHint,
                    readout: scanning ? '…' : scan?.devices && !scan.error ? scan.devices.length : null}
            case 'servers':
            case 'savedServers':
                return {readout: saved.length,
                    hint: saved.length ? plural(saved.length, 'saved device') : 'None saved yet'}
            case 'wake':
                return {readout: wakeable.length,
                    hint: wakeable.length ? `${plural(wakeable.length, 'device')} with a MAC` : 'No MAC addresses yet'}
            case 'scripts':
                return {readout: scriptCount,
                    hint: scriptCount === null ? 'Saved scripts' : scriptCount ? plural(scriptCount, 'saved script') : 'Write your first'}
            case 'help':
                return {readout: docs.length, hint: 'Setup guides'}
            default:
                return {hint: shortcut(id).description}
        }
    }

    function openTile(id) {
        const item = shortcut(id)
        if (item.to) navigate(item.to)
        else if (item.screen === 'discover') beginDiscover()
        else if (item.screen === 'help') beginHelp()
    }

    // Screen names, e.g. ['home', 'discover']. The last one is the current screen.
    const [breadcrumb, setBreadcrumb] = useState(['home'])

    const onKeyPress = (button) => {
        if (button === '{shift}' || button === '{lock}') {
            setLayout(layout === 'default' ? 'shift' : 'default')
        }
        if (button === '{enter}') setShow(false)
    }

    const runDiscover = async function () {
        setScanning(true)
        try {
            const response = await executeOnTerminal('discoverDevices')
            const output = await handleTerminalOutput(response)
            const result = processDiscoverResult(output)
            if (!result.error && !result.subnet) result.error = 'Scan failed. See the terminal for details.'
            setScan({...result, scannedAt: timestamp()})
        } catch (err) {
            console.error(err)
            setScan(prev => ({...prev, devices: prev?.devices || [], error: 'Scan failed. Is the Carrier backend running?'}))
        }
        setScanning(false)
    }

    const beginDiscover = function () {
        setScreen('discover')
        updateBreadcrumb('discover')
        if (!scanning) runDiscover()
    }

    const beginHelp = function () {
        setScreen('help')
        updateBreadcrumb('help')
    }

    const updateBreadcrumb = function(crumbName) {
        setBreadcrumb(prev => prev.at(-1) === crumbName ? prev : [...prev, crumbName])
    }

    const previousBreadcrumb = function() {
        if (breadcrumb.length <= 1) return
        const newBreadcrumbArray = breadcrumb.slice(0, -1)
        setBreadcrumb(newBreadcrumbArray)
        setScreen(newBreadcrumbArray.at(-1))
    }

    return (
        <div className={'page home-page'}>
            <section className={' flex-column gap-1 home-actions'}>
                <div className={'breadcrumb-bar'}>
                    <button className={'button-small'}
                        onClick={previousBreadcrumb}
                        disabled={breadcrumb.length <= 1}
                    >
                        Back
                    </button>
                    <p className={'breadcrumb'}>
                        {breadcrumb.map((crumb, index) => (
                            <span key={index} className={index === breadcrumb.length - 1 ? 'current' : ''}>{crumb}</span>
                        ))}
                    </p>
                    {screen === 'home' &&
                        <div className={'breadcrumb-tools'}>
                            {customizing
                                ? <>
                                    <button className={'button-small btn-ghost'}
                                            onClick={() => setTileIds(resetTiles(user))}>Reset</button>
                                    <button className={'button-small btn-primary'}
                                            onClick={() => { setCustomizing(false); setPicking(false) }}>Done</button>
                                  </>
                                : <button className={'button-small'} onClick={() => setCustomizing(true)}>Customize</button>}
                        </div>}
                </div>

                {screen === 'home' && !customizing &&
                    <div className={'grid fullwidth has-3-col gap-half home-grid fade-in'}>
                        {tiles.map(id => id === 'quick'
                            ? <>
                            </>
                            // <QuickTile key={id} className={'home-tile'}>
                            //     <label>QUICK</label>
                            //   </QuickTile>
                            : <InfoTile key={id} icon={id} label={shortcut(id).label}
                                        onClick={() => openTile(id)} {...tileInfo(id)}/>)}
                        {tiles.length === 0 &&
                            <button className={'discover-tile info-tile edit-add-tile'} onClick={() => setCustomizing(true)}>
                                <span className={'edit-add-plus'} aria-hidden={'true'}>+</span>
                                <span className={'tile-bottom'}><label>Add shortcuts</label></span>
                            </button>}
                    </div>
                }

                {screen === 'home' && customizing &&
                    <div ref={gridRef}
                         className={`grid fullwidth has-3-col gap-half home-grid fade-in is-customizing${tileDrag.dragId ? ' is-dragging' : ''}`}>
                        {tiles.map((id, index) => (
                            <EditTile key={id} id={id} first={index === 0} last={index === tiles.length - 1}
                                      onMove={(step) => moveTile(index, step)} onRemove={() => removeTile(id)}
                                      dragging={tileDrag.dragId === id} onDragStart={tileDrag.start}/>
                        ))}
                        {addable.length > 0 &&
                            <button className={'discover-tile info-tile edit-add-tile'} onClick={() => setPicking(true)}>
                                <span className={'edit-add-plus'} aria-hidden={'true'}>+</span>
                                <span className={'tile-bottom'}>
                                    <label>Add</label>
                                    <span className={'tile-hint'}>{addable.length} more available</span>
                                </span>
                            </button>}
                    </div>
                }

                {picking &&
                    <div className={'modal'} onClick={() => setPicking(false)}>
                        <div className={'modal-content flex-column gap-1'} onClick={(e) => e.stopPropagation()}>
                            <div className={'flex space-between'} style={{alignItems: 'center'}}>
                                <h3>Add a shortcut</h3>
                                <button className={'btn-ghost button-small'} onClick={() => setPicking(false)}
                                        aria-label={'Close'}>✕</button>
                            </div>
                            <div className={'shortcut-picker'}>
                                {addable.map(item => (
                                    <button key={item.id} className={'shortcut-option'} onClick={() => addTile(item.id)}>
                                        <TileIcon name={item.id} className={'shortcut-option-icon'}/>
                                        <span>
                                            <strong>{item.label}</strong>
                                            <span className={'stat-detail'}>{item.description}</span>
                                        </span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                }

                {screen === 'discover' &&
                    <DiscoverScreen
                        scan={scan}
                        scanning={scanning}
                        onRescan={runDiscover}
                        components={components}
                        setComponents={setComponents}
                        canAdd={hasAllServers(user) && can(user, 'servers')}
                    />
                }

                {screen === 'help' && <HelpScreen/>}

            </section>
        </div>
    )
}

export default Home
