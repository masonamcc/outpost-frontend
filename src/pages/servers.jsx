import '../styles/spacing-styles.css'
import '../styles/indicator-styles.css'
import {addAServer, executeOnTerminal, pingServer} from "../scripts/server-scripts.js";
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

function ServerIcon() {
    return (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
             strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="7" rx="1.5"/>
            <rect x="3" y="13" width="18" height="7" rx="1.5"/>
            <path d="M7 7.5h.01M7 16.5h.01"/>
        </svg>
    )
}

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
    overview: 'Saved servers',
    addServer: 'Add a server',
    edit: 'Edit server',
}

// The Saved servers view: the list, adding, editing, SSH and ping.
function SavedServers({user, components, setComponents, handleTerminalOutput}) {

    // "Manage servers" covers add/remove/ping; "SSH to servers" the SSH button.
    const canManage = can(user, 'servers')
    const canAdd = canManage && hasAllServers(user)
    const canSsh = can(user, 'ssh')

    const [screen, setScreen] = useState('overview')
    const [errorMessage, setErrorMessage] = useState('')
    const [waiting, setWaiting] = useState(false)
    const [pingStatus, setPingStatus] = useState(null)
    const [componentToEdit, setComponentToEdit] = useState(null)

    // Modal
    const [openModal, setOpenModal] = useState(null)
    const [modalScreen, setModalScreen] = useState('')
    const [focusedComponent, setFocusedComponent] = useState(null)

    const modalControl = function(boolean, screenValue, component) {
        setOpenModal(boolean)
        setModalScreen(screenValue)
        setFocusedComponent(component)
    }

    // SSH
    const [sshUser, setSshUser] = useState('')
    const [sshPassword, setSshPassword] = useState('')

    // Add Server Inputs
    const [componentName, setComponentName] = useState('')
    const [componentIp, setComponentIp] = useState('')
    const [componentCategory, setComponentCategory] = useState('')

    const saveComponent = async function() {

        console.log("Saving server")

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

        const next = [...(components || []), newComponent];

        try {
            await save('components', next);
        } catch (err) {
            setErrorMessage('Could not save component');
            console.error(err);
            return;
        }

        setComponents(next);
        setComponentName('')
        setComponentIp('')
        setComponentCategory('')
        setPingStatus(null)
        setScreenName('overview')
    }

    const editComponentFunc = function (component) {
        setScreenName('edit');
        setComponentToEdit(component)
    }

    const deleteComponent = async function() {
        const updatedComponents = components.filter(comp =>
            focusedComponent?.id !== undefined ? comp.id !== focusedComponent.id : comp !== focusedComponent)

        try {
            await save("components", updatedComponents)
        } catch (err) {
            setErrorMessage('Could not remove component');
            console.error(err);
            return;
        }

        setComponents(updatedComponents)
        modalControl(false)
        setComponentToEdit(null)
        setScreenName('overview')
    }

    const callPingServer = async function(ip) {
        if (!ip) {
            setErrorMessage('Enter an IP address to ping')
            return
        }
        console.log('callingPingServer', ip)
        setErrorMessage('')
        setWaiting(true)
        setPingStatus(null)
        try {
            const pingResponse = await pingServer(ip)
            // Streams into the terminal panel and gives back the full output.
            const output = await handleTerminalOutput(pingResponse)
            setPingStatus(await processPingResults(output.split('\n')))
        } catch (err) {
            console.error(err)
            setPingStatus(false)
        } finally {
            setWaiting(false)
        }
    }

    const callAddComponent = async function(componentName, ipAddress) {
        console.log('Calling function')
        const response = await addAServer(componentName, ipAddress)
        if (response) {
            console.log(response)
        }
    }

    const setScreenName = function(screenName) {
        setScreen(screenName)
        setPingStatus(null)
        setErrorMessage('')
    }

    const ssh = async function () {
        console.log('SSH started')
        const sshCreds = {
            user: sshUser,
            password: sshPassword,
            ipAddress: focusedComponent?.ipAddress
        }
        modalControl(false)
        setSshPassword('')
        const response = await executeOnTerminal('ssh', sshCreds)
        await handleTerminalOutput(response)
    }

    return (
        <div className={'flex-column gap-1 fade-in'}>
            <div className={'flex space-between gap-half'} style={{alignItems: 'center'}}>
                <h3>{screen === 'edit' && componentToEdit ? componentToEdit.name : SCREEN_TITLES[screen]}</h3>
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

            <div className={'flex-column gap-1'}>

                {screen === 'overview' &&
                    (components?.length ?
                        <div className={'grid has-2-col gap-half fade-in'}>
                            {components.map((component, index) => (
                                <div className={'list-item flex space-between'} key={component.id ?? index}>
                                    <div>
                                        <p className={'list-item-title'}>{component.name}</p>
                                        <p className={'stat-detail mono'}>
                                            {component.ipAddress}{component.category ? ` · ${component.category}` : ''}
                                        </p>
                                    </div>
                                    <button className={'button-small'}
                                            onClick={() => editComponentFunc(component)}
                                    >
                                        Edit
                                    </button>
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
                                    <option value={''}>Select a Category</option>
                                    <option>Server</option>
                                    <option>NAS</option>
                                    <option>Router</option>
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

                {screen === 'edit' && componentToEdit &&
                    <div className={'grid has-3-col gap-1 fade-in form-grid'}>
                        <div className={'span-2-col flex-column gap-1'}>
                            <label>
                                Name
                                <input value={componentToEdit.name} readOnly/>
                            </label>
                            <label>
                                IP Address
                                <input value={componentToEdit.ipAddress} readOnly/>
                            </label>
                            <div className={'list-item'}>
                                <PingStatus waiting={waiting} pingStatus={pingStatus}/>
                            </div>
                            {errorMessage && <p className={'auth-error'}>{errorMessage}</p>}
                        </div>
                        <div className={'flex-column gap-half'}>
                            {canSsh && <button
                                onClick={() => modalControl(true, 'ssh', componentToEdit)}
                            >
                                SSH
                            </button>}
                            {canManage && <button
                                onClick={() => callPingServer(componentToEdit.ipAddress)}
                                disabled={waiting}
                            >
                                Ping
                            </button>}
                            {canManage && <button
                                className={'warning'}
                                onClick={() => modalControl(true, 'remove', componentToEdit)}
                            >
                                Remove
                            </button>}
                        </div>
                    </div>
                }
            </div>

            {openModal && modalScreen === 'ssh' &&
                <div className="modal" onClick={() => modalControl(false)}>
                    <div className="modal-content flex-column gap-1" onClick={(e) => e.stopPropagation()}>
                        <div className={'flex space-between'} style={{alignItems: 'center'}}>
                            <h3>SSH to {focusedComponent?.name}</h3>
                            <button className={'btn-ghost button-small'}
                                onClick={() => modalControl(false)}
                            >✕</button>
                        </div>
                        <div className={'flex gap-half'}>
                            <input
                                value={sshUser}
                                placeholder={'User'}
                                onChange={(e) => setSshUser(e.target.value)}
                            />
                            <input
                                value={sshPassword}
                                placeholder={'Password'}
                                onChange={(e) => setSshPassword(e.target.value)}
                                type={'password'}
                            />
                        </div>
                        <div className={'flex'} style={{justifyContent: 'flex-end'}}>
                            <button
                                className={'btn-primary'}
                                onClick={ssh}
                                disabled={!sshUser}
                            >Connect</button>
                        </div>
                    </div>
                </div>
            }

            {openModal && modalScreen === 'remove' &&
                <div className="modal" onClick={() => modalControl(false)}>
                    <div className="modal-content flex-column gap-1" onClick={(e) => e.stopPropagation()}>
                        <div className={'flex space-between'} style={{alignItems: 'center'}}>
                            <h3>Remove {focusedComponent?.name}?</h3>
                            <button className={'btn-ghost button-small'}
                                onClick={() => modalControl(false)}
                            >✕</button>
                        </div>
                        <p>
                            This will remove this component from saved components.
                            Are you sure?
                        </p>
                        <div className={'flex gap-half'} style={{justifyContent: 'flex-end'}}>
                            <button onClick={() => modalControl(false)}>Cancel</button>
                            <button
                                className={'warning'}
                                onClick={deleteComponent}
                            >Confirm</button>
                        </div>
                    </div>
                </div>
            }
        </div>
    )
}
// ---------- page ----------

function TileIcon({children}) {
    return (
        <svg className={'tile-icon'} width={'22'} height={'22'} viewBox={'0 0 24 24'} fill={'none'}
             stroke={'currentColor'} strokeWidth={'2'} strokeLinecap={'round'} strokeLinejoin={'round'} aria-hidden={'true'}>
            {children}
        </svg>
    )
}

// The views behind the tiles (keep SERVER_FEATURES in access.js in step). `features`: any one of them opens it; `admin`: admins only (hidden for others).
const VIEWS = [
    {key: 'servers', label: 'servers', features: ['servers', 'ssh'],
        icon: <><rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01"/></>},
    {key: 'files', label: 'File explorer', features: ['files'],
        icon: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>},
    {key: 'wake', label: 'Wake', features: ['wake', 'wol'],
        icon: <><path d="M12 3v8"/><path d="M6.34 7.34a8 8 0 1 0 11.32 0"/></>},
    {key: 'mount', label: 'Mount NAS', features: ['mount'],
        icon: <><path d="M4 6h16v5H4zM4 13h16v5H4z"/><path d="M8 8.5h.01M8 15.5h.01M12 18v3M9 21h6"/></>},
    {key: 'access', label: 'Server access', admin: true,
        icon: <><path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/></>},
]

const NO_ACCESS = "Your account doesn't have access to this. Ask an admin."
const allowed = (user, view) => view.admin ? !!user?.isAdmin : can(user, ...view.features)

// Everything server-related: a grid of tiles, each opening a view (like Home's
// Discover). The open view is in the URL (?view=), so back and forward work.
function Servers({user, hostIp, components, setComponents, handleTerminalOutput, refreshUser}) {
    const [params, setParams] = useSearchParams()
    const view = VIEWS.find(v => v.key === params.get('view') && allowed(user, v)) || null

    const open = (key) => setParams({view: key})
    const back = () => setParams({})

    return (
        <div className={'page'}>
            <div className={'page-header'}>
                <div>
                    <p className={'eyebrow'}>Infrastructure</p>
                    <h1>Servers</h1>
                </div>
            </div>

            <div className={'card card-row'}>
                <div className={'flex'} style={{alignItems: 'center', gap: '1rem'}}>
                    <span className={'card-icon'}><ServerIcon/></span>
                    <div>
                        <p className={'eyebrow'} style={{margin: 0}}>Host Server</p>
                        <h2 className={'mono'}>{hostIp || '—'}</h2>
                    </div>
                </div>
                <span className={'status-badge online'}>This server</span>
            </div>

            {/* File explorer brings its own cards, so it isn't wrapped in one. */}
            <section className={`flex-column gap-1${view?.key === 'files' ? '' : ' card'}`}>
                <div className={'breadcrumb-bar'}>
                    <button className={'button-small'} onClick={back} disabled={!view}>Back</button>
                    <p className={'breadcrumb'}>
                        <span className={view ? '' : 'current'}>servers</span>
                        {view && <span className={'current'}>{view.label}</span>}
                    </p>
                </div>

                {!view &&
                    <div className={'grid fullwidth has-4-col gap-half home-grid fade-in'}>
                        {VIEWS.filter(v => !v.admin || user?.isAdmin).map(v => (
                            <button key={v.key} className={'discover-tile'} onClick={() => open(v.key)}
                                    disabled={!allowed(user, v)} title={allowed(user, v) ? undefined : NO_ACCESS}>
                                <TileIcon>{v.icon}</TileIcon>
                                <label>{v.label}</label>
                            </button>
                        ))}
                    </div>}

                {view?.key === 'servers' &&
                    <SavedServers user={user} components={components} setComponents={setComponents}
                                  handleTerminalOutput={handleTerminalOutput}/>}
                {view?.key === 'files' && <Files components={components}/>}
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
