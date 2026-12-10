import {useState} from "react";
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
        <div className={'page'}>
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

            <section className={'card flex-column gap-1'}>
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
                        <div className={'span-2-col span-2-row home-tile'}>
                            <label>
                                QUICK
                            </label>
                        </div>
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
