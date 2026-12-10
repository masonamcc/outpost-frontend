import {useEffect, useId, useRef, useState} from "react";
import {createPortal} from "react-dom";
import Keyboard from 'react-simple-keyboard'
import 'react-simple-keyboard/build/css/index.css'
import {executeOnTerminal} from "../scripts/server-scripts.js";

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

function Home({serverStatus, hostIp, components, handleTerminalOutput}) {

    const [value, setValue] = useState('')
    const [show, setShow] = useState(false)
    const [layout, setLayout] = useState('default')
    const [screen, setScreen] = useState('home')

    const [cifsInstalled, setCifsInstalled] = useState(null) // null = still checking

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
        const response = await executeOnTerminal('custom', 'which mount.cifs')
        // Streams into the terminal panel and gives back the full output.
        const output = await handleTerminalOutput(response)
        setCifsInstalled(output.split('\n').some(line => line.includes('mount.cifs')))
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
                    <StatusBadge serverStatus={serverStatus}/>
                </div>

                {offline && (
                    <div className={'alert'}>
                        Couldn't load server stats. Make sure the Outpost backend is running, then press Refresh.
                    </div>
                )}

                <section className={'stat-grid'}>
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
                </section>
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
                        <button>
                            <label>
                                CONFIG
                            </label>
                        </button>
                        <button>
                            <label>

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
                        >
                            <label>
                                mount
                                <br/>
                                NAS
                            </label>
                        </button>
                    </div>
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
