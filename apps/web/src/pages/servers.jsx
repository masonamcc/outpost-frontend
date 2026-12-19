import '../styles/spacing-styles.css'
import '../styles/indicator-styles.css'
import {pingServer} from "../scripts/server-scripts.js";
import {useState} from "react";
import {useSearchParams} from "react-router";
import Files from "./files.jsx";
import WakeScreen from "./wake-screen.jsx";
import MountScreen from "./mount-screen.jsx";
import {ServerAccessPanel} from "./user-admin.jsx";
import Keyboard from 'react-simple-keyboard'
import {processPingResults} from "../scripts/processors/pingResultProcessor.js";
import {save} from "../scripts/database-scripts.js";
import {can, hasAllServers} from "../scripts/access.js";
import TileIcon from "../constants/tile-icon.jsx";

function PingStatus({waiting, pingStatus}) {
    if (waiting) {
        return (
            <div className={'flex gap-half'} style={{alignItems: 'center'}}>
                <div className={'pending-indicator'}/>
                <p>Pinging…</p>
            </div>
        )
    }
    return (
        <div className={'flex gap-half'} style={{alignItems: 'center'}}>
            <div className={pingStatus ? 'success-indicator' : pingStatus == null ? 'pending-indicator' : 'failed-indicator'}/>
            <p>{pingStatus ? 'Online' : pingStatus == null ? 'Not checked yet' : 'Offline'}</p>
        </div>
    )
}

// New saved components get a timestamp id.
const newComponentId = () => Date.now()

const SCREEN_TITLES = {
    overview: 'My Servers',
    addServer: 'Add a server',
    edit: 'Edit server',
}

const CATEGORIES = ['Server', 'NAS', 'Router', 'Switch', 'Desktop', 'Laptop', 'Other']

// The category options, plus the saved one if it isn't a standard category.
function CategoryOptions({current}) {
    const extra = current && !CATEGORIES.includes(current) ? [current] : []
    return <>
        <option value={''}>No category</option>
        {[...CATEGORIES, ...extra].map(c => <option key={c}>{c}</option>)}
    </>
}

function PingIcon() {
    return (
        <svg width={'14'} height={'14'} viewBox={'0 0 24 24'} fill={'none'} stroke={'currentColor'}
             strokeWidth={'2'} strokeLinecap={'round'} strokeLinejoin={'round'} aria-hidden={'true'}>
            <path d={'M3 12h4l3-8 4 16 3-8h4'}/>
        </svg>
    )
}

// Online dot for a saved server. status: 'online' | 'offline' | 'checking' | undefined (not checked).
const STATUS_TEXT = {online: 'Online', offline: 'Offline', checking: 'Checking…'}
function OnlineDot({status}) {
    const kind = status === 'online' ? 'success' : status === 'offline' ? 'failed' : 'pending'
    const text = STATUS_TEXT[status] || 'Not checked yet'
    return <span className={`${kind}-indicator server-dot${status === 'checking' ? ' is-checking' : ''}`}
                 title={text} role={'img'} aria-label={text}/>
}

// Pings one address without streaming into the terminal. true/false, or
// null when the ping couldn't be run (e.g. no access).
async function pingQuietly(ip) {
    try {
        const response = await pingServer(ip)
        if (!response?.ok) return null
        return processPingResults((await response.text()).split('\n'))
    } catch (err) {
        console.error(err)
        return null
    }
}

// Runs `work` over `items`, at most `limit` at a time.
async function inBatches(items, limit, work) {
    let next = 0
    const worker = async () => {
        while (next < items.length) {
            const item = items[next++]
            await work(item)
        }
    }
    await Promise.all(Array.from({length: Math.min(limit, items.length)}, worker))
}

// "just now", "4m ago", "2h ago"
function timeAgo(time) {
    const minutes = Math.floor((Date.now() - time) / 60000)
    if (minutes < 1) return 'just now'
    if (minutes < 60) return `${minutes}m ago`
    return `${Math.floor(minutes / 60)}h ago`
}

// The SSH username last used for a server, remembered in this browser.
const SSH_USER_KEY = (ip) => `carrier-ssh-user:${ip}`

