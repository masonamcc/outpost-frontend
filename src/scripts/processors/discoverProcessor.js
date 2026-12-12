// Turns the output of the `discoverDevices` command into
// { subnet, iface, self, method, error, devices: [{ip, mac, hostname, vendor, isSelf, privateMac}] }
// with devices sorted by IP.

const ipToNumber = (ip) => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0)

// Phones and laptops often use a random ("locally administered") MAC per
// network. The second hex digit is 2, 6, A or E for those.
function isPrivateMac(mac) {
    return /^[0-9a-f]([26ae])/i.test(mac || '')
}

// systemd-resolved names the router "_gateway".
function cleanHostname(name) {
    return name === '_gateway' ? 'Gateway' : name
}

export function processDiscoverResult(output) {
    const result = {subnet: '', iface: '', self: '', method: '', error: '', devices: []}
    const seen = new Set()

    for (const line of String(output || '').split('\n')) {
        const match = line.trim().match(/^(DISCOVER_[A-Z]+|DEVICE)=(.*)$/)
        if (!match) continue
        const [, key, value] = match

        if (key === 'DEVICE') {
            const [ip, mac = '', name = '', vendor = ''] = value.split('|')
            if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip) || seen.has(ip)) continue
            seen.add(ip)
            result.devices.push({
                ip,
                mac: mac.toLowerCase(),
                hostname: cleanHostname(name),
                vendor: vendor === 'Unknown' ? '' : vendor,
                privateMac: isPrivateMac(mac),
            })
        } else {
            const field = key.slice('DISCOVER_'.length).toLowerCase()
            if (field in result) result[field] = value
        }
    }

    for (const device of result.devices) device.isSelf = device.ip === result.self
    result.devices.sort((a, b) => ipToNumber(a.ip) - ipToNumber(b.ip))
    return result
}
