import {normalizeMac} from '../wol-scripts.js'
import {exitCode, sshLoginError} from './sshErrors.js'

// KEY=VALUE lines -> {KEY: VALUE}. Later lines win.
function keyValues(output, prefix) {
    const values = {}
    for (const line of String(output || '').split('\n')) {
        const match = line.trim().match(/^([A-Z_]+)=(.*)$/)
        if (match && match[1].startsWith(prefix)) values[match[1]] = match[2].trim()
    }
    return values
}

// Why an SSH + sudo attempt never got as far as running the script.
function connectionError(output, code) {
    return sshLoginError(output, code) || "Couldn't check it. See the terminal for details."
}

// Output of wolCommand -> what the device's network card says about Wake-on-LAN.
// status: 'on' | 'off' | 'unsupported' | 'unknown'
// persistent: true when something turns it back on at boot.
export function processWolResult(output) {
    const v = keyValues(output, 'WOL_')
    const code = exitCode(output)

    if (!('WOL_IFACE' in v)) {
        return {error: v.WOL_ERROR || connectionError(output, code)}
    }

    const supports = v.WOL_SUPPORTS || ''
    const state = v.WOL_STATE || ''
    const ethtoolMissing = v.WOL_ETHTOOL === 'missing'

    let status = 'unknown'
    if (!ethtoolMissing) {
        // ethtool runs as root, so no "Supports Wake-on" line means the card has none.
        if (!supports.includes('g')) status = 'unsupported'
        else if (state.includes('g')) status = 'on'
        else if (state) status = 'off'
    }

    return {
        host: v.WOL_HOST || '',
        iface: v.WOL_IFACE,
        mac: normalizeMac(v.WOL_MAC),
        wireless: v.WOL_WIRELESS === '1',
        ethtoolMissing,
        supports,
        state,
        status,
        persist: v.WOL_PERSIST || 'none',
        persistent: !!v.WOL_PERSIST && v.WOL_PERSIST !== 'none',
        note: v.WOL_NOTE || '',
        error: v.WOL_ERROR || '',
    }
}

// Output of wakeCommand.
export function processWakeResult(output) {
    const v = keyValues(output, 'WAKE_')
    if (v.WAKE_SENT) return {sent: true, to: v.WAKE_SENT.split(',')}
    return {sent: false, error: v.WAKE_ERROR || "Couldn't send the wake packet. See the terminal for details."}
}

// Output of deviceStatusCommand -> {ip: {online, mac}}.
export function processDeviceStatus(output) {
    const result = {}
    for (const line of String(output || '').split('\n')) {
        const match = line.trim().match(/^STATUS=([^|]+)\|(up|down)\|(.*)$/)
        if (match) result[match[1]] = {online: match[2] === 'up', mac: normalizeMac(match[3])}
    }
    return result
}
