import {apiFetch} from './api.js'
import config from '../../config.json'

export async function addAServer(serverName, ipAddress) {
    const server = {
        name: serverName,
        ipAddress: ipAddress
    }
    const response = await executeOnTerminal("test", config.hostIp)
    const terminalText = await response.text()
    if (response) {
        console.log(response, server)
        return terminalText
    }
}

export async function pingServer(serverIpToPing) {
    console.log('Pinging server: ', serverIpToPing)
    const response = await executeOnTerminal("ping", serverIpToPing)
    if (response) {
        return response
    }
}

function stripCR(command) {
    return typeof command === 'string' ? command.replace(/\r/g, '') : command
}

// Wraps a value in single quotes for the shell, so spaces and quotes in
// IPs, usernames, passwords and commands can't break the command line.
function shellQuote(value) {
    return `'${String(value ?? '').replace(/'/g, `'\\''`)}'`
}

export async function executeOnTerminal(operation, input) {

    const custom = `${input}`

    // input: { user, password, ipAddress, command }. With no command it just
    // checks the login works. The password goes in through SSHPASS (sshpass -e).
    const ssh = `SSHPASS=${shellQuote(input?.password)} sshpass -e ssh -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10 ${shellQuote(`${input?.user}@${input?.ipAddress}`)} ${shellQuote(input?.command || 'echo "Connected to $(hostname) as $(whoami)"')}`

    const ping = `
    ping -c 4 ${shellQuote(input)}
    `

    const fetchHostIp = `
    whoami
    hostname -I
    `

    const test = `
    echo "Testing from the terminal"
    `;

    const homeNav = "/home/mason"

    const resumeUpdateRackie = `${homeNav}/rackie && ./update-rackie.sh`

    const chmodUpdateRackie = `${homeNav}/rackie && chmod +x update-rackie.sh`

    const initialize = `${homeNav} && ./install.sh`

    const dockerPsA = `${homeNav} && echo "Showing Docker Containers . . ." && docker ps -a && echo "Finished"`

    const reboot = 'reboot now'

    const dockerWelcome = '' +
        'echo "Welcome to the Docker Terminal. Here, you can manage your docker containers and browse docker images. Below is a list of each button function." && echo && echo "Containers: Lists all docker containers"'

    const fetchIP = 'hostname -I | awk \'{print $1}\''

    const getCpuSerial = `
    grep Serial /proc/cpuinfo | awk '{print $3}'
    `

    const fetchLicenseHash = `
    cd /opt/rackie/rackie-data
    cat rackie-license-hash.dat
    `

    const serverStatus = `
    CPU=$(top -bn1 | grep "Cpu(s)" | awk '{print $2 + $4}')
    MEM_USED=$(free -m | awk '/^Mem:/ {print $3}')
    MEM_TOTAL=$(free -m | awk '/^Mem:/ {print $2}')
    DISK_PCT=$(df -h / | awk 'NR==2 {print $5}' | tr -d '%')
    CONTAINERS_RUNNING=$(docker ps -q | wc -l)
    CONTAINERS_TOTAL=$(docker ps -aq | wc -l)

    echo "STATUS_CPU=$CPU"
    echo "STATUS_MEM_USED=$MEM_USED"
    echo "STATUS_MEM_TOTAL=$MEM_TOTAL"
    echo "STATUS_DISK_PCT=$DISK_PCT"
    echo "STATUS_CONTAINERS_RUNNING=$CONTAINERS_RUNNING"
    echo "STATUS_CONTAINERS_TOTAL=$CONTAINERS_TOTAL"
    `

    // Finds devices on the server's local network (the /24 around the host's
    // main IP). Uses nmap if it's installed, otherwise a parallel ping sweep.
    // Devices that block ping still show up if they answered ARP, so the
    // neighbour table is merged in too. Output lines (parsed by
    // processors/discoverProcessor.js):
    //   DISCOVER_IFACE=eth0  DISCOVER_SELF=192.168.8.108  DISCOVER_SUBNET=192.168.8.0/24
    //   DEVICE=<ip>|<mac>|<hostname>|<vendor>   (all but ip may be empty;
    //   vendor only comes from nmap)
    const discoverDevices = `
    IFACE=$(ip -4 route show default 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "dev") { print $(i + 1); exit }}')
    SELF=$(ip -4 -o addr show dev "$IFACE" 2>/dev/null | awk '{split($4, a, "/"); print a[1]; exit}')
    if [ -z "$SELF" ]; then echo "DISCOVER_ERROR=Could not find the server's network address"; exit 1; fi
    BASE=\${SELF%.*}
    echo "DISCOVER_IFACE=$IFACE"
    echo "DISCOVER_SELF=$SELF"
    echo "DISCOVER_SUBNET=$BASE.0/24"
    TMP=$(mktemp -d)
    if command -v nmap >/dev/null 2>&1; then
        echo "DISCOVER_METHOD=nmap"
        # "ip mac vendor" per host (mac/vendor only for hosts other than this one)
        nmap -sn -n "$BASE.0/24" 2>/dev/null | awk '
            /^Nmap scan report for/ { if (ip != "") print ip, mac, vendor; ip = $NF; mac = ""; vendor = "" }
            /^MAC Address:/ { mac = $3; vendor = $0; sub(/^[^(]*[(]/, "", vendor); sub(/[)]$/, "", vendor) }
            END { if (ip != "") print ip, mac, vendor }' > "$TMP/nmap"
        awk '{print $1}' "$TMP/nmap" > "$TMP/alive"
    else
        echo "DISCOVER_METHOD=ping"
        i=1
        while [ $i -le 254 ]; do
            ( ping -c 1 -W 1 "$BASE.$i" >/dev/null 2>&1 && echo "$BASE.$i" >> "$TMP/alive" ) &
            i=$((i + 1))
        done
        wait
    fi
    touch "$TMP/alive" "$TMP/nmap"
    ip -4 neigh show dev "$IFACE" 2>/dev/null | awk '$2 == "lladdr" && $NF != "FAILED" && $NF != "INCOMPLETE" {print $1, $3, $NF}' > "$TMP/neigh"
    { cat "$TMP/alive"; awk '$3 != "STALE" {print $1}' "$TMP/neigh"; echo "$SELF"; } | grep "^$BASE\\." | sort -u > "$TMP/ips"
    while read -r ip; do
        (
            mac=$(awk -v ip="$ip" '$1 == ip && $2 != "" {print $2; exit}' "$TMP/nmap" "$TMP/neigh")
            vendor=$(awk -v ip="$ip" '$1 == ip {$1 = ""; $2 = ""; sub(/^ +/, ""); print; exit}' "$TMP/nmap" | tr -d '|')
            if [ "$ip" = "$SELF" ]; then mac=$(cat "/sys/class/net/$IFACE/address" 2>/dev/null); fi
            name=$(timeout 2 getent hosts "$ip" 2>/dev/null | awk '{print $2; exit}')
            echo "DEVICE=$ip|$mac|$name|$vendor"
        ) &
    done < "$TMP/ips"
    wait
    rm -rf "$TMP"
    `

    const commands = {
        custom,
        discoverDevices,
        ssh,
        ping,
        fetchHostIp,
        test,
        dockerPsA,
        reboot,
        fetchIP,
        dockerWelcome,
        chmodUpdateRackie,
        resumeUpdateRackie,
        getCpuSerial,
        fetchLicenseHash,
        serverStatus
    }

    return await apiFetch('/run', {
        method: 'POST',
        body: JSON.stringify({
            command: stripCR(commands[operation] ?? operation)
        }),
    });

}