// The Saved servers view: the list, adding, and editing a server. Each card
// pings its server and opens a live SSH session in the terminal; Edit renames,
// sets the category and removes.
function SavedServers({user, components, setComponents, handleTerminalOutput, appendTerminal, openShell}) {

    // "Manage servers" covers editing, removing and ping; "SSH to servers" sessions.
    const canManage = can(user, 'servers')
    const canAdd = canManage && hasAllServers(user)
    const canSsh = can(user, 'ssh')

    const [screen, setScreen] = useState('overview')
    const [errorMessage, setErrorMessage] = useState('')
    const [notice, setNotice] = useState('')
    const [waiting, setWaiting] = useState(false)
    const [pingStatus, setPingStatus] = useState(null)

    // The server being edited, looked up each render so it's always the saved
    // copy: by id, or by address for servers saved before they had ids.
    const [editKey, setEditKey] = useState(null) // {id, ip}
    const isEditing = (c) => !!editKey && (editKey.id != null ? c.id === editKey.id : c.ipAddress === editKey.ip)
    const editing = (components || []).find(isEditing) || null
    const [editName, setEditName] = useState('')
    const [editCategory, setEditCategory] = useState('')
    const [savingEdit, setSavingEdit] = useState(false)

    // Online status by IP, from Ping All or a single ping.
    const [statuses, setStatuses] = useState({})
    const [pingingAll, setPingingAll] = useState(false)
    const [checkedAt, setCheckedAt] = useState(null)
    const setStatus = (ip, status) => setStatuses(prev => ({...prev, [ip]: status}))

    // Modal: 'ssh' | 'remove' | null
    const [modal, setModal] = useState(null)

    // SSH login, for the server whose card was used
    const [sshTarget, setSshTarget] = useState(null)
    const [sshUser, setSshUser] = useState('')
    const [sshPassword, setSshPassword] = useState('')

    // Add Server Inputs
    const [componentName, setComponentName] = useState('')
    const [componentIp, setComponentIp] = useState('')
    const [componentCategory, setComponentCategory] = useState('')

    const setScreenName = function(screenName) {
        setScreen(screenName)
        setPingStatus(null)
        setErrorMessage('')
        setNotice('')
    }

    const saveComponents = async function(next, failMessage) {
        try {
            await save('components', next)
        } catch (err) {
            console.error(err)
            setErrorMessage(failMessage)
            return false
        }
        setComponents(next)
        return true
    }

    const saveComponent = async function() {
        if (!componentName.trim() || !componentIp.trim()) {
            setErrorMessage('Fill in all info')
            return
        }
        setErrorMessage('')

        const newComponent = {
            id: newComponentId(),
            name: componentName.trim(),
            ipAddress: componentIp.trim(),
            category: componentCategory,
        }
        if (!await saveComponents([...(components || []), newComponent], 'Could not save the server')) return

        setComponentName('')
        setComponentIp('')
        setComponentCategory('')
        setScreenName('overview')
    }

    const openEditor = function (component) {
        setEditKey({id: component.id, ip: component.ipAddress})
        setEditName(component.name || '')
        setEditCategory(component.category || '')
        setScreenName('edit')
    }

    const editChanged = !!editing &&
        (editName.trim() !== (editing.name || '') || editCategory !== (editing.category || ''))

    const saveEdit = async function () {
        if (!editName.trim()) {
            setErrorMessage('The name can\'t be empty')
            return
        }
        setErrorMessage('')
        setNotice('')
        setSavingEdit(true)
        const next = components.map(c => isEditing(c)
            ? {...c, name: editName.trim(), category: editCategory}
            : c)
        if (await saveComponents(next, 'Could not save your changes')) {
            setEditName(editName.trim())
            setNotice('Saved')
        }
        setSavingEdit(false)
    }

    const removeServer = async function() {
        const next = components.filter(c => !isEditing(c))
        if (!await saveComponents(next, 'Could not remove the server')) {
            setModal(null)
            return
        }
        setModal(null)
        setEditKey(null)
        setScreenName('overview')
    }

    const callPingServer = async function(ip) {
        if (!ip) {
            setErrorMessage('Enter an IP address to ping')
            return
        }
        setErrorMessage('')
        setWaiting(true)
        setPingStatus(null)
        try {
            const pingResponse = await pingServer(ip)
            // Streams into the terminal panel and gives back the full output.
            const output = await handleTerminalOutput(pingResponse)
            const online = await processPingResults(output.split('\n'))
            setPingStatus(online)
            setStatus(ip, online ? 'online' : 'offline')
        } catch (err) {
            console.error(err)
            setPingStatus(false)
        } finally {
            setWaiting(false)
        }
    }

    // Pings every saved server, a few at a time, and fills in their dots.
    // Only a one-line summary goes to the terminal.
    const pingAll = async function () {
        const ips = [...new Set((components || []).map(c => c.ipAddress).filter(Boolean))]
        if (!ips.length || pingingAll) return
        setPingingAll(true)
        setStatuses(prev => ({...prev, ...Object.fromEntries(ips.map(ip => [ip, 'checking']))}))

        const results = {}
        await inBatches(ips, 8, async (ip) => {
            const online = await pingQuietly(ip)
            results[ip] = online
            setStatus(ip, online === null ? undefined : online ? 'online' : 'offline')
        })

        const nameOf = (ip) => components.find(c => c.ipAddress === ip)?.name || ip
        const up = ips.filter(ip => results[ip] === true)
        const down = ips.filter(ip => results[ip] === false)
        const failed = ips.filter(ip => results[ip] === null)
        appendTerminal?.([
            `Ping all: ${up.length} of ${ips.length} online`,
            down.length ? `Offline: ${down.map(nameOf).join(', ')}` : '',
            failed.length ? `Couldn't ping: ${failed.map(nameOf).join(', ')}` : '',
        ].filter(Boolean).join('\n'))

        setCheckedAt(Date.now())
        setPingingAll(false)
    }

    const onlineCount = (components || []).filter(c => statuses[c.ipAddress] === 'online').length

    // Ping from a server's card: fills in its dot, and a one-line result goes
    // to the terminal.
    const pingOne = async function (component) {
        const ip = component.ipAddress
        if (!ip || statuses[ip] === 'checking') return
        setStatus(ip, 'checking')
        const online = await pingQuietly(ip)
        setStatus(ip, online === null ? undefined : online ? 'online' : 'offline')
        appendTerminal?.(`Ping ${component.name} (${ip}): ${online === null ? "couldn't ping" : online ? 'online' : 'offline'}`)
    }

    const openSshLogin = function (component) {
        setSshTarget(component)
        setSshUser(localStorage.getItem(SSH_USER_KEY(component.ipAddress)) || sshUser)
        setSshPassword('')
        setModal('ssh')
    }

    // Opens a live session in the terminal drawer; the password goes to the
    // session once and isn't kept here.
    const startSsh = function (e) {
        e.preventDefault()
        if (!sshUser.trim() || !sshTarget) return
        localStorage.setItem(SSH_USER_KEY(sshTarget.ipAddress), sshUser.trim())
        openShell(sshTarget.name, {user: sshUser.trim(), password: sshPassword, ipAddress: sshTarget.ipAddress})
        setSshPassword('')
        setModal(null)
    }

    return (
        <div className={'flex-column gap-1 fade-in'}>
            <div className={'flex space-between gap-half'} style={{alignItems: 'center'}}>
                <h3>{SCREEN_TITLES[screen]}</h3>
                <div className={'flex gap-half'}>
                    <button
                        className={screen === 'overview' ? 'active-tab' : ''}
                        onClick={() => setScreenName('overview')}
                    >Overview</button>
                    {canAdd && <button
                        className={'btn-primary'}
                        onClick={() => setScreenName('addServer')}
                    >Add Server</button>}
                </div>
            </div>

            {screen === 'overview' && canManage && components?.length > 0 &&
                <div className={'server-toolbar'} role={'toolbar'} aria-label={'Server tools'}>
                    <button className={'button-small server-tool'} onClick={pingAll} disabled={pingingAll}>
                        <PingIcon/>
                        {pingingAll ? 'Pinging…' : 'Ping All'}
                    </button>
                    {checkedAt && !pingingAll &&
                        <span className={'server-toolbar-summary'}>
                            <strong>{onlineCount}</strong> of {components.length} online · checked {timeAgo(checkedAt)}
                        </span>}
                </div>}

            <div className={'flex-column gap-1'}>

                {screen === 'overview' &&
                    (components?.length ?
                        <div className={'grid has-4-col gap-half fade-in'}>
                            {components.map((component, index) => (
                                <div className={'list-item server-card'} key={component.id ?? index}>
                                    <div className={'server-card-text'}>
                                        <p className={'list-item-title server-card-title'}>
                                            <OnlineDot status={statuses[component.ipAddress]}/>
                                            {component.name}
                                        </p>
                                        <p className={'stat-detail mono'}>
                                            {component.ipAddress}{component.category ? ` · ${component.category}` : ''}
                                        </p>
                                    </div>
                                    <div className={'server-card-actions'}>
                                        {canManage &&
                                            <button className={'button-small server-tool'}
                                                    disabled={statuses[component.ipAddress] === 'checking'}
                                                    title={`Ping ${component.name}`}
                                                    onClick={() => pingOne(component)}>
                                                <PingIcon/>
                                                {statuses[component.ipAddress] === 'checking' ? 'Pinging…' : 'Ping'}
                                            </button>}
                                        {canSsh &&
                                            <button className={'button-small server-tool'}
                                                    title={`Open an SSH session to ${component.name}`}
                                                    onClick={() => openSshLogin(component)}>
                                                <span className={'server-tool-glyph mono'} aria-hidden={'true'}>{'>_'}</span>
                                                SSH
                                            </button>}
                                        <button className={'button-small server-card-edit'}
                                                onClick={() => openEditor(component)}>
                                            Edit
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                        :
                        <p className={'stat-detail'}>No servers saved yet.{canAdd && ' Use Add Server to add one.'}</p>
                    )
                }

                {screen === 'addServer' && canAdd &&
                    <div className={'flex-column gap-1 fade-in'}>
                        <div className={'grid has-2-col gap-1 form-grid'}>
                            <label>
                                Component IP Address
                                <input
                                    value={componentIp}
                                    placeholder={'IP Address'}
                                    onChange={(e) => setComponentIp(e.target.value)}
                                />
                            </label>
                            <label>
                                Server Name
                                <input
                                    value={componentName}
                                    placeholder={'Server Name'}
                                    onChange={(e) => setComponentName(e.target.value)}
                                />
                            </label>
                            <label>
                                Server Category
                                <select
                                    className={'fullwidth'}
                                    value={componentCategory}
                                    onChange={(e) => setComponentCategory(e.target.value)}
                                >
                                    <CategoryOptions current={componentCategory}/>
                                </select>
                            </label>
                            <div className={'list-item span-2-col'}>
                                <PingStatus waiting={waiting} pingStatus={pingStatus}/>
                            </div>
                        </div>

                        {errorMessage && <p className={'auth-error'}>{errorMessage}</p>}

                        <div className={'flex fullwidth gap-half'} style={{justifyContent: 'flex-end'}}>
                            <button
                                onClick={() => callPingServer(componentIp.trim())}
                                disabled={waiting}
                            >Ping</button>

                            <button
                                className={'btn-primary'}
                                onClick={saveComponent}
                            >Save</button>
                        </div>
                    </div>
                }

                {screen === 'edit' && !editing &&
                    <p className={'stat-detail'}>This server isn't in the saved list any more.</p>}

                {screen === 'edit' && editing &&
                    <div className={'server-edit fade-in'}>
                        {/* Who it is, and whether it answered the last ping. */}
                        <div className={'server-edit-head'}>
                            <div className={'server-edit-id'}>
                                <p className={'list-item-title'}>{editing.name}</p>
                                <p className={'stat-detail mono'}>
                                    {editing.ipAddress}
                                    {editing.macAddress && <> · {editing.macAddress}</>}
                                </p>
                            </div>
                            {editing.category && <span className={'discover-tag'}>{editing.category}</span>}
                            <span className={'server-edit-status'}>
                                <OnlineDot status={statuses[editing.ipAddress]}/>
                                {STATUS_TEXT[statuses[editing.ipAddress]] || 'Not checked yet'}
                            </span>
                        </div>

                        <div className={'server-edit-body'}>
                            <form className={'server-edit-details form-grid'}
                                  onSubmit={(e) => { e.preventDefault(); if (editChanged) saveEdit() }}>
                                <p className={'server-edit-section'}>Details</p>
                                <label>
                                    Name
                                    <input value={editName} readOnly={!canManage}
                                           onChange={(e) => { setEditName(e.target.value); setNotice('') }}/>
                                </label>
                                <label>
                                    Category
                                    <select className={'fullwidth'} value={editCategory} disabled={!canManage}
                                            onChange={(e) => { setEditCategory(e.target.value); setNotice('') }}>
                                        <CategoryOptions current={editing.category}/>
                                    </select>
                                </label>
                                <label>
                                    IP address
                                    <input className={'mono'} value={editing.ipAddress} readOnly
                                           title={'To change the address, remove the server and add it again.'}/>
                                </label>

                                {errorMessage && <p className={'auth-error'}>{errorMessage}</p>}

                                {canManage &&
                                    <div className={'flex gap-half server-edit-save'}>
                                        {notice && !editChanged && <span className={'server-edit-notice'}>{notice}</span>}
                                        <button type={'button'} disabled={!editChanged || savingEdit}
                                                onClick={() => openEditor(editing)}>Revert</button>
                                        <button type={'submit'} className={'btn-primary'}
                                                disabled={!editChanged || savingEdit}>
                                            {savingEdit ? 'Saving…' : 'Save changes'}
                                        </button>
                                    </div>}
                            </form>

                            <div className={'server-edit-actions'}>
                                <p className={'server-edit-section'}>Actions</p>
                                {canManage &&
                                    <button className={'server-action is-danger'} onClick={() => setModal('remove')}>
                                        <span className={'server-action-icon'} aria-hidden={'true'}>
                                            <svg width={'16'} height={'16'} viewBox={'0 0 24 24'} fill={'none'} stroke={'currentColor'}
                                                 strokeWidth={'2'} strokeLinecap={'round'} strokeLinejoin={'round'}>
                                                <path d={'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3'}/>
                                            </svg>
                                        </span>
                                        <span>
                                            <strong>Remove</strong>
                                            <span className={'stat-detail'}>Take it off the saved list</span>
                                        </span>
                                    </button>}
                                {!canManage &&
                                    <p className={'stat-detail'}>Your account can't change this server.</p>}
                            </div>
                        </div>
                    </div>
                }
            </div>

            {modal === 'ssh' && sshTarget &&
                <div className="modal" onClick={() => setModal(null)}>
                    <form className="modal-content flex-column gap-1" onClick={(e) => e.stopPropagation()}
                          onSubmit={startSsh}>
                        <div className={'flex space-between'} style={{alignItems: 'center'}}>
                            <h3>SSH to {sshTarget.name}</h3>
                            <button type={'button'} className={'btn-ghost button-small'}
                                onClick={() => setModal(null)}
                            >✕</button>
                        </div>
                        <p className={'stat-detail'}>
                            Opens a live session to <span className={'mono'}>{sshTarget.ipAddress}</span> in the terminal.
                            The password is used to log in and isn't saved.
                        </p>
                        <div className={'flex gap-half'}>
                            <input
                                value={sshUser}
                                placeholder={'User'}
                                autoFocus={!sshUser}
                                autoComplete={'username'}
                                onChange={(e) => setSshUser(e.target.value)}
                            />
                            <input
                                value={sshPassword}
                                placeholder={'Password'}
                                autoFocus={!!sshUser}
                                autoComplete={'current-password'}
                                onChange={(e) => setSshPassword(e.target.value)}
                                type={'password'}
                            />
                        </div>
                        <div className={'flex'} style={{justifyContent: 'flex-end'}}>
                            <button type={'submit'} className={'btn-primary'} disabled={!sshUser.trim()}>
                                Open session
                            </button>
                        </div>
                    </form>
                </div>
            }

            {modal === 'remove' && editing &&
                <div className="modal" onClick={() => setModal(null)}>
                    <div className="modal-content flex-column gap-1" onClick={(e) => e.stopPropagation()}>
                        <div className={'flex space-between'} style={{alignItems: 'center'}}>
                            <h3>Remove {editing.name}?</h3>
                            <button className={'btn-ghost button-small'}
                                onClick={() => setModal(null)}
                            >✕</button>
                        </div>
                        <p>
                            It comes off the saved list, for everyone. Nothing on the server itself changes,
                            and you can add it again later.
                        </p>
                        <div className={'flex gap-half'} style={{justifyContent: 'flex-end'}}>
                            <button onClick={() => setModal(null)}>Cancel</button>
                            <button className={'warning'} onClick={removeServer}>Remove</button>
                        </div>
                    </div>
                </div>
            }
        </div>
    )
}
// ---------- page ----------

// The views behind the tiles (keep SERVER_FEATURES in access.js in step). `features`: any one of them opens it; `admin`: admins only.
// Tiles the user can't open aren't shown at all. `icon` names a TileIcon; `hint` is the line under the label.
const VIEWS = [
    {key: 'servers', label: 'servers', features: ['servers', 'ssh'], icon: 'servers',
        hint: 'Ping, SSH into and edit your saved machines'},
    {key: 'files', label: 'File explorer', features: ['files'], icon: 'files',
        hint: 'Browse, upload and move files over SSH'},
    {key: 'wake', label: 'Wake', features: ['wake', 'wol'], icon: 'wake',
        hint: 'Power machines on with Wake-on-LAN'},
    // Hidden until the Mount NAS tool is ready.
    // {key: 'mount', label: 'Mount NAS', features: ['mount'], icon: 'mount',
    //     hint: 'Connect a network share to this host'},
    {key: 'access', label: 'Server access', admin: true, icon: 'access',
        hint: 'Choose which groups can use each server'},
]

const allowed = (user, view) => view.admin ? !!user?.isAdmin : can(user, ...view.features)

// Everything server-related: a grid of tiles, each opening a view (like Home's
// Discover). The open view is in the URL (?view=), so back and forward work.
function Servers({user, hostIp, components, setComponents, handleTerminalOutput, appendTerminal, refreshUser, openShell}) {
    const [params, setParams] = useSearchParams()
    const view = VIEWS.find(v => v.key === params.get('view') && allowed(user, v)) || null

    const open = (key) => setParams({view: key})
    const back = () => setParams({})

    return (
        <div className={'page'}>
            {/* File explorer brings its own cards, so it isn't wrapped in one. */}
            <section className={`flex-column gap-1${view?.key === 'files' ? '' : ''}`}>
                <div className={'breadcrumb-bar'}>
                    <button className={'button-small'} onClick={back} disabled={!view}>Back</button>
                    <p className={'breadcrumb'}>
                        <span className={view ? '' : 'current'}>servers</span>
                        {view && <span className={'current'}>{view.label}</span>}
                    </p>
                </div>

                {!view &&
                    <div className={'grid fullwidth has-4-col gap-half home-grid fade-in'}>
                        {VIEWS.filter(v => allowed(user, v)).map(v => (
                            <button key={v.key} className={'discover-tile info-tile'} onClick={() => open(v.key)}>
                                <TileIcon name={v.icon} className={'tile-watermark'}/>
                                <span className={'tile-top'}>
                                    <TileIcon name={v.icon} className={'tile-icon'}/>
                                    {v.key === 'servers' && components?.length > 0 &&
                                        <span className={'tile-readout'}>{components.length}</span>}
                                </span>
                                <span className={'tile-bottom'}>
                                    <label>{v.label}</label>
                                    <span className={'tile-hint'}>{v.hint}</span>
                                </span>
                            </button>
                        ))}
                    </div>}

                {view?.key === 'servers' &&
                    <SavedServers user={user} components={components} setComponents={setComponents}
                                  handleTerminalOutput={handleTerminalOutput} appendTerminal={appendTerminal}
                                  openShell={openShell}/>}
                {view?.key === 'files' && <Files user={user} components={components}/>}
                {view?.key === 'wake' &&
                    <WakeScreen user={user} components={components} setComponents={setComponents}
                                hostIp={hostIp} handleTerminalOutput={handleTerminalOutput}/>}
                {view?.key === 'mount' &&
                    <MountScreen components={components} handleTerminalOutput={handleTerminalOutput}/>}
                {view?.key === 'access' && <ServerAccessPanel refreshUser={refreshUser}/>}
            </section>
        </div>
    )
}

export default Servers
