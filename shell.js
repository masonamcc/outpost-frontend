// Live SSH sessions for the frontend's terminal drawer, over a WebSocket at
// /shell (/api/shell through nginx).
//
// `ssh` runs on the host (through nsenter in Docker, like every other
// command) inside a pseudo-terminal, so full-screen programs, colours, Ctrl+C
// and window resizing all work.
//
// Protocol: JSON text messages.
//   client -> server  {type: 'start', token, user, password, ipAddress, cols, rows}   (first message)
//                     {type: 'input', data}
//                     {type: 'resize', cols, rows}
//   server -> client  {type: 'output', data}
//                     {type: 'error', message}   (then the socket closes)
//                     {type: 'exit', code}       (then the socket closes)
//
// The token is sent in the first message rather than the URL, so it never
// ends up in proxy logs. The password is typed into ssh's own password prompt
// once, and is never put on a command line or in the environment.

const { WebSocketServer } = require('ws');
const { URL } = require('url');
const access = require('./access');
const { requireSshLogin, ActionError } = require('./actions');

let pty = null;
try {
    pty = require('@lydell/node-pty');
} catch (err) {
    console.error('SSH sessions are unavailable: could not load node-pty.', err.message);
}

const MAX_SESSIONS_PER_USER = 4;
const MAX_SESSIONS = 16;
const START_TIMEOUT_MS = 10_000;     // to send the start message
const TOKEN_RECHECK_MS = 60_000;     // a revoked token or removed permission ends the session
const PROMPT_WINDOW = 512;           // characters of output searched for the password prompt

const PASSWORD_PROMPT = /password[^\n]*:\s*$/i;
// Terminal escape sequences (colours, window titles) that can follow the
// prompt; they're ignored when looking for it.
const ESCAPES = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[ -\/]*[@-~]/g;

const clampSize = (value, fallback, max) => {
    const n = Math.floor(Number(value));
    return Number.isFinite(n) && n > 0 ? Math.min(n, max) : fallback;
};

module.exports = function attachShell(server, { verifyToken, isDocker }) {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
    const sessions = new Map(); // username -> count
    let total = 0;

    server.on('upgrade', (req, socket, head) => {
        let pathname;
        try {
            pathname = new URL(req.url, 'http://localhost').pathname;
        } catch {
            pathname = '';
        }
        if (pathname !== '/shell') return socket.destroy();
        wss.handleUpgrade(req, socket, head, (ws) => handleConnection(ws));
    });

    function handleConnection(ws) {
        const send = (message) => {
            if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
        };
        const fail = (message) => {
            send({ type: 'error', message });
            ws.close();
        };

        const startTimer = setTimeout(() => fail('No session was started.'), START_TIMEOUT_MS);
        let proc = null;
        let user = null;
        let recheck = null;

        ws.on('message', (raw) => {
            let message;
            try {
                message = JSON.parse(raw.toString());
            } catch {
                return;
            }

            if (!proc) {
                if (message?.type !== 'start' || user) return;
                clearTimeout(startTimer);
                start(message);
                return;
            }

            if (message.type === 'input' && typeof message.data === 'string') {
                proc.write(message.data);
            } else if (message.type === 'resize') {
                try {
                    proc.resize(clampSize(message.cols, 80, 500), clampSize(message.rows, 24, 200));
                } catch { /* the process may already be gone */ }
            }
        });

        ws.on('close', () => {
            clearTimeout(startTimer);
            clearInterval(recheck);
            if (proc) {
                try { proc.kill(); } catch { /* already exited */ }
            }
        });

        function start(message) {
            if (!pty) return fail('SSH sessions are unavailable on this server.');

            user = verifyToken(message.token);
            if (!user) return fail('Sign in required.');
            if (!access.can(user, ['ssh'])) return fail("Your account doesn't have access to SSH. Ask an admin.");

            let login;
            try {
                login = requireSshLogin(message);
            } catch (err) {
                if (err instanceof ActionError) return fail(err.message);
                throw err;
            }

            const denied = access.deniedTarget(user, { ips: [login.ipAddress] });
            if (denied) return fail(access.noServerAccess(denied));

            const mine = sessions.get(user.username) || 0;
            if (mine >= MAX_SESSIONS_PER_USER) return fail(`You already have ${MAX_SESSIONS_PER_USER} SSH sessions open. Close one first.`);
            if (total >= MAX_SESSIONS) return fail('Too many SSH sessions are open on this server. Try again later.');

            // Password logins only: the host's own SSH keys must never let
            // someone into a machine without that machine's password.
            const autoPassword = login.password !== '';
            const sshArgs = [
                '-o', 'StrictHostKeyChecking=accept-new',
                '-o', 'ConnectTimeout=10',
                '-o', 'LogLevel=ERROR',
                '-o', 'PubkeyAuthentication=no',
                '-o', 'GSSAPIAuthentication=no',
                '-o', 'PreferredAuthentications=keyboard-interactive,password',
                '-o', `NumberOfPasswordPrompts=${autoPassword ? 1 : 3}`,
                '-o', 'ServerAliveInterval=30',
                `${login.user}@${login.ipAddress}`,
            ];
            const [file, args] = isDocker
                ? ['nsenter', ['--target', '1', '--mount', '--uts', '--net', '--pid', '--', 'ssh', ...sshArgs]]
                : ['ssh', sshArgs];

            try {
                proc = pty.spawn(file, args, {
                    name: 'xterm-256color',
                    cols: clampSize(message.cols, 80, 500),
                    rows: clampSize(message.rows, 24, 200),
                    cwd: '/',
                    env: { ...process.env, TERM: 'xterm-256color', LANG: process.env.LANG || 'C.UTF-8' },
                });
            } catch (err) {
                return fail(`Could not start ssh: ${err.message}`);
            }

            sessions.set(user.username, mine + 1);
            total++;
            console.log(`${user.username}: SSH session to ${login.user}@${login.ipAddress}`);

            // Answer ssh's password prompt once, with the password sent at start.
            let promptTail = '';
            let answered = !autoPassword;

            proc.onData((data) => {
                if (!answered) {
                    promptTail = (promptTail + data).slice(-PROMPT_WINDOW);
                    if (PASSWORD_PROMPT.test(promptTail.replace(ESCAPES, ''))) {
                        answered = true;
                        proc.write(`${login.password}\r`);
                        login.password = '';
                    }
                }
                send({ type: 'output', data });
            });

            proc.onExit(({ exitCode }) => {
                const left = (sessions.get(user.username) || 1) - 1;
                if (left > 0) sessions.set(user.username, left); else sessions.delete(user.username);
                total--;
                clearInterval(recheck);
                proc = null;
                send({ type: 'exit', code: exitCode });
                ws.close();
            });

            recheck = setInterval(() => {
                const current = verifyToken(message.token);
                if (!current || !access.can(current, ['ssh'])) fail('Your session or access has ended.');
            }, TOKEN_RECHECK_MS);
        }
    }
};
