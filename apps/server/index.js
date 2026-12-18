const express = require('express');
const { spawn } = require('child_process');
const cors = require('cors');
const fs = require('fs');
const {homedir} = require("node:os");
const {join} = require("node:path");
const YAML = require('yaml');
const { execSync } = require('child_process');
const auth = require('./auth');
const access = require('./access');
const { actions, ActionError } = require('./actions');
const Database = require('better-sqlite3');

// ---------- Persistent storage ----------
// Lives in the same data directory as the accounts (CARRIER_DATA_DIR, mounted
// as a volume by the installer), so saved data survives container updates.
const dbFile = join(auth.DATA_DIR, 'carrier.db');
// Databases from before the rename to Carrier. The main file goes last, so an
// interrupted rename is picked up again on the next start.
if (!fs.existsSync(dbFile)) {
    for (const suffix of ['-wal', '-shm', '']) {
        const oldFile = join(auth.DATA_DIR, `outpost.db${suffix}`);
        if (fs.existsSync(oldFile)) fs.renameSync(oldFile, dbFile + suffix);
    }
}
const db = new Database(dbFile);
db.pragma('journal_mode = WAL');
db.exec(`
    CREATE TABLE IF NOT EXISTS kv (
        key        TEXT PRIMARY KEY,
        value      TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
`);

const kvGet = db.prepare('SELECT value FROM kv WHERE key = ?');
const kvSet = db.prepare(`
    INSERT INTO kv (key, value, updated_at) VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
`);
const kvDel = db.prepare('DELETE FROM kv WHERE key = ?');
const kvList = db.prepare('SELECT key, updated_at FROM kv ORDER BY key');

// The frontend stores every key as { value }, so the saved servers are
// { value: [...] } (see the frontend's database-scripts.js).
function readComponents() {
    const row = kvGet.get('components');
    if (!row) return [];
    try {
        const list = JSON.parse(row.value)?.value;
        return Array.isArray(list) ? list : [];
    } catch {
        return [];
    }
}
// Which saved servers each user can use is worked out from this list.
access.useComponents(readComponents);

const app = express();
const HOST = '0.0.0.0';
const PORT = 4456;

// In Docker the backend is only reached through the frontend's nginx proxy,
// which passes the real client IP in X-Forwarded-For. TRUST_PROXY=1 (set in the
// installer's compose file) makes req.ip use it, so sign-in lockouts apply per
// device instead of to everyone at once. Leave it unset when the backend is
// reachable directly (e.g. dev), or clients could fake their IP.
if (process.env.TRUST_PROXY) {
    app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
}

app.use(cors({
    origin: (origin, callback) => {
        if (!origin) return callback(null, true);

        try {
            const { port } = new URL(origin);
            callback(null, port === '4455');
        } catch {
            callback(null, false);
        }
    }
}));
app.use(express.json());

// Public: account setup/sign-in and the health check. Everything else
// (including /run) requires a signed-in user.
app.use('/auth', auth.router);
app.use((req, res, next) => {
    if (req.path === '/health') return next();
    auth.requireAuth(req, res, next);
});

const userHome = execSync(
    "echo /home/$(who | awk 'NR==1{print $1}')"
)
    .toString()
    .trim();

// Detect if we're running inside Docker
const composePath = '/opt/rackie/apps/docker-compose.yml';

console.log(composePath);

const isDocker =
    fs.existsSync('/.dockerenv') ||
    (fs.existsSync('/proc/1/cgroup') &&
        fs.readFileSync('/proc/1/cgroup', 'utf8').includes('docker'));

console.log(`Running ${isDocker ? 'inside Docker' : 'on host'}`);

app.get('/apps', access.requireAdmin, (req, res) => {
    console.log('Getting installed apps.');

    const file = fs.readFileSync(composePath, 'utf8');

    const compose = YAML.parse(file);

    res.json(compose);
});

