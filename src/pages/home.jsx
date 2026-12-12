import {useEffect, useId, useRef, useState} from "react";
import {createPortal} from "react-dom";
import Keyboard from 'react-simple-keyboard'
import 'react-simple-keyboard/build/css/index.css'
import {executeOnTerminal} from "../scripts/server-scripts.js";
import {runAction} from "../scripts/api.js";
import {can} from "../scripts/access.js";
import {save} from "../scripts/database-scripts.js";
import {processDiscoverResult} from "../scripts/processors/discoverProcessor.js";
import WakeScreen from "./wake-screen.jsx";

// Values come from shell output as strings; anything non-numeric becomes null.
function toNumber(value) {
    if (value === null || value === undefined || value === '') return null
    const n = Number(value)
    return Number.isFinite(n) ? n : null
}

const mbToGb = (mb) => (mb / 1024).toFixed(1)

// One rolling wave: a path with two identical periods across 1200 units, so
// sliding it left by half its width (one period) loops seamlessly.
const WAVE_PATH = 'M0 100 Q150 40 300 100 T600 100 T900 100 T1200 100 V200 H0 Z'

function QuickWave({className, gradientId}) {
    return (
        <div className={`quick-wave-bob ${className}`}>
            <svg className={'quick-wave'} viewBox={'0 0 1200 200'} preserveAspectRatio={'none'}>
                <path d={WAVE_PATH} fill={`url(#${gradientId})`}/>
            </svg>
        </div>
    )
}

// The moving colors behind the QUICK tile (and its fullscreen view): drifting
// aurora blobs and rolling waves. Pure CSS/SVG animation (see .quick-fx in
// global-styles.css). Gradient ids are unique per copy, since two can be on
// screen at once while the tile expands.
function QuickFx() {
    const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
    const gradient = (name) => `quick-wave-${name}-${uid}`

    return (
        <div className={'quick-fx'} aria-hidden={'true'}>
            <div className={'quick-aurora'}>
                <span className={'quick-blob quick-blob-1'}/>
                <span className={'quick-blob quick-blob-2'}/>
                <span className={'quick-blob quick-blob-3'}/>
                <span className={'quick-blob quick-blob-4'}/>
                <span className={'quick-blob quick-blob-5'}/>
            </div>

            <svg width={0} height={0} style={{position: 'absolute'}}>
                <defs>
                    <linearGradient id={gradient('a')} x1={'0'} x2={'1'} y1={'0'} y2={'0'}>
                        <stop offset={'0%'} stopColor={'#e879f9'}/>
                        <stop offset={'50%'} stopColor={'#22d3ee'}/>
                        <stop offset={'100%'} stopColor={'#e879f9'}/>
                    </linearGradient>
                    <linearGradient id={gradient('b')} x1={'0'} x2={'1'} y1={'0'} y2={'0'}>
                        <stop offset={'0%'} stopColor={'#fb7185'}/>
                        <stop offset={'50%'} stopColor={'#818cf8'}/>
                        <stop offset={'100%'} stopColor={'#fb7185'}/>
                    </linearGradient>
                    <linearGradient id={gradient('c')} x1={'0'} x2={'1'} y1={'0'} y2={'0'}>
                        <stop offset={'0%'} stopColor={'#5eead4'}/>
                        <stop offset={'50%'} stopColor={'#60a5fa'}/>
                        <stop offset={'100%'} stopColor={'#5eead4'}/>
                    </linearGradient>
                </defs>
            </svg>

            <QuickWave className={'quick-wave-1'} gradientId={gradient('a')}/>
            <QuickWave className={'quick-wave-2'} gradientId={gradient('b')}/>
            <QuickWave className={'quick-wave-3'} gradientId={gradient('c')}/>

            <div className={'quick-sheen'}/>
        </div>
    )
}

// Must match the transition length of .quick-overlay in global-styles.css.
const QUICK_EXPAND_MS = 550

// The large QUICK tile. Tapping it grows a copy of the tile from the tile's
// exact position to fill the screen; the circled X shrinks it back.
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

function StatusBadge({serverStatus}) {
    if (serverStatus === null) return <span className={'status-badge'}>Connecting…</span>
    return serverStatus.online
        ? <span className={'status-badge online'}>Online</span>
        : <span className={'status-badge offline'}>Offline</span>
}

