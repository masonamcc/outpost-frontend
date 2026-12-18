// Browsing, copying, moving and deleting files on saved servers over SSH.
//
//   POST /files/list      { user, password, ipAddress, sudo, path }
//                         -> { path, entries: [...], truncated, total }
//                         An empty path lists the SSH user's home folder.
//   POST /files/read      { ...login, path }
//                         -> { path, size, truncated, binary, content }
//                         The first MAX_PREVIEW bytes, for showing in the browser.
//   POST /files/download  { ...login, path } -> the file's bytes
//   POST /files/upload    body: the file; header X-Carrier-Upload: base64 JSON { ...login, dir, name }
//                         -> { ok: true }. Needs "Upload, copy, move and delete files".
//   POST /files/delete    { ...login, dir, names } -> { ok: true }
//                         Deletes entries of one folder. Needs "Upload, copy, move and delete files".
//   POST /files/transfer  { from: {...login, dir}, to: {...login, dir}, names, mode }
//                         Copies or moves entries of one folder to a folder on
//                         the same or another server. Needs "Upload, copy, move and delete files".
//
// All need the "Browse files" feature. Every request logs in again with the
// password it's given; nothing is kept between requests. (SSH connection
// sharing would be faster, but the next request would get in on the shared
// connection without its password being checked.)
//
// Errors: 400 { error } for a path that won't work (doesn't exist, not a
// folder, permission denied...). 502 { error, output, exitCode } when the SSH
// login or sudo failed; `output` is ssh's/sudo's stderr, which the frontend's
// sshErrors.js turns into a reason.
//
// Listing needs GNU find (for -printf) on the other machine; transfers need tar and du.

const posix = require('node:path').posix;
const express = require('express');
const access = require('./access');
const { ActionError, shellQuote, requireSshLogin, sshExec, sshEnv } = require('./actions');

const MAX_ENTRIES = 5000;
const MAX_LIST_BYTES = 16 * 1024 * 1024;
const MAX_PREVIEW = 1024 * 1024;
const TIMEOUT_MS = 30_000;
const FIELDS = 9; // per entry in the listing, see LIST_FORMAT

// type, link target's type, size, modified (epoch seconds), mode (-rwxr-xr-x),
// owner, group, name, link target. NUL-separated: the only byte names can't contain.
const LIST_FORMAT = '%y\\0%Y\\0%s\\0%T@\\0%M\\0%u\\0%g\\0%f\\0%l\\0';

// Exit codes the remote scripts use for "that path won't work".
const NOT_FOUND = 66;
const WRONG_KIND = 67;
const NO_PERMISSION = 68;
const NO_GNU_FIND = 70;
const NOT_REGULAR = 71;

function pathError(code, kind, sudo) {
    switch (code) {
        case NOT_FOUND: return sudo
            ? "That path doesn't exist."
            : "That path doesn't exist, or you need sudo to see it.";
        case WRONG_KIND: return kind === 'list' ? "That's a file, not a folder." : "That's a folder, not a file.";
        case NO_PERMISSION: return sudo
            ? 'Permission denied, even with sudo.'
            : 'Permission denied. Log in again with sudo to see it.';
        case NO_GNU_FIND: return "Browsing needs GNU find on that server, and its find doesn't support -printf.";
        case NOT_REGULAR: return "That's a device, socket or pipe, not a regular file, so it can't be opened.";
        default: return null;
    }
}

function cleanPath(value, allowEmpty) {
    if (value === undefined || value === null || value === '') {
        if (allowEmpty) return '';
        throw new ActionError('Path is required');
    }
    if (typeof value !== 'string' || value.length > 4096 || value.includes('\0')) {
        throw new ActionError('Not a valid path');
    }
    if (!value.startsWith('/')) throw new ActionError('Paths need to start with /');
    const normal = posix.normalize(value);
    return normal.length > 1 ? normal.replace(/\/+$/, '') : normal;
}

// The command run on the other machine: `script` as the SSH user, or as root
// through sudo -S (the password comes in on stdin, see sshExec). The script
// gets the SSH user's home folder as $1 either way.
function remote(script, sudo) {
    const inner = `sh -c ${shellQuote(script)} sh "$HOME"`;
    const outer = sudo
        ? `if [ "$(id -u)" -eq 0 ]; then ${inner}; else sudo -S -p '' ${inner}; fi`
        : `${inner} </dev/null`;
    return `sh -c ${shellQuote(outer)}`;
}

