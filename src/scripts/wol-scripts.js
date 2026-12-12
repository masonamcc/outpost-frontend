import {apiFetch} from './api.js'

// Wake-on-LAN commands. All of them run on the Outpost server through /run:
//  - wakeCommand sends the magic packet from the server (it's on the same
//    network as the devices, the browser may not be).
//  - deviceStatusCommand pings saved devices and reads their MACs from the
//    server's neighbour table.
//  - wolCommand SSHes into a device and checks, or turns on, Wake-on-LAN
//    with ethtool. Output is parsed by processors/wolProcessor.js.

// Wraps a value in single quotes for the shell.
function shellQuote(value) {
    return `'${String(value ?? '').replace(/'/g, `'\\''`)}'`
}

const IP_RE = /^\d{1,3}(\.\d{1,3}){3}$/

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

export function runOnServer(command) {
    return apiFetch('/run', {
        method: 'POST',
        body: JSON.stringify({command: command.replace(/\r/g, '')}),
    })
}

// Builds the magic packet (6 x FF, then the MAC 16 times) and broadcasts it on
// UDP ports 9 and 7, to 255.255.255.255 and to the subnet's broadcast address.
const WAKE_PERL = String.raw`
my ($mac, $cidr) = @ARGV;
(my $hex = $mac) =~ s/[^0-9a-fA-F]//g;
length($hex) == 12 or die "WAKE_ERROR=Not a valid MAC address\n";
my $packet = (chr(255) x 6) . (pack("H12", $hex) x 16);
my @to = ("255.255.255.255");
if (defined $cidr && $cidr =~ m{^(\d+\.\d+\.\d+\.\d+)/(\d+)$} && $2 < 31) {
    my $mask = $2 ? (0xffffffff << (32 - $2)) & 0xffffffff : 0;
    push @to, inet_ntoa(pack("N", (unpack("N", inet_aton($1)) & $mask) | (~$mask & 0xffffffff)));
}
my $sock = IO::Socket::INET->new(Proto => "udp", Broadcast => 1) or die "WAKE_ERROR=Could not open a socket: $!\n";
my $sent = 0;
for my $addr (@to) {
    for my $port (9, 7) {
        $sent++ if send($sock, $packet, 0, sockaddr_in($port, inet_aton($addr)));
    }
}
$sent or die "WAKE_ERROR=Could not send the packet: $!\n";
print "WAKE_SENT=", join(",", @to), "\n";
`

export function wakeCommand(mac) {
    const clean = normalizeMac(mac)
    if (!clean) throw new Error('Not a valid MAC address')
    return `
IFACE=$(ip -4 route show default 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "dev") { print $(i + 1); exit }}')
CIDR=$(ip -4 -o addr show dev "$IFACE" 2>/dev/null | awk '{print $4; exit}')
echo "Sending a Wake-on-LAN packet to ${clean} from $IFACE"
perl -MIO::Socket::INET -MSocket -e ${shellQuote(WAKE_PERL)} ${shellQuote(clean)} "$CIDR"
`
}

// One line per IP: STATUS=<ip>|up|<mac> or STATUS=<ip>|down|<mac>. The MAC
// comes from the server's neighbour table and may be empty.
export function deviceStatusCommand(ips) {
    const valid = ips.filter(ip => IP_RE.test(ip))
    if (!valid.length) return 'true'
    return `
for ip in ${valid.map(shellQuote).join(' ')}; do
    (
        if ping -c 1 -W 1 "$ip" >/dev/null 2>&1; then state=up; else state=down; fi
        mac=$(ip neigh show "$ip" 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "lladdr") { print $(i + 1); exit }}')
        echo "STATUS=$ip|$state|$mac"
    ) &
