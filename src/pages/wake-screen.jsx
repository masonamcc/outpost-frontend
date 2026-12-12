import {useEffect, useRef, useState} from "react";
import {createPortal} from "react-dom";
import {save} from "../scripts/database-scripts.js";
import {deviceStatus, isPrivateMac, normalizeMac, wakeDevice, wolAction} from "../scripts/wol-scripts.js";
import {can} from "../scripts/access.js";
import {processDeviceStatus, processWakeResult, processWolResult} from "../scripts/processors/wolProcessor.js";

// After a wake packet, ping the device every few seconds for this long.
const WAKE_WAIT_MS = 2 * 60 * 1000
const WAKE_POLL_MS = 3000

// Saved devices from before ids were added are keyed by IP.
const keyOf = (device) => device.id ?? device.ipAddress

const sleep = (ms) => new Promise(resolve => window.setTimeout(resolve, ms))

// The Wake-on-LAN tag for a device, from its last check.
function WolTag({wol}) {
    if (!wol) return <span className={'wake-tag'} title={'Use Check to see if Wake-on-LAN is on'}>Not checked</span>
    if (wol.status === 'on' && wol.persistent) {
        return <span className={'wake-tag is-good'} title={`On for ${wol.iface}, and set to stay on after a reboot`}>WoL on</span>
    }
    if (wol.status === 'on') {
        return <span className={'wake-tag is-warn'}
                     title={`On for ${wol.iface} right now, but nothing was found that keeps it on after a reboot. Turn on makes it permanent.`}>
            WoL on · may reset
        </span>
    }
    if (wol.status === 'off') return <span className={'wake-tag is-bad'} title={`Off for ${wol.iface}`}>WoL off</span>
    if (wol.status === 'unsupported') {
        return <span className={'wake-tag is-bad'} title={`${wol.iface} doesn't support magic packets`}>No WoL support</span>
    }
    return <span className={'wake-tag'}
                 title={wol.ethtoolMissing ? "ethtool isn't installed on it. Turn on installs it." : "Couldn't read the setting"}>
        WoL unknown
    </span>
}

function describeWol(result) {
    const parts = []
    if (result.status === 'on') {
        parts.push(`Wake-on-LAN is on for ${result.iface}${result.host ? ` on ${result.host}` : ''}`)
        parts.push(result.persistent ? 'and it stays on after a reboot.' : "but it may turn off after a reboot. Turn on makes it permanent.")
    } else if (result.status === 'off') {
        parts.push(`Wake-on-LAN is off for ${result.iface}. Use Turn on to enable it.`)
    } else if (result.status === 'unsupported') {
        parts.push(`${result.iface} doesn't support Wake-on-LAN magic packets (it supports "${result.supports || 'none'}").`)
    } else if (result.ethtoolMissing) {
        parts.push("ethtool isn't installed on it, so the setting can't be read. Turn on installs it.")
    } else {
        parts.push(`Couldn't read the Wake-on-LAN setting for ${result.iface}.`)
    }
    if (result.wireless) parts.push('This is a Wi-Fi connection; Wake-on-LAN usually only works over a cable.')
    if (result.status !== 'unsupported' && result.status !== 'unknown') {
        parts.push('The BIOS/UEFI setting also has to allow it.')
    }
    if (result.note) parts.push(result.note)
    return parts.join(' ')
}