function listScript(path) {
    return `
p=${shellQuote(path)}
[ -n "$p" ] || p=\${1:-/}
if [ ! -d "$p" ]; then
    [ -e "$p" ] && exit ${WRONG_KIND}
    exit ${NOT_FOUND}
fi
cd -- "$p" 2>/dev/null || exit ${NO_PERMISSION}
[ -r . ] || exit ${NO_PERMISSION}
find . -maxdepth 0 -printf '' 2>/dev/null || exit ${NO_GNU_FIND}
printf '%s\\0' "$(pwd)"
find . -mindepth 1 -maxdepth 1 -printf '${LIST_FORMAT}' 2>/dev/null
exit 0
`;
}

// ---------- copying and moving ----------

// Names of entries in one folder: no slashes, not . or ..
function cleanNames(value) {
    if (!Array.isArray(value) || value.length === 0) throw new ActionError('Pick something to copy or move');
    if (value.length > 1000) throw new ActionError('Too many items at once');
    const names = value.map(name => {
        if (typeof name !== 'string' || !name || name.length > 255 || name.includes('/') || name.includes('\0') || name === '.' || name === '..') {
            throw new ActionError('Not a valid file name');
        }
        return name;
    });
    return [...new Set(names)];
}

const quoteAll = (names) => names.map(shellQuote).join(' ');

// Exit codes for transfers, on top of the ones above.
const EXISTS = 72;
const SUDO_FAILED = 73;
const INTO_ITSELF = 74;
const INCOMPLETE = 75;

// Writes stdin to a temporary file in dir, then renames it to name, so a cut-off
// upload never leaves a half file under the real name. Refuses to replace anything.
function uploadScript(dir, name, size) {
    return `
cd -- ${shellQuote(dir)} 2>/dev/null || { [ -e ${shellQuote(dir)} ] && exit ${WRONG_KIND}; exit ${NOT_FOUND}; }
n=${shellQuote(name)}
if [ -e "$n" ] || [ -L "$n" ]; then exit ${EXISTS}; fi
t=".carrier-upload.$$"
cat > "$t" 2>/dev/null || { rm -f "$t"; exit ${NO_PERMISSION}; }
got=$(wc -c < "$t" | tr -d ' ')
if [ "$got" != ${size} ]; then rm -f "$t"; exit ${INCOMPLETE}; fi
if [ -e "$n" ] || [ -L "$n" ]; then rm -f "$t"; exit ${EXISTS}; fi
mv -- "$t" "$n" 2>/dev/null || { rm -f "$t"; exit ${NO_PERMISSION}; }
exit 0
`;
}

function transferError(code, sudo, side) {
    const where = side === 'to' ? 'the destination' : 'the source';
    switch (code) {
        case EXISTS: return 'Something with the same name is already there. Nothing was copied.';
        case INTO_ITSELF: return "A folder can't be copied or moved into itself.";
        case NOT_FOUND: return side === 'to'
            ? "The destination folder doesn't exist."
            : "Some of those files aren't there any more. Refresh and try again.";
        case WRONG_KIND: return "The destination isn't a folder.";
        case NO_PERMISSION: return sudo
            ? `Permission denied on ${where}, even with sudo.`
            : `Permission denied on ${where}. Log in to that server with sudo and try again.`;
        default: return null;
    }
}

// Packs the entries into a tar on stdout. Prints "SIZE <bytes>" on stderr
// first, for the progress bar.
function packScript(dir, names) {
    return `
cd -- ${shellQuote(dir)} 2>/dev/null || exit ${NOT_FOUND}
for n in ${quoteAll(names)}; do
    [ -e "$n" ] || [ -L "$n" ] || exit ${NOT_FOUND}
    [ -r "$n" ] || exit ${NO_PERMISSION}
done
size=$(du -sbc -- ${quoteAll(names)} 2>/dev/null | tail -n 1 | cut -f 1)
echo "SIZE \${size:-0}" >&2
exec tar -cf - -- ${quoteAll(names)}
`;
}