// `neutral` meters (e.g. containers running) never turn yellow/red.
function StatCard({label, value, unit, detail, percent, loading, neutral}) {
    const level = neutral ? '' : percent >= 90 ? 'danger' : percent >= 70 ? 'warn' : ''

    return (
        <div className={'card stat-card'}>
            <span className={'stat-label'}>{label}</span>
            <div className={'stat-value'}>
                {loading
                    ? <span className={'skeleton'}/>
                    : <>{value ?? '—'}{value !== null && unit && <span className={'stat-unit'}>{unit}</span>}</>}
            </div>
            {percent !== undefined && (
                <div className={'meter'}>
                    <div
                        className={`meter-fill ${level}`}
                        style={{width: `${Math.min(Math.max(percent ?? 0, 0), 100)}%`}}
                    />
                </div>
            )}
            {detail && <span className={'stat-detail'}>{detail}</span>}
        </div>
    )
}

const newComponentId = () => Date.now()

// Results of a network scan, with an Add button that saves a device to Servers.
function DiscoverScreen({scan, scanning, onRescan, components, setComponents}) {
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
                                : <button className={'button-small'} onClick={() => addDevice(device)}
                                          disabled={adding !== null}>
                                    {adding === device.ip ? 'Adding…' : 'Add'}
                                  </button>}
                    </div>
                ))}
            </div>
        </div>
    )
}

// Title for a tile the user's groups don't include.
const NO_ACCESS = "Your account doesn't have access to this. Ask an admin."