// Saved devices with a Wake button, plus Check / Turn on, which log in over
// SSH to read or change the device's Wake-on-LAN setting with ethtool.
export default function WakeScreen({user, components, setComponents, hostIp, handleTerminalOutput}) {
    // Wake needs "wake"; Check and Turn on need "wol" (the backend checks too).
    const canWake = can(user, 'wake')
    const canWol = can(user, 'wol')

    const [status, setStatus] = useState({}) // ip -> {online, mac}
    const [checkingStatus, setCheckingStatus] = useState(true)
    const [busy, setBusy] = useState({}) // id -> 'waking' | 'check' | 'enable'
    const [messages, setMessages] = useState({}) // id -> {text, kind}
    const [login, setLogin] = useState(null) // {device, mode}
    const [sshUser, setSshUser] = useState('')
    const [sshPassword, setSshPassword] = useState('')
    const [editingMac, setEditingMac] = useState(null) // {id, value, error}

    // Latest saved list, so updates that finish at different times don't
    // overwrite each other with a stale copy.
    const componentsRef = useRef(components)
    useEffect(() => { componentsRef.current = components }, [components])

    const mounted = useRef(true)
    useEffect(() => {
        mounted.current = true
        return () => { mounted.current = false }
    }, [])

    const devices = (components || []).filter(c => c.ipAddress)

    async function updateDevice(id, patch) {
        const next = (componentsRef.current || []).map(c => keyOf(c) === id ? {...c, ...patch} : c)
        componentsRef.current = next
        await save('components', next)
        setComponents(next)
    }

    const setMessage = (id, text, kind = '') => setMessages(prev => ({...prev, [id]: text ? {text, kind} : null}))
    const setBusyFor = (id, value) => setBusy(prev => ({...prev, [id]: value}))

    // Pings every saved device. Fills in MACs we didn't have from the
    // server's neighbour table (only for devices that answered).
    async function refreshStatus() {
        const list = (componentsRef.current || []).filter(c => c.ipAddress)
        try {
            const response = await deviceStatus(list.map(c => c.ipAddress))
            const result = processDeviceStatus(await response.text())
            if (!mounted.current) return
            setStatus(result)
            const learned = list.filter(c => !c.macAddress && result[c.ipAddress]?.online && result[c.ipAddress]?.mac
                && !isPrivateMac(result[c.ipAddress].mac) && c.ipAddress !== hostIp)
            if (learned.length) {
                const next = (componentsRef.current || []).map(c => {
                    const found = learned.find(l => keyOf(l) === keyOf(c))
                    return found ? {...c, macAddress: result[c.ipAddress].mac} : c
                })
                componentsRef.current = next
                await save('components', next)
                setComponents(next)
            }
        } catch (err) {
            console.error(err)
        }
        if (mounted.current) setCheckingStatus(false)
    }

    useEffect(() => {
        refreshStatus()
        // Only on open; the Refresh button runs it again.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    async function wake(device) {
        setBusyFor(keyOf(device), 'waking')
        setMessage(keyOf(device), 'Sending the wake packet…')
        try {
            const output = await handleTerminalOutput(await wakeDevice(device.macAddress))
            const result = processWakeResult(output)
            if (!result.sent) {
                setMessage(keyOf(device), result.error, 'bad')
                return
            }
            const started = Date.now()
            while (Date.now() - started < WAKE_WAIT_MS) {
                if (!mounted.current) return
                const seconds = Math.round((Date.now() - started) / 1000)
                setMessage(keyOf(device), `Packet sent. Waiting for it to come online… ${seconds} s`)
                const response = await deviceStatus([device.ipAddress])
                const result = processDeviceStatus(await response.text())[device.ipAddress]
                if (result?.online) {
                    setStatus(prev => ({...prev, [device.ipAddress]: result}))
                    setMessage(keyOf(device), `Awake after ${Math.round((Date.now() - started) / 1000)} s.`, 'good')
                    return
                }
                await sleep(WAKE_POLL_MS)
            }
            setMessage(keyOf(device),
                "No response after 2 minutes. Check that Wake-on-LAN is on in its BIOS/UEFI and in the OS (use Check while it's running), that it's plugged in, and that it's connected by cable.",
                'bad')
        } catch (err) {
            console.error(err)
            setMessage(keyOf(device), "Couldn't send the wake packet. Is the Outpost backend running?", 'bad')
        } finally {
            if (mounted.current) setBusyFor(keyOf(device), null)
        }
    }

    function openLogin(device, mode) {
        setSshUser(device.sshUser || '')
        setSshPassword('')
        setLogin({device, mode})
    }

    async function runWol() {
        const {device, mode} = login
        const creds = {user: sshUser.trim(), password: sshPassword, ipAddress: device.ipAddress}
        setLogin(null)
        setSshPassword('')
        setBusyFor(keyOf(device), mode)
        setMessage(keyOf(device), mode === 'enable' ? 'Turning Wake-on-LAN on…' : 'Checking Wake-on-LAN…')
        try {
            const output = await handleTerminalOutput(await wolAction(mode, creds))
            const result = processWolResult(output)
            if (!result.iface) {
                setMessage(keyOf(device), result.error, 'bad')
                return
            }
            const patch = {
                sshUser: creds.user,
                wol: {
                    status: result.status,
                    persistent: result.persistent,
                    iface: result.iface,
                    supports: result.supports,
                    wireless: result.wireless,
                    ethtoolMissing: result.ethtoolMissing,
                    checkedAt: new Date().toISOString(),
                },
            }
            const macChanged = result.mac && result.mac !== device.macAddress
            if (result.mac) patch.macAddress = result.mac
            await updateDevice(keyOf(device), patch)
            const text = [result.error, describeWol(result), macChanged ? `Saved its MAC address (${result.mac}).` : '']
                .filter(Boolean).join(' ')
            const kind = result.error || result.status === 'off' || result.status === 'unsupported' ? 'bad'
                : result.status === 'on' && result.persistent ? 'good' : ''
            setMessage(keyOf(device), text, kind)
        } catch (err) {
            console.error(err)
            setMessage(keyOf(device), "Couldn't run the check. Is the Outpost backend running?", 'bad')
        } finally {
            if (mounted.current) setBusyFor(keyOf(device), null)
        }
    }

    async function saveMac() {
        const mac = normalizeMac(editingMac.value)
        if (!mac) {
            setEditingMac(prev => ({...prev, error: 'Enter a MAC address like aa:bb:cc:dd:ee:ff'}))
            return
        }
        try {
            await updateDevice(editingMac.id, {macAddress: mac})
            setEditingMac(null)
        } catch (err) {
            console.error(err)
            setEditingMac(prev => ({...prev, error: "Couldn't save it"}))
        }
    }

    return (
        <div className={'discover-screen flex-column gap-half fade-in'}>
            <div className={'discover-header'}>
                <div className={'discover-summary'}>
                    {devices.length
                        ? <span>Wake a saved device. It needs Wake-on-LAN turned on, a cable, and power.</span>
                        : <span>No saved devices yet. Use DISCOVER or Servers to add some.</span>}
                </div>
                <button className={'button-small'} disabled={checkingStatus}
                        onClick={() => { setCheckingStatus(true); refreshStatus() }}>
                    {checkingStatus ? 'Checking…' : 'Refresh'}
                </button>
            </div>

            <div className={'discover-list'}>
                {devices.map(device => {
                    const isSelf = device.ipAddress === hostIp
                    const online = status[device.ipAddress]?.online
                    const working = busy[keyOf(device)]
                    const message = messages[keyOf(device)]
                    const editing = editingMac?.id === keyOf(device)
                    const privateMac = isPrivateMac(device.macAddress)

                    return (
                        <div key={keyOf(device)} className={'wake-item'}>
                            <div className={'wake-device'}>
                                <span className={`wake-dot ${online === true ? 'is-up' : online === false ? 'is-down' : ''}`}
                                      title={online === true ? 'Online' : online === false ? 'Not responding' : 'Checking…'}/>
                                <div className={'wake-name'}>
                                    <span>{device.name}</span>
                                    <span className={'wake-address stat-detail'}>
                                        <span className={'mono'}>{device.ipAddress}</span>
                                        <span aria-hidden={'true'}>·</span>
                                        <button className={'wake-mac mono'}
                                                title={privateMac ? 'Randomized (private) MAC address. It probably changes, so waking it may not work.' : 'Edit MAC address'}
                                                onClick={() => setEditingMac({id: keyOf(device), value: device.macAddress || '', error: ''})}>
                                            {device.macAddress || 'Add MAC'}{privateMac && ' (private)'}
                                        </button>
                                    </span>
                                </div>
                            </div>

                            {isSelf ? <span className={'discover-tag'}>This server</span> : <WolTag wol={device.wol}/>}

                            <div className={'wake-actions'}>
                                {!isSelf && <>
                                    {canWol && <button className={'button-small'} disabled={!!working}
                                            title={'Log in over SSH and read its Wake-on-LAN setting. It has to be on.'}
                                            onClick={() => openLogin(device, 'check')}>
                                        {working === 'check' ? 'Checking…' : 'Check'}
                                    </button>}
                                    {canWol && !(device.wol?.status === 'on' && device.wol?.persistent) && device.wol?.status !== 'unsupported' &&
                                        <button className={'button-small'} disabled={!!working}
                                                title={'Log in over SSH and turn Wake-on-LAN on. It has to be on.'}
                                                onClick={() => openLogin(device, 'enable')}>
                                            {working === 'enable' ? 'Turning on…' : 'Turn on'}
                                        </button>}
                                    {canWake && <button className={'button-small btn-primary'}
                                            disabled={!!working || !device.macAddress}
                                            title={device.macAddress ? (online ? "It's already online" : 'Send a Wake-on-LAN packet') : 'Add its MAC address first'}
                                            onClick={() => wake(device)}>
                                        {working === 'waking' ? 'Waking…' : 'Wake'}
                                    </button>}
                                </>}
                            </div>

                            {editing &&
                                <div className={'wake-mac-edit'}>
                                    <input className={'mono'} value={editingMac.value} autoFocus
                                           placeholder={'MAC address, e.g. aa:bb:cc:dd:ee:ff'}
                                           onChange={(e) => setEditingMac({...editingMac, value: e.target.value, error: ''})}
                                           onKeyDown={(e) => {
                                               if (e.key === 'Enter') saveMac()
                                               if (e.key === 'Escape') setEditingMac(null)
                                           }}/>
                                    <button className={'button-small'} onClick={saveMac}>Save</button>
                                    <button className={'button-small btn-ghost'} onClick={() => setEditingMac(null)}>Cancel</button>
                                </div>}
                            {editing && editingMac.error && <p className={'wake-message is-bad'}>{editingMac.error}</p>}
                            {message && <p className={`wake-message ${message.kind ? `is-${message.kind}` : ''}`}>{message.text}</p>}
                        </div>
                    )
                })}
            </div>

            {login && createPortal(
                <div className="modal" onClick={() => setLogin(null)}>
                    <form className="modal-content flex-column gap-1" onClick={(e) => e.stopPropagation()}
                          onSubmit={(e) => { e.preventDefault(); if (sshUser.trim()) runWol() }}>
                        <div className={'flex space-between'} style={{alignItems: 'center'}}>
                            <h3>{login.mode === 'enable' ? 'Turn on Wake-on-LAN' : 'Check Wake-on-LAN'} on {login.device.name}</h3>
                            <button type={'button'} className={'btn-ghost button-small'} onClick={() => setLogin(null)}>✕</button>
                        </div>
                        <p className={'stat-detail'}>
                            {login.mode === 'enable'
                                ? <>Outpost logs in over SSH and runs <span className={'mono'}>ethtool -s &lt;card&gt; wol g</span>, then
                                    saves the setting so it stays on after a reboot (in NetworkManager, or with a small
                                    outpost-wol service). It installs ethtool if it's missing.</>
                                : <>Outpost logs in over SSH and reads the network card's setting with <span className={'mono'}>ethtool</span>.
                                    Nothing is changed.</>}
                            {' '}Use root or a user that can use sudo. The password isn't saved.
                        </p>
                        <div className={'flex gap-half'}>
                            <input value={sshUser} placeholder={'User'} autoFocus={!sshUser}
                                   onChange={(e) => setSshUser(e.target.value)}/>
                            <input value={sshPassword} placeholder={'Password'} type={'password'} autoFocus={!!sshUser}
                                   onChange={(e) => setSshPassword(e.target.value)}/>
                        </div>
                        <div className={'flex gap-half'} style={{justifyContent: 'flex-end'}}>
                            <button type={'button'} onClick={() => setLogin(null)}>Cancel</button>
                            <button type={'submit'} className={'btn-primary'} disabled={!sshUser.trim()}>
                                {login.mode === 'enable' ? 'Turn on' : 'Check'}
                            </button>
                        </div>
                    </form>
                </div>,
                document.body
            )}
        </div>
    )
}
