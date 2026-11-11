import config from '../../config.json'

export async function addAServer() {
    console.log('Testing addAServer')
    const response = await executeOnTerminal("test", config.hostIP)
    const terminalText = await response.text()
    if (response) {
        console.log(response)
        return terminalText
    }
}

function stripCR(command) {
    return typeof command === 'string' ? command.replace(/\r/g, '') : command
}

export async function executeOnTerminal(operation, ip) {

    const fetchHostIp = `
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

    const ping = 'ping -c 4 www.google.com'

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
        fetchHostIp,
        test,
        dockerPsA,
        reboot,
        ping,
        fetchIP,
        dockerWelcome,
        chmodUpdateRackie,
        resumeUpdateRackie,
        getCpuSerial,
        fetchLicenseHash,
        serverStatus
    }

    return await fetch(`http://${config.hostIP}:${config.backendPort}/run`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
            command: stripCR(commands[operation] ?? operation)
        }),
    });

}