// Unpacks a tar from stdin, after checking nothing would be overwritten.
function unpackScript(dir, names) {
    return `
d=${shellQuote(dir)}
if [ ! -d "$d" ]; then
    [ -e "$d" ] && exit ${WRONG_KIND}
    exit ${NOT_FOUND}
fi
cd -- "$d" 2>/dev/null || exit ${NO_PERMISSION}
[ -w . ] || exit ${NO_PERMISSION}
for n in ${quoteAll(names)}; do
    if [ -e "$n" ] || [ -L "$n" ]; then exit ${EXISTS}; fi
done
exec tar -xpf -
`;
}

// Both ends on one server: cp -a or mv there, without going through Carrier.
function localScript(fromDir, toDir, names, mode) {
    return `
s=${shellQuote(fromDir)}
d=${shellQuote(toDir)}
cd -- "$s" 2>/dev/null || exit ${NOT_FOUND}
if [ ! -d "$d" ]; then
    [ -e "$d" ] && exit ${WRONG_KIND}
    exit ${NOT_FOUND}
fi
[ -w "$d" ] || exit ${NO_PERMISSION}
for n in ${quoteAll(names)}; do
    [ -e "$n" ] || [ -L "$n" ] || exit ${NOT_FOUND}
    if [ -e "$d/$n" ] || [ -L "$d/$n" ]; then exit ${EXISTS}; fi
    case "$d/" in "$s/$n/"*) exit ${INTO_ITSELF} ;; esac
done
${mode === 'move' ? 'exec mv --' : 'exec cp -a --'} ${quoteAll(names)} "$d/"
`;
}

function removeScript(dir, names) {
    return `
cd -- ${shellQuote(dir)} 2>/dev/null || exit ${NOT_FOUND}
exec rm -rf -- ${quoteAll(names)}
`;
}

// Deletes, then reports anything still there as "permission denied".
function deleteScript(dir, names) {
    return `
cd -- ${shellQuote(dir)} 2>/dev/null || exit ${NOT_FOUND}
rm -rf -- ${quoteAll(names)} 2>/dev/null
for n in ${quoteAll(names)}; do
    if [ -e "$n" ] || [ -L "$n" ]; then exit ${NO_PERMISSION}; fi
done
exit 0
`;
}

// Like remote(), but the script reads data on stdin. With sudo the password
// comes first, on its own line: the shell reads it, checks it with sudo -v,
// and the script then runs under sudo -n with the rest of stdin.
function remoteWithInput(script, sudo) {
    const inner = `sh -c ${shellQuote(script)} sh "$HOME"`;
    if (!sudo) return `sh -c ${shellQuote(inner)}`;
    const outer = `IFS= read -r pw
if [ "$(id -u)" -eq 0 ]; then exec ${inner}; fi
printf '%s\\n' "$pw" | sudo -S -p '' -v 2>/dev/null || exit ${SUDO_FAILED}
exec sudo -n ${inner}`;
    return `sh -c ${shellQuote(outer)}`;
}

// Prints "OK <size>\n", then the file (or its first `limit` bytes).
function readScript(path, limit) {
    return `
p=${shellQuote(path)}
[ -d "$p" ] && exit ${WRONG_KIND}
[ -e "$p" ] || exit ${NOT_FOUND}
[ -f "$p" ] || exit ${NOT_REGULAR}
[ -r "$p" ] || exit ${NO_PERMISSION}
size=$(stat -L -c %s -- "$p" 2>/dev/null || wc -c < "$p") || exit ${NO_PERMISSION}
printf 'OK %s\\n' $size
${limit ? `exec head -c ${Number(limit)} -- "$p"` : 'exec cat -- "$p"'}
`;
}

const TYPES = { f: 'file', d: 'dir', l: 'link' };
const TARGET_TYPES = { f: 'file', d: 'dir', N: 'broken', L: 'broken' };

