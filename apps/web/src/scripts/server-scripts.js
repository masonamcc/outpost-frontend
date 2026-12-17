import {apiFetch, runAction} from './api.js'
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

// Operations the UI uses, as named backend actions (the backend's actions.js
// builds the command and checks the user's groups first).
const ACTIONS = {
    serverStatus: () => ['serverStatus'],
    fetchHostIp: () => ['hostInfo'],
    discoverDevices: () => ['discover'],
    ping: (ip) => ['ping', {ip}],
    // input: { user, password, ipAddress }. Checks the login works.
    ssh: (input) => ['sshTest', {user: input?.user, password: input?.password, ipAddress: input?.ipAddress}],
}

export async function executeOnTerminal(operation, input) {

    if (ACTIONS[operation]) {
        const [name, params] = ACTIONS[operation](input)
        return runAction(name, params)
    }

    // Anything else is a raw shell command through /run, which only admins
    // can use: 'custom' runs `input`, the names below run their command, and
    // any other string is run as-is.
    const custom = `${input}`

    const test = `
    echo "Testing from the terminal"
    `;

    const homeNav = "/home/mason"

    const resumeUpdateRackie = `${homeNav}/rackie && ./update-rackie.sh`

    const chmodUpdateRackie = `${homeNav}/rackie && chmod +x update-rackie.sh`

    const dockerPsA = `${homeNav} && echo "Showing Docker Containers . . ." && docker ps -a && echo "Finished"`

    const reboot = 'reboot now'

    const dockerWelcome = '' +
        'echo "Welcome to the Docker Terminal. Here, you can manage your docker containers and browse docker images. Below is a list of each button function." && echo && echo "Containers: Lists all docker containers"'

    const fetchIP = "hostname -I | awk '{print $1}'"

    const getCpuSerial = `
    grep Serial /proc/cpuinfo | awk '{print $3}'
    `

    const fetchLicenseHash = `
    cd /opt/rackie/rackie-data
    cat rackie-license-hash.dat
    `

    const commands = {
        custom,
        test,
        dockerPsA,
        reboot,
        fetchIP,
        dockerWelcome,
        chmodUpdateRackie,
        resumeUpdateRackie,
        getCpuSerial,
        fetchLicenseHash,
    }

    return await apiFetch('/run', {
        method: 'POST',
        body: JSON.stringify({
            command: stripCR(commands[operation] ?? operation)
        }),
    });

}
