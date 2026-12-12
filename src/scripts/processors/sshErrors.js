// Shared by everything that logs in to another machine over SSH (Wake-on-LAN
// setup, scripts): reads why a login or sudo attempt failed from the output.

// The "[exit code: N]" the backend ends every streamed command with.
export function exitCode(output) {
    const match = String(output || '').match(/\[exit code: (\d+)\]\s*$/)
    return match ? Number(match[1]) : null
}

// A plain-English reason the SSH login or sudo failed, or null if the output
// doesn't look like either.
export function sshLoginError(output, code) {
    const text = String(output || '')
    if (/incorrect password attempt|Sorry, try again|no password was provided|a password is required/i.test(text)) {
        return "sudo didn't accept the password. Use an admin user's password, or log in as root."
    }
    if (/not in the sudoers|not allowed to (run|execute)|may not run sudo/i.test(text)) {
        return "That user isn't allowed to use sudo. Log in as root or an admin user."
    }
    if (/sudo: (command )?not found/i.test(text)) {
        return "sudo isn't installed on that machine. Log in as root instead."
    }
    if (code === 5 || /Permission denied/i.test(text)) return 'Wrong username or password.'
    if (/HOST IDENTIFICATION HAS CHANGED|Host key verification failed/i.test(text)) {
        return "This machine's SSH key has changed since the server last connected to it. If that's expected, run ssh-keygen -R <ip> on the Outpost server and try again."
    }
    if (/Connection refused/i.test(text)) return "SSH isn't running on that machine (connection refused)."
    if (/timed out|No route to host|Host is unreachable|Network is unreachable/i.test(text)) {
        return "Couldn't reach it. It needs to be turned on and on the network."
    }
    if (/sshpass: (command )?not found/i.test(text)) return "sshpass isn't installed on the Outpost server."
    return null
}
