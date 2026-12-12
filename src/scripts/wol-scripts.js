import {runAction} from './api.js'

// Wake-on-LAN, through backend actions (the backend's actions.js builds the
// commands and checks the user's groups first). Output is parsed by
// processors/wolProcessor.js.
//  - wakeDevice: the server sends the magic packet (it's on the same network
//    as the devices; the browser may not be). Needs the "wake" feature.
//  - deviceStatus: pings saved devices and reads their MACs from the server's
//    neighbour table. Needs "wake" or "wol".
//  - wolCheck / wolEnable: SSH into a device and check, or turn on,
//    Wake-on-LAN with ethtool. Needs "wol".

// "AA-BB-CC-DD-EE-FF", "aabb.ccdd.eeff", "aabbccddeeff" -> "aa:bb:cc:dd:ee:ff". null if not a MAC.
export function normalizeMac(value) {
    const hex = String(value ?? '').replace(/[^0-9a-f]/gi, '').toLowerCase()
    if (hex.length !== 12 || /^0+$/.test(hex) || /^f+$/.test(hex)) return null
    return hex.match(/../g).join(':')
}

// Randomized ("private") MACs, used by phones and some laptops. Can't be woken.
export function isPrivateMac(mac) {
    return /^[0-9a-f][26ae]/i.test(mac || '')
}

export const wakeDevice = (mac) => runAction('wake', {mac})

export const deviceStatus = (ips) => runAction('deviceStatus', {ips})

// mode: 'check' | 'enable'. login: { user, password, ipAddress }
export const wolAction = (mode, login) => runAction(mode === 'enable' ? 'wolEnable' : 'wolCheck', login)