function runShell(command, cwd) {
    return new Promise((resolve, reject) => {
        const proc = isDocker
            ? spawn(
                'nsenter',
                ['--target', '1', '--mount', '--uts', '--net', '--pid', '--', 'sh', '-c', command],
                { cwd: cwd || '/' }
            )
            : spawn('sh', ['-c', command], { cwd: cwd || '/' });

        let output = '';
        proc.stdout.on('data', data => { output += data; });
        proc.stderr.on('data', data => { output += data; });

        proc.on('close', code => {
            if (code === 0) {
                resolve(output);
            } else {
                reject(new Error(`exit code ${code}: ${output}`));
            }
        });

        proc.on('error', reject);
    });
}

// ---------- Updates ----------
// GET /update/status, POST /update/apply (see updates.js). Behind sign-in.
// Anyone can see whether an update exists; installing one needs the feature.
app.post('/update/apply', access.requirePermission('updates'));
app.use('/update', require('./updates')({ hostShell: runShell, isDocker }));

// Runs a shell command on the host (or locally in dev) and streams its
// stdout/stderr back, ending with "[exit code: N]". `env`: extra environment,
// for secrets that mustn't be in `command` (it's on nsenter's command line,
// readable by anyone on the host). nsenter passes it on to sh.
function streamCommand(res, command, env) {
    const options = { cwd: '/', env: { ...process.env, ...env } };
    const proc = isDocker
        ? spawn(
            'nsenter',
            ['--target', '1', '--mount', '--uts', '--net', '--pid', '--', 'sh', '-c', command],
            options
        )
        : spawn('sh', ['-c', command], options);

    res.setHeader('Content-Type', 'text/plain');
    res.setHeader('Transfer-Encoding', 'chunked');

    proc.stdout.on('data', data => res.write(data));
    proc.stderr.on('data', data => res.write(data));

    proc.on('close', code => {
        res.write(`
[exit code: ${code}]`);
        res.end();
    });

    proc.on('error', err => {
        res.write(`
[error: ${err.message}]`);
        res.end();
    });
}

// ---------- Actions ----------
// POST /action/<name> { params }: a named command from actions.js, allowed
// only if one of the user's groups has the feature it belongs to.
app.post('/action/:name', (req, res) => {
    const action = Object.hasOwn(actions, req.params.name) ? actions[req.params.name] : null;
    if (!action) return res.status(404).json({ error: 'No such action' });

    if (!access.can(req.user, action.permission)) {
        return res.status(403).json({ error: "Your account doesn't have access to this. Ask an admin." });
    }
    const denied = access.deniedTarget(req.user, action.targets?.(req.body?.params || {}));
    if (denied) return res.status(403).json({ error: access.noServerAccess(denied) });

    let command;
    let env;
    try {
        command = action.build(req.body?.params || {});
        env = action.env?.(req.body?.params || {});
    } catch (err) {
        if (err instanceof ActionError) return res.status(err.status).json({ error: err.message });
        throw err;
    }

    console.log(`${req.user.username}: action ${req.params.name}`);
    streamCommand(res, command, env);
});

// Raw shell commands, as root on the host. Admins only.
app.post('/run', access.requireAdmin, (req, res) => {
    const { command } = req.body;

    console.log(`${req.user.username}: /run`);

    if (!command) {
        return res.status(400).json({ error: 'command is required' });
    }

    streamCommand(res, command);
});

// ---------- Scripts ----------
// Saved scripts and running them on saved servers over SSH (see scripts.js).
app.use('/scripts', require('./scripts')({ db, streamCommand }));

// ---------- Files ----------
// Browsing, viewing and downloading files on saved servers over SSH (see files.js).
// Runs in its own process group so a cancelled download can stop all of it.
// `env`: extra environment (SSHPASS), as for streamCommand.
function hostSpawn(command, env) {
    const options = { cwd: '/', detached: true, env: { ...process.env, ...env } };
    return isDocker
        ? spawn(
            'nsenter',
            ['--target', '1', '--mount', '--uts', '--net', '--pid', '--', 'sh', '-c', command],
            options
        )
        : spawn('sh', ['-c', command], options);
}
app.use('/files', require('./files')({ hostSpawn }));