function parseListing(stdout) {
    const parts = stdout.toString('utf8').split('\0');
    const path = parts[0];
    const fields = parts.slice(1);
    const total = Math.floor(fields.length / FIELDS);
    const entries = [];
    for (let i = 0; i < Math.min(total, MAX_ENTRIES); i++) {
        const [y, Y, size, modified, mode, owner, group, name, target] = fields.slice(i * FIELDS, (i + 1) * FIELDS);
        const entry = {
            name,
            type: TYPES[y] || 'other',
            size: Number(size) || 0,
            modified: Math.round(Number(modified) * 1000) || null,
            mode,
            owner,
            group,
        };
        if (y === 'l') {
            entry.target = target;
            entry.targetType = TARGET_TYPES[Y] || 'other';
        }
        entries.push(entry);
    }
    return { path, entries, total };
}

// Stops the whole process group (nsenter, sh, sshpass, ssh).
function killGroup(proc) {
    try {
        process.kill(-proc.pid, 'SIGTERM');
    } catch {
        try { proc.kill('SIGTERM'); } catch { /* already gone */ }
    }
}

// "attachment" with the file's name, plain ASCII for old clients plus UTF-8.
function contentDisposition(name) {
    const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, '_') || 'download';
    return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

module.exports = function filesRouter({ hostSpawn }) {
    // Runs `command` on the host and collects its output. `env`: extra
    // environment, sshEnv(login) for an SSH command.
    // timeoutMs 0: no time limit (copies can take a while).
    function capture(command, env, maxBytes, timeoutMs = TIMEOUT_MS) {
        return new Promise((resolve) => {
            const proc = hostSpawn(command, env);
            const chunks = [];
            let bytes = 0;
            let stderr = '';
            let timedOut = false;
            let overflow = false;
            let done = false;

            const timer = timeoutMs ? setTimeout(() => { timedOut = true; killGroup(proc); }, timeoutMs) : null;
            const finish = (code) => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                resolve({ code, stdout: Buffer.concat(chunks), stderr, timedOut, overflow });
            };

            proc.stdout.on('data', (chunk) => {
                if (overflow) return;
                bytes += chunk.length;
                if (bytes > maxBytes) {
                    overflow = true;
                    chunks.push(chunk.subarray(0, chunk.length - (bytes - maxBytes)));
                    killGroup(proc);
                    return;
                }
                chunks.push(chunk);
            });
            proc.stderr.on('data', (data) => { if (stderr.length < 16384) stderr += data; });
            proc.on('error', (err) => { stderr += err.message; finish(null); });
            proc.on('close', finish);
        });
    }

    function fail(res, result, kind, sudo) {
        if (result.timedOut) return res.status(504).json({ error: 'The server took too long to answer.' });
        const message = pathError(result.code, kind, sudo);
        if (message) return res.status(400).json({ error: message });
        res.status(502).json({
            error: "Couldn't get that from the server.",
            output: result.stderr.trim(),
            exitCode: result.code,
        });
    }

    // ActionError -> 400 with its message; works for async handlers too.
    const handle = (fn) => (req, res, next) => {
        Promise.resolve()
            .then(() => fn(req, res, next))
            .catch((err) => {
                if (err instanceof ActionError) return res.status(err.status).json({ error: err.message });
                next(err);
            });
    };

    function request(body, allowEmptyPath) {
        const login = requireSshLogin(body);
        const sudo = body?.sudo === true;
        const path = cleanPath(body?.path, allowEmptyPath);
        return { login, sudo, path, env: sshEnv(login), command: (script) => sshExec(login, remote(script, sudo), sudo) };
    }

    const router = express.Router();
    router.use(access.requirePermission('files'));
    // Only servers the user's groups allow (/transfer checks both of its own).
    // (/upload's body is the file, so it checks its server itself.)
    router.use((req, res, next) => req.path === '/transfer' || req.path === '/upload' ? next() : access.requireServer(req, res, next));

    router.post('/list', handle(async (req, res) => {
        const { sudo, path, env, command } = request(req.body, true);
        const result = await capture(command(listScript(path)), env, MAX_LIST_BYTES);
        // A listing cut short (too big) is still worth showing.
        if (result.code !== 0 && !result.overflow) return fail(res, result, 'list', sudo);
        if (!result.stdout.includes(0)) return fail(res, result, 'list', sudo);

        const { path: resolved, entries, total } = parseListing(result.stdout);
        res.json({ path: resolved, entries, total, truncated: result.overflow || total > entries.length });
    }));

    router.post('/read', handle(async (req, res) => {
        const { login, sudo, path, env, command } = request(req.body, false);
        const result = await capture(command(readScript(path, MAX_PREVIEW)), env, MAX_PREVIEW + 64);
        const newline = result.stdout.indexOf(10);
        const header = newline === -1 ? null : /^OK (\d+)$/.exec(result.stdout.subarray(0, newline).toString());
        if (!header || (result.code !== 0 && !result.overflow)) return fail(res, result, 'read', sudo);

        const data = result.stdout.subarray(newline + 1);
        const size = Number(header[1]);
        const binary = data.subarray(0, 8000).includes(0);
        console.log(`${req.user.username}: viewed ${path} on ${login.user}@${login.ipAddress}${sudo ? ' with sudo' : ''}`);
        res.json({
            path,
            size,
            truncated: data.length < size || result.overflow,
            binary,
            content: binary ? null : data.toString('utf8'),
        });
    }));

    router.post('/download', handle((req, res) => {
        const { login, sudo, path, env, command } = request(req.body, false);
        const proc = hostSpawn(command(readScript(path, 0)), env);
        let header = Buffer.alloc(0);
        let started = false;
        let stderr = '';

        proc.stderr.on('data', (data) => { if (stderr.length < 16384) stderr += data; });

        proc.stdout.on('data', (chunk) => {
            if (started) {
                if (!res.write(chunk)) {
                    proc.stdout.pause();
                    res.once('drain', () => proc.stdout.resume());
                }
                return;
            }
            header = Buffer.concat([header, chunk]);
            const newline = header.indexOf(10);
            if (newline === -1) {
                if (header.length > 64) killGroup(proc);
                return;
            }
            const match = /^OK (\d+)$/.exec(header.subarray(0, newline).toString());
            if (!match) return killGroup(proc);

            started = true;
            console.log(`${req.user.username}: downloading ${path} from ${login.user}@${login.ipAddress}${sudo ? ' with sudo' : ''}`);
            res.setHeader('Content-Type', 'application/octet-stream');
            res.setHeader('Content-Disposition', contentDisposition(posix.basename(path)));
            res.setHeader('X-File-Size', match[1]);
            res.write(header.subarray(newline + 1));
        });

        proc.on('error', (err) => { stderr += err.message; });
        proc.on('close', (code) => {
            if (!started) return fail(res, { code, stderr, timedOut: false }, 'read', sudo);
            // Cut off partway: drop the connection so the browser sees it failed.
            if (code !== 0) return res.destroy();
            res.end();
        });

        // The browser gave up (or navigated away): stop reading the file.
        res.on('close', () => {
            if (proc.exitCode === null && proc.signalCode === null) killGroup(proc);
        });
    }));

    // POST /files/upload, body: the file's bytes (application/octet-stream).
    // Header X-Carrier-Upload: base64 of JSON { user, password, ipAddress, sudo, dir, name }.
    // One file per request; never replaces an existing file. -> { ok: true }
    router.post('/upload', access.requirePermission('filesWrite'), handle(async (req, res) => {
        let info;
        try {
            info = JSON.parse(Buffer.from(String(req.get('X-Carrier-Upload') || ''), 'base64').toString('utf8'));
        } catch {
            throw new ActionError('Missing upload details');
        }
        const login = requireSshLogin(info);
        const sudo = info?.sudo === true;
        const dir = cleanPath(info?.dir);
        const [name] = cleanNames([info?.name]);
        const size = Number(req.get('Content-Length'));
        if (!Number.isSafeInteger(size) || size < 0) throw new ActionError('Uploads need a Content-Length');

        const denied = access.deniedTarget(req.user, { ips: [login.ipAddress] });
        if (denied) return res.status(403).json({ error: access.noServerAccess(denied) });

        console.log(`${req.user.username}: upload ${name} (${size} bytes) to ${login.ipAddress}:${dir}`);
        const proc = hostSpawn(sshExec(login, remoteWithInput(uploadScript(dir, name, size), sudo), 'stream'), sshEnv(login));
        let stderr = '';
        let finished = false;
        proc.stdout.resume();
        proc.stderr.on('data', (data) => { if (stderr.length < 16384) stderr += data; });
        proc.stdin.on('error', () => { /* it exited early; its exit code says why */ });
        proc.on('error', (err) => { stderr += err.message; });
        if (sudo) proc.stdin.write(`${login.password}\n`);
        req.pipe(proc.stdin);

        // The browser gave up: stop, and the size check removes the partial file.
        req.on('close', () => { if (!req.complete && !finished) killGroup(proc); });

        proc.on('close', (code) => {
            finished = true;
            req.unpipe(proc.stdin);
            req.resume(); // throw away whatever is still coming, so the answer gets through
            if (res.headersSent) return;
            if (code === 0) return res.json({ ok: true });
            if (code === EXISTS) return res.status(409).json({ error: `${name} is already there.` });
            if (code === INCOMPLETE) return res.status(400).json({ error: `${name} didn't arrive in full, so it wasn't saved.` });
            if (code === NO_PERMISSION) {
                return res.status(400).json({
                    error: sudo
                        ? 'Permission denied, even with sudo.'
                        : "Permission denied: you can't write to this folder. Log in again with sudo to upload here.",
                });
            }
            if (code === SUDO_FAILED) return res.status(502).json({ error: "sudo didn't accept the password.", output: '', exitCode: code });
            fail(res, { code, stderr, timedOut: false }, 'list', sudo);
        });
    }));

    // POST /files/delete { ...login, sudo, dir, names } -> { ok: true }
    router.post('/delete', access.requirePermission('filesWrite'), handle(async (req, res) => {
        const login = requireSshLogin(req.body);
        const sudo = req.body?.sudo === true;
        const dir = cleanPath(req.body?.dir);
        const names = cleanNames(req.body?.names);
        console.log(`${req.user.username}: delete ${names.length} item${names.length === 1 ? '' : 's'} in ${login.ipAddress}:${dir}`);
        const result = await capture(sshExec(login, remote(deleteScript(dir, names), sudo), sudo), sshEnv(login), 64 * 1024, 0);
        if (result.code === 0) return res.json({ ok: true });
        if (result.code === NOT_FOUND) return res.status(400).json({ error: "That folder doesn't exist any more. Refresh and try again." });
        if (result.code === NO_PERMISSION) {
            return res.status(400).json({
                error: sudo
                    ? "Some of those couldn't be deleted, even with sudo."
                    : "Some of those couldn't be deleted: permission denied. Log in again with sudo to delete them.",
            });
        }
        fail(res, result, 'delete', sudo);
    }));

    // POST /files/transfer { from:{...login, sudo, dir}, to: {...login, sudo, dir}, names, mode: 'copy'|'move' }
    // Streams NDJSON: { total } once the size is known, { done } as bytes go
    // across, then { ok: true } or { error, loginFailed?, side?, output?, exitCode? }.
    router.post('/transfer', access.requirePermission('filesWrite'), handle(async (req, res) => {
        const body = req.body || {};
        const from = { login: requireSshLogin(body.from), sudo: body.from?.sudo === true, dir: cleanPath(body.from?.dir) };
        const to = { login: requireSshLogin(body.to), sudo: body.to?.sudo === true, dir: cleanPath(body.to?.dir) };
        const names = cleanNames(body.names);
        const mode = body.mode === 'move' ? 'move' : 'copy';

        const denied = access.deniedTarget(req.user, { ips: [from.login.ipAddress, to.login.ipAddress] });
        if (denied) return res.status(403).json({ error: access.noServerAccess(denied) });

        const label = `${names.length} item${names.length === 1 ? '' : 's'} from ${from.login.ipAddress}:${from.dir} to ${to.login.ipAddress}:${to.dir}`;
        console.log(`${req.user.username}: ${mode} ${label}`);

        res.setHeader('Content-Type', 'application/x-ndjson');
        res.setHeader('Cache-Control', 'no-cache');
        const send = (line) => { if (!res.writableEnded) res.write(JSON.stringify(line) + '\n'); };
        const finish = (line) => { send(line); if (!res.writableEnded) res.end(); };

        // An exit code -> the line to send. Unknown codes are ssh/sudo login trouble.
        const failure = (code, stderr, side, sudo, timedOut) => {
            if (timedOut) return { error: 'The server took too long to answer.', side };
            const message = transferError(code, sudo, side);
            if (message) return { error: message, side };
            if (code === SUDO_FAILED) return { error: "sudo didn't accept the password.", loginFailed: true, side };
            return {
                error: "Couldn't connect to the server.",
                loginFailed: true,
                side,
                output: stderr.replace(/^SIZE \d+\n?/m, '').trim(),
                exitCode: code,
            };
        };

        // Same server: one cp/mv there.
        if (from.login.ipAddress === to.login.ipAddress) {
            send({ total: null });
            const result = await capture(sshExec(from.login, remote(localScript(from.dir, to.dir, names, mode), from.sudo), from.sudo), sshEnv(from.login), 64 * 1024, 0);
            if (result.code !== 0) return finish(failure(result.code, result.stderr, 'to', from.sudo, result.timedOut));
            return finish({ ok: true });
        }

        // Between servers: tar on one, piped through here into tar on the other.
        const unpackSsh = sshExec(to.login, remoteWithInput(unpackScript(to.dir, names), to.sudo), 'stream');
        const pack = hostSpawn(sshExec(from.login, remote(packScript(from.dir, names), from.sudo), from.sudo), sshEnv(from.login));
        const unpack = hostSpawn(unpackSsh, sshEnv(to.login));
        let packCode;
        let unpackCode;
        let packErr = '';
        let unpackErr = '';
        let sent = 0;
        let lastReport = 0;
        let ended = false;
        let failedFirst = null; // 'from' | 'to': which end went wrong (the other one is then stopped)

        unpack.stdin.on('error', () => { /* it exited early; its exit code says why */ });
        if (to.sudo) unpack.stdin.write(`${to.login.password}\n`);

        pack.stderr.on('data', (data) => {
            if (packErr.length < 16384) packErr += data;
            const size = /^SIZE (\d+)$/m.exec(packErr);
            if (size && !pack.sizeSent) {
                pack.sizeSent = true;
                send({ total: Number(size[1]) });
            }
        });
        unpack.stderr.on('data', (data) => { if (unpackErr.length < 16384) unpackErr += data; });
        unpack.stdout.resume();

        pack.stdout.on('data', (chunk) => {
            sent += chunk.length;
            if (!unpack.stdin.write(chunk)) {
                pack.stdout.pause();
                unpack.stdin.once('drain', () => pack.stdout.resume());
            }
            const now = Date.now();
            if (now - lastReport > 400) {
                lastReport = now;
                send({ done: sent });
            }
        });
        pack.stdout.on('end', () => unpack.stdin.end());

        const settle = async () => {
            if (ended || packCode === undefined || unpackCode === undefined) return;
            ended = true;
            if (failedFirst === 'from') return finish(failure(packCode, packErr, 'from', from.sudo));
            if (failedFirst === 'to') return finish(failure(unpackCode, unpackErr, 'to', to.sudo));
            send({ done: sent });
            if (mode === 'move') {
                const removed = await capture(sshExec(from.login, remote(removeScript(from.dir, names), from.sudo), from.sudo), sshEnv(from.login), 64 * 1024, 0);
                if (removed.code !== 0) {
                    return finish({ error: "Copied, but couldn't remove the originals, so they're on both servers now.", side: 'from' });
                }
            }
            console.log(`${req.user.username}: finished ${mode} of ${label}`);
            finish({ ok: true });
        };

        pack.on('error', (err) => { packErr += err.message; });
        unpack.on('error', (err) => { unpackErr += err.message; });
        pack.on('close', (code) => {
            packCode = code;
            if (code !== 0 && !failedFirst) {
                failedFirst = 'from';
                killGroup(unpack); // don't leave half a copy being written
            }
            settle();
        });
        unpack.on('close', (code) => {
            unpackCode = code;
            if (code !== 0 && !failedFirst) {
                failedFirst = 'to';
                killGroup(pack);
            }
            settle();
        });

        // The browser went away: stop both ends.
        res.on('close', () => {
            if (ended) return;
            ended = true;
            killGroup(pack);
            killGroup(unpack);
        });
    }));

    return router;
};
