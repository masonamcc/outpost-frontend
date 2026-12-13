import {useEffect, useRef, useState} from "react";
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

// Line icons for the tiles (24×24, stroked). Each is drawn twice: small in
// the corner, and large and faint behind the tile as its background.
const TILE_ICONS = {
    discover: <>
        <circle cx={'12'} cy={'12'} r={'2'}/>
        <path d={'M16.24 7.76a6 6 0 0 1 0 8.49M7.76 16.24a6 6 0 0 1 0-8.49M19.07 4.93a10 10 0 0 1 0 14.14M4.93 19.07a10 10 0 0 1 0-14.14'}/>
    </>,
    help: <>
        <circle cx={'12'} cy={'12'} r={'10'}/>
        <path d={'M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3'}/>
        <path d={'M12 17h.01'}/>
    </>,
    servers: <>
        <rect x={'3'} y={'4'} width={'18'} height={'7'} rx={'1.5'}/>
        <rect x={'3'} y={'13'} width={'18'} height={'7'} rx={'1.5'}/>
        <path d={'M7 7.5h.01M7 16.5h.01'}/>
    </>,
    wake: <>
        <path d={'M12 3v8'}/>
        <path d={'M6.34 7.34a8 8 0 1 0 11.32 0'}/>
    </>,
    scripts: <>
        <path d={'M4 17l6-5-6-5'}/>
        <path d={'M12 19h8'}/>
    </>,
}

function TileIcon({name, className}) {
    return (
        <svg className={className} viewBox={'0 0 24 24'} fill={'none'} stroke={'currentColor'} strokeWidth={'2'}
             strokeLinecap={'round'} strokeLinejoin={'round'} aria-hidden={'true'}>
            {TILE_ICONS[name]}
        </svg>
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

// "just now", "4m ago", "2h ago"
function timeAgo(time, now) {
    const minutes = Math.floor((now - time) / 60000)
    if (minutes < 1) return 'just now'
    if (minutes < 60) return `${minutes}m ago`
    return `${Math.floor(minutes / 60)}h ago`
}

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
                        {device.isSelf
                            ? <span className={'discover-tag'}>This server</span>
                            : savedIps.has(device.ip)
                                ? <span className={'discover-tag'}>Saved</span>
                                : canAdd && <button className={'button-small'} onClick={() => addDevice(device)}
                                          disabled={adding !== null}>
                                    {adding === device.ip ? 'Saving…' : 'Save Server'}
                                  </button>}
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

    const saved = (components || []).filter(c => c.ipAddress)
    const wakeable = saved.filter(c => c.macAddress)

    const discoverHint = scanning
        ? 'Scanning…'
        : scan?.error
            ? 'Last scan failed'
            : scan?.scannedAt
                ? `Last scan ${timeAgo(scan.scannedAt, now)}`
                : 'Scan your network'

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
            setScan({...result, scannedAt: Date.now()})
        } catch (err) {
            console.error(err)
            setScan(prev => ({...prev, devices: prev?.devices || [], error: 'Scan failed. Is the Outpost backend running?'}))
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
                </div>

                {screen === 'home' &&
                    <div className={'grid fullwidth has-6-col gap-half home-grid fade-in'}>
                        {can(user, 'discover') &&
                            <InfoTile icon={'discover'} label={'Discover'} onClick={beginDiscover}
                                      busy={scanning}
                                      readout={scanning ? '…' : scan?.devices && !scan.error ? scan.devices.length : null}
                                      hint={discoverHint}/>}
                        <QuickTile className={'home-tile'}>
                            <label>
                                QUICK
                            </label>
                        </QuickTile>
                        {can(user, 'servers', 'ssh') &&
                            <InfoTile icon={'servers'} label={'Servers'} onClick={() => navigate('/servers?view=servers')}
                                      readout={saved.length}
                                      hint={saved.length ? `${plural(saved.length, 'saved device')}` : 'None saved yet'}/>}
                        {can(user, 'wake', 'wol') &&
                            <InfoTile icon={'wake'} label={'Wake'} onClick={() => navigate('/servers?view=wake')}
                                      readout={wakeable.length}
                                      hint={wakeable.length ? `${plural(wakeable.length, 'device')} with a MAC` : 'No MAC addresses yet'}/>}
                        {canSeeScripts &&
                            <InfoTile icon={'scripts'} label={'Scripts'} onClick={() => navigate('/scripts')}
                                      readout={scriptCount}
                                      hint={scriptCount === null ? 'Saved scripts' : scriptCount ? `${plural(scriptCount, 'saved script')}` : 'Write your first'}/>}
                        <InfoTile icon={'help'} label={'Help'} onClick={beginHelp}
                                  readout={docs.length}
                                  hint={'Setup guides'}/>
                    </div>
                }

                {screen === 'discover' &&
                    <DiscoverScreen
                        scan={scan}
                        scanning={scanning}
                        onRescan={runDiscover}
                        components={components}
                        setComponents={setComponents}
                        canAdd={hasAllServers(user)}
                    />
                }

                {screen === 'help' && <HelpScreen/>}

            </section>
        </div>
    )
}

export default Home
