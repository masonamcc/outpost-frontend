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

    const commands = {
        custom,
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