done
wait
`
}

// Runs on the device (as root, or through sudo). MODE is "check" or "enable".
// Finds the wired card behind the default route (through a bridge or bond if
// there is one), then reports its Wake-on-LAN state:
//   WOL_HOST, WOL_IFACE, WOL_MAC, WOL_WIRELESS, WOL_ETHTOOL=missing,
//   WOL_SUPPORTS (e.g. pumbg), WOL_STATE (g = magic packet on, d = off),
//   WOL_PERSIST (nm | outpost | config | none), WOL_NOTE, WOL_ERROR
// "enable" installs ethtool if needed, runs `ethtool -s <card> wol g`, and
// makes it stick after a reboot with NetworkManager or a systemd unit.
const WOL_SCRIPT = String.raw`
IFACE=$(ip -4 route show default 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "dev") { print $(i + 1); exit }}')
if [ -z "$IFACE" ]; then
    IFACE=$(ip -o link show up 2>/dev/null | awk -F': ' '$2 != "lo" {sub(/@.*/, "", $2); print $2; exit}')
fi
if [ -z "$IFACE" ]; then echo "WOL_ERROR=Could not find this machine's network card"; exit 1; fi

PHYS=$IFACE
if [ -d "/sys/class/net/$IFACE/brif" ]; then
    for p in /sys/class/net/$IFACE/brif/*; do
        n=$(basename "$p")
        if [ -e "/sys/class/net/$n/device" ]; then PHYS=$n; break; fi
    done
elif [ -r "/sys/class/net/$IFACE/bonding/slaves" ]; then
    n=$(awk '{print $1}' "/sys/class/net/$IFACE/bonding/slaves")
    if [ -n "$n" ]; then PHYS=$n; fi
fi

find_ethtool() {
    ETHTOOL=$(command -v ethtool 2>/dev/null)
    for p in /usr/sbin/ethtool /sbin/ethtool; do
        if [ -z "$ETHTOOL" ] && [ -x "$p" ]; then ETHTOOL=$p; fi
    done
}

read_wol() {
    WOL_SUPPORTS=""
    WOL_STATE=""
    if [ -n "$ETHTOOL" ]; then
        OUT=$("$ETHTOOL" "$PHYS" 2>/dev/null)
        WOL_SUPPORTS=$(printf '%s\n' "$OUT" | awk -F': *' '/Supports Wake-on/ {print $2; exit}')
        WOL_STATE=$(printf '%s\n' "$OUT" | awk -F': *' '/^[[:space:]]*Wake-on/ {print $2; exit}')
    fi
}

nm_connection() {
    if command -v nmcli >/dev/null 2>&1; then
        nmcli -g GENERAL.CONNECTION device show "$PHYS" 2>/dev/null | head -n 1
    fi
}

persistence() {
    CON=$(nm_connection)
    if [ -n "$CON" ] && nmcli -g 802-3-ethernet.wake-on-lan connection show "$CON" 2>/dev/null | grep -q magic; then
        echo nm; return
    fi
    if command -v systemctl >/dev/null 2>&1 && systemctl is-enabled outpost-wol.service >/dev/null 2>&1; then
        echo outpost; return
    fi
    if grep -rqsE 'wakeonlan:[[:space:]]*(true|yes)' /etc/netplan 2>/dev/null \
        || grep -rqsE '^[[:space:]]*ethernet-wol[[:space:]]+g' /etc/network/interfaces /etc/network/interfaces.d 2>/dev/null \
        || grep -rqsiE '^[[:space:]]*WakeOnLan[[:space:]]*=.*magic' /etc/systemd/network 2>/dev/null; then
        echo config; return
    fi
    echo none
}

report() {
    read_wol
    echo "WOL_HOST=$(hostname)"
    echo "WOL_IFACE=$PHYS"
    echo "WOL_MAC=$(cat "/sys/class/net/$PHYS/address" 2>/dev/null)"
    if [ -d "/sys/class/net/$PHYS/wireless" ]; then echo "WOL_WIRELESS=1"; fi
    if [ -z "$ETHTOOL" ]; then echo "WOL_ETHTOOL=missing"; fi
    echo "WOL_SUPPORTS=$WOL_SUPPORTS"
    echo "WOL_STATE=$WOL_STATE"
    echo "WOL_PERSIST=$(persistence)"
}

find_ethtool

if [ "$MODE" = enable ]; then
    if [ -z "$ETHTOOL" ]; then
        echo "ethtool isn't installed, installing it..."
        if command -v apt-get >/dev/null 2>&1; then
            DEBIAN_FRONTEND=noninteractive apt-get install -y ethtool </dev/null >/dev/null 2>&1 \
                || { apt-get update </dev/null >/dev/null 2>&1; DEBIAN_FRONTEND=noninteractive apt-get install -y ethtool </dev/null; }
        elif command -v dnf >/dev/null 2>&1; then dnf install -y ethtool </dev/null
        elif command -v yum >/dev/null 2>&1; then yum install -y ethtool </dev/null
        elif command -v pacman >/dev/null 2>&1; then pacman -S --noconfirm --needed ethtool </dev/null
        elif command -v zypper >/dev/null 2>&1; then zypper -n install ethtool </dev/null
        elif command -v apk >/dev/null 2>&1; then apk add ethtool </dev/null
        fi
        find_ethtool
        if [ -z "$ETHTOOL" ]; then report; echo "WOL_ERROR=Could not install ethtool. Install it on this machine and try again."; exit 1; fi
    fi

    read_wol
    case "$WOL_SUPPORTS" in
        *g*) ;;
        *) report; echo "WOL_ERROR=This network card doesn't support Wake-on-LAN magic packets"; exit 1 ;;
    esac

    if ! "$ETHTOOL" -s "$PHYS" wol g; then
        report; echo "WOL_ERROR=ethtool could not turn Wake-on-LAN on for $PHYS"; exit 1
    fi
    echo "Turned Wake-on-LAN on for $PHYS"

    CON=$(nm_connection)
    if [ -n "$CON" ] && nmcli connection modify "$CON" 802-3-ethernet.wake-on-lan magic 2>/dev/null; then
        echo "Saved it in the NetworkManager connection \"$CON\" so it stays on after a reboot"
    elif command -v systemctl >/dev/null 2>&1 && [ -d /etc/systemd/system ]; then
        cat > /etc/systemd/system/outpost-wol.service <<EOF
[Unit]
Description=Turn on Wake-on-LAN for $PHYS (added by Outpost)
After=network.target

[Service]
Type=oneshot
ExecStart=$ETHTOOL -s $PHYS wol g

[Install]
WantedBy=multi-user.target
EOF
        if systemctl daemon-reload && systemctl enable outpost-wol.service >/dev/null 2>&1; then
            echo "Added outpost-wol.service so it stays on after a reboot"
        else
            echo "WOL_NOTE=Couldn't enable outpost-wol.service, so Wake-on-LAN may turn off after a reboot"
        fi
    else
        echo "WOL_NOTE=Couldn't make the setting permanent on this system, so it may turn off after a reboot"
    fi
fi

report
`

// SSHes into the device and runs WOL_SCRIPT as root: directly if the user is
// root, otherwise through `sudo -S` with the same password fed on stdin. The
// password never appears on the device's command line.
export function wolCommand(mode, {user, password, ipAddress}) {
    if (!IP_RE.test(ipAddress || '')) throw new Error('Not a valid IP address')
    const script = `MODE=${mode === 'enable' ? 'enable' : 'check'}\n${WOL_SCRIPT}`
    const asRoot = `if [ "$(id -u)" -eq 0 ]; then sh -c ${shellQuote(script)}; else sudo -S -p '' sh -c ${shellQuote(script)}; fi`
    return `
export SSHPASS=${shellQuote(password)}
echo ${shellQuote(`Connecting to ${user}@${ipAddress}...`)}
printf '%s\\n' "$SSHPASS" | sshpass -e ssh -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10 -o NumberOfPasswordPrompts=1 -o LogLevel=ERROR ${shellQuote(`${user}@${ipAddress}`)} ${shellQuote(`sh -c ${shellQuote(asRoot)}`)}
`
}