// ---------- Server time ----------
// GET /time -> { now, offsetMinutes, zone }: the host's clock (ms since the
// epoch) and its timezone, for the clock in the navbar. The container shares
// the host's clock but maybe not its timezone, so the zone comes from `date`
// on the host. It's cached for 10 minutes; the time itself is always fresh.
let hostZone = null; // { offsetMinutes, zone, at }
function readHostZone() {
    return new Promise((resolve) => {
        const proc = hostSpawn("date '+%z %Z'");
        let out = '';
        proc.stdout.on('data', (data) => { out += data; });
        proc.on('error', () => resolve(null));
        proc.on('close', () => {
            const match = /^([+-])(\d{2})(\d{2}) (\S+)/.exec(out.trim());
            if (!match) return resolve(null);
            const minutes = Number(match[2]) * 60 + Number(match[3]);
            resolve({ offsetMinutes: match[1] === '-' ? -minutes : minutes, zone: match[4] });
        });
    });
}
app.get('/time', async (req, res) => {
    if (!hostZone || Date.now() - hostZone.at > 10 * 60_000) {
        const zone = await readHostZone();
        hostZone = zone
            ? { ...zone, at: Date.now() }
            : { offsetMinutes: -new Date().getTimezoneOffset(), zone: '', at: Date.now() };
    }
    res.json({ now: Date.now(), offsetMinutes: hostZone.offsetMinutes, zone: hostZone.zone });
});

// ---------- Accounts & groups (admins only) ----------
app.use('/admin', access.router);

// ---------- Storage endpoints ----------
// Behind sign-in like everything else except /health and /auth. Anyone signed
// in can read. The saved device list ("components") can be changed by the
// features that edit it, each only as far as it needs (access.mergeComponents),
// and cleared only with Manage servers; any other key only by admins. Each user
// only sees and changes the saved servers their groups allow (access.js).
const COMPONENT_EDITORS = ['servers', 'discover', 'wake', 'wol'];

function canWriteKey(req, res, next) {
    if (req.params.key === 'components') return access.requirePermission(...COMPONENT_EDITORS)(req, res, next);
    return access.requireAdmin(req, res, next);
}

app.get('/store', (req, res) => {
    res.json(kvList.all());
});

app.get('/store/:key', (req, res) => {
    const row = kvGet.get(req.params.key);
    if (!row) return res.status(404).json({ error: 'not found' });
    const value = JSON.parse(row.value);
    if (req.params.key === 'components') {
        // Only the servers this user's groups allow, in the same { value } wrapper.
        return res.json({ ...value, value: access.visibleComponents(req.user, value?.value) });
    }
    res.json(value);
});

app.put('/store/:key', canWriteKey, (req, res) => {
    let value = req.body;
    if (req.params.key === 'components') {
        // Servers the user can't see are kept (see access.mergeComponents).
        const merged = access.mergeComponents(req.user, value?.value);
        if (merged.error) return res.status(403).json({ error: merged.error });
        value = { ...value, value: merged.components };
    }
    kvSet.run(req.params.key, JSON.stringify(value));
    res.json({ ok: true });
});

app.delete('/store/:key', canWriteKey, (req, res) => {
    if (req.params.key === 'components' && !access.can(req.user, ['servers'])) {
        return res.status(403).json({ error: "Your account can't remove servers. Ask an admin." });
    }
    if (req.params.key === 'components' && access.serverScope(req.user)) {
        return res.status(403).json({ error: 'Your account can only use some servers, so it can\'t clear the server list.' });
    }
    kvDel.run(req.params.key);
    res.json({ ok: true });
});

app.get('/health', (req, res) => {
    res.json({
        status: 'ok',
        uptime: process.uptime(),
        docker: isDocker
    });
});

const server = app.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT}`);
});

// ---------- Live SSH sessions ----------
// WebSocket at /shell (see shell.js). It signs in with its first message,
// since browsers can't send an Authorization header on a WebSocket.
require('./shell')(server, { verifyToken: auth.verifyToken, isDocker });

function saveFile(compose) {
    fs.writeFileSync(composePath, YAML.stringify(compose));
}