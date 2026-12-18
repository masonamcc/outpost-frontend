// SSH options for every login Carrier makes to another machine: the live
// sessions (shell.js) and everything else (actions.js sshExec: scripts, files,
// the SSH test, Wake-on-LAN setup).
//
// Password logins only. ssh runs as root on the host, so without these it
// would try the host's own keys (/root/.ssh/id_*) first, and someone could get
// into any machine that trusts them without that machine's password.

const SSH_AUTH_OPTS = [
    '-o', 'PubkeyAuthentication=no',
    '-o', 'GSSAPIAuthentication=no',
    '-o', 'PreferredAuthentications=keyboard-interactive,password',
];

module.exports = { SSH_AUTH_OPTS };