function Home({user, serverStatus, hostIp, components, setComponents, handleTerminalOutput}) {

    const canSeeStats = can(user, 'dashboard')


    const [value, setValue] = useState('')
    const [show, setShow] = useState(false)
    const [layout, setLayout] = useState('default')
    const [screen, setScreen] = useState('home')

    const [cifsInstalled, setCifsInstalled] = useState(null) // null = still checking
    const [scan, setScan] = useState(null)
    const [scanning, setScanning] = useState(false)

    // Screen names, e.g. ['home', 'mount']. The last one is the current screen.
    const [breadcrumb, setBreadcrumb] = useState(['home'])

    const onKeyPress = (button) => {
        if (button === '{shift}' || button === '{lock}') {
            setLayout(layout === 'default' ? 'shift' : 'default')
        }
        if (button === '{enter}') setShow(false)
    }

    const beginMount = async function () {
        setScreen('mount')
        updateBreadcrumb('mount')
        setCifsInstalled(null)
        const response = await runAction('mountCheck')
        // Streams into the terminal panel and gives back the full output.
        const output = await handleTerminalOutput(response)
        setCifsInstalled(output.split('\n').some(line => line.includes('mount.cifs')))
    }

    const runDiscover = async function () {
        setScanning(true)
        try {
            const response = await executeOnTerminal('discoverDevices')
            const output = await handleTerminalOutput(response)
            const result = processDiscoverResult(output)
            if (!result.error && !result.subnet) result.error = 'Scan failed. See the terminal for details.'
            setScan(result)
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

    const beginWake = function () {
        setScreen('wake')
        updateBreadcrumb('wake')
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

    const loading = serverStatus === null
    const offline = serverStatus?.online === false

    const cpu = toNumber(serverStatus?.cpu)
    const memUsed = toNumber(serverStatus?.memUsed)
    const memTotal = toNumber(serverStatus?.memTotal)
    const memPct = memUsed !== null && memTotal ? (memUsed / memTotal) * 100 : null
    const disk = toNumber(serverStatus?.diskPct)
    const running = toNumber(serverStatus?.containersRunning)
    const total = toNumber(serverStatus?.containersTotal)

    return (
        <div className={'page home-page'}>
            {/* Header + stats. On short wide screens this becomes the left column. */}
            <div className={'home-overview'}>
                <div className={'page-header'}>
                    <div>
                        <p className={'eyebrow'}>Host IP</p>
                        <h1 className={'mono'}>{hostIp || '—'}</h1>
                    </div>
                    {canSeeStats && <StatusBadge serverStatus={serverStatus}/>}
                </div>

                {canSeeStats && offline && (
                    <div className={'alert'}>
                        Couldn't load server stats. Make sure the Outpost backend is running, then press Refresh.
                    </div>
                )}

                {!canSeeStats && (
                    <p className={'stat-detail'}>Server stats aren't included in your account's access.</p>
                )}

                {canSeeStats && <section className={'stat-grid'}>
                    <StatCard
                        label={'CPU'}
                        loading={loading}
                        value={cpu !== null ? cpu.toFixed(1) : null}
                        unit={'%'}
                        percent={cpu}
                        detail={'Current usage'}
                    />
                    <StatCard
                        label={'Memory'}
                        loading={loading}
                        value={memUsed !== null ? mbToGb(memUsed) : null}
                        unit={memTotal ? `/ ${mbToGb(memTotal)} GB` : 'GB'}
                        percent={memPct}
                        detail={memPct !== null ? `${Math.round(memPct)}% in use` : 'RAM in use'}
                    />
                    <StatCard
                        label={'Disk'}
                        loading={loading}
                        value={disk}
                        unit={'%'}
                        percent={disk}
                        detail={'Root filesystem'}
                    />
                    <StatCard
                        label={'Containers'}
                        loading={loading}
                        value={running}
                        unit={'running'}
                        percent={running !== null && total ? (running / total) * 100 : null}
                        neutral
                        detail={total !== null ? `${total} total` : 'Docker containers'}
                    />
                </section>}
            </div>

            <section className={'card flex-column gap-1 home-actions'}>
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
                    <div className={'grid fullwidth has-4-col gap-half home-grid fade-in'}>
                        <button onClick={beginDiscover} className={'discover-tile'}
                                disabled={!can(user, 'discover')} title={can(user, 'discover') ? undefined : NO_ACCESS}>
                            <svg className={'tile-icon'} width={'22'} height={'22'} viewBox={'0 0 24 24'} fill={'none'}
                                 stroke={'currentColor'} strokeWidth={'2'} strokeLinecap={'round'} aria-hidden={'true'}>
                                <circle cx={'12'} cy={'12'} r={'2'}/>
                                <path d={'M16.24 7.76a6 6 0 0 1 0 8.49M7.76 16.24a6 6 0 0 1 0-8.49M19.07 4.93a10 10 0 0 1 0 14.14M4.93 19.07a10 10 0 0 1 0-14.14'}/>
                            </svg>
                            <label>
                                DISCOVER
                            </label>
                        </button>
                        <button onClick={beginWake} className={'discover-tile'}
                                disabled={!can(user, 'wake', 'wol')} title={can(user, 'wake', 'wol') ? undefined : NO_ACCESS}>
                            <svg className={'tile-icon'} width={'22'} height={'22'} viewBox={'0 0 24 24'} fill={'none'}
                                 stroke={'currentColor'} strokeWidth={'2'} strokeLinecap={'round'} aria-hidden={'true'}>
                                <path d={'M12 3v8'}/>
                                <path d={'M6.34 7.34a8 8 0 1 0 11.32 0'}/>
                            </svg>
                            <label>
                                WAKE
                            </label>
                        </button>
                        <QuickTile className={'span-2-col span-2-row home-tile'}>
                            <label>
                                QUICK
                            </label>
                        </QuickTile>
                        <button>
                            <label>
                                test
                            </label>
                        </button>
                        <button>
                            <label>
                                test
                            </label>
                        </button>
                        <button className={'span-2-col'}>
                            <label>
                                test
                            </label>
                        </button>
                        <button>
                            <label>
                                test
                            </label>
                        </button>
                        <button
                            onClick={beginMount}
                            disabled={!can(user, 'mount')}
                            title={can(user, 'mount') ? undefined : NO_ACCESS}
                        >
                            <label>
                                mount
                                <br/>
                                NAS
                            </label>
                        </button>
                    </div>
                }

                {screen === 'discover' &&
                    <DiscoverScreen
                        scan={scan}
                        scanning={scanning}
                        onRescan={runDiscover}
                        components={components}
                        setComponents={setComponents}
                    />
                }

                {screen === 'wake' &&
                    <WakeScreen
                        user={user}
                        components={components}
                        setComponents={setComponents}
                        hostIp={hostIp}
                        handleTerminalOutput={handleTerminalOutput}
                    />
                }

                {screen === 'mount' &&
                    <div className={'flex-column gap-1 fade-in'}>

                        <p>"Mounting" attaches a storage device or network share to a folder, so its files show up as part of your normal file tree. </p>

                        {cifsInstalled === null ?
                            <p className={'stat-detail'}>Checking for cifs-utils…</p>
                            : cifsInstalled ?
                            <div className={'flex gap-half'} style={{alignItems: 'center'}}>
                                <div className={'success-indicator'}/>
                                <span>CIFS INSTALLED</span>
                            </div>
                            :
                            <div className={'flex gap-1 space-between'} style={{alignItems: 'center'}}>
                                <p>Looks like you don't have cifs-utils installed. </p>
                                <button className={'button-small'}>Install CIFS</button>
                            </div>
                        }

                        <div className={'grid has-2-col gap-1'}>
                            <div className={'flex-column gap-half'}>
                                <h4>Mount</h4>
                                <select>
                                    {components?.map((component, index) => (
                                        <option key={index}>{component.name}</option>
                                    ))}
                                </select>
                            </div>
                            <div className={'flex-column gap-half'}>
                                <h4>To</h4>
                                <select>
                                    {components?.map((component, index) => (
                                        <option key={index}>{component.name}</option>
                                    ))}
                                </select>
                            </div>
                        </div>
                    </div>
                }
            </section>
        </div>
    )
}

export default Home
