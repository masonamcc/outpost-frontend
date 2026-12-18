// Saved scripts, and running scripts on saved servers over SSH.
//
//   GET    /scripts           list (with content)          Run scripts or Write scripts
//   POST   /scripts           { name, description, content }        Write scripts
//   PATCH  /scripts/:id       { name?, description?, content? }     Write scripts
//   DELETE /scripts/:id                                             Write scripts
//   POST   /scripts/run       { scriptId | content, user, password, ipAddress, sudo }
//                            a saved script needs Run scripts (or Write scripts);
//                            unsaved text needs Write scripts.
//
// Scripts run on the other machine as the SSH user (or through sudo), never
// on the Carrier host itself. The script is sent base64-encoded, written to a
// temp file there, run with its #! interpreter (bash, or sh, without one) and
// deleted. The output streams back ending with "[exit code: N]", where N is
// the script's exit code (or ssh's 255 / sshpass's 5 if it never got to run).

const crypto = require('node:crypto');
const express = require('express');
const access = require('./access');
const { ActionError, shellQuote, requireSshLogin, sshCommand, sshEnv } = require('./actions');

const MAX_SCRIPT_BYTES = 48 * 1024; // stays well under the shell's argument limit once encoded
const MAX_NAME = 80;
const MAX_DESCRIPTION = 300;

// Printed on the other machine right before the script starts. The frontend
// looks for it to tell "the script failed" apart from "couldn't log in".
const START_MARKER = '--- Running as';

function cleanContent(value) {
    if (typeof value !== 'string') throw new ActionError('Script is required');
    const content = value.replace(/\r\n?/g, '\n'); // scripts edited on Windows
    if (!content.trim()) throw new ActionError('The script is empty');
    if (Buffer.byteLength(content) > MAX_SCRIPT_BYTES) {
        throw new ActionError(`Scripts can be up to ${MAX_SCRIPT_BYTES / 1024} KB`);
    }
    return content;
}

function cleanName(value) {
    const name = String(value ?? '').trim();
    if (!name) throw new ActionError('Give the script a name');
    if (name.length > MAX_NAME) throw new ActionError(`Names can be up to ${MAX_NAME} characters`);
    return name;
}

function cleanDescription(value) {
    const description = String(value ?? '').trim();
    if (description.length > MAX_DESCRIPTION) {
        throw new ActionError(`Descriptions can be up to ${MAX_DESCRIPTION} characters`);
    }
    return description;
}

// The command run on the other machine (by its login shell, so it's wrapped
// in sh -c to behave the same whatever that shell is).
function remoteScript(content, sudo) {
    const encoded = Buffer.from(content).toString('base64');
    const run = sudo
        ? `if [ "$(id -u)" -eq 0 ]; then $interp "$f" </dev/null; else sudo -S -p '' $interp "$f"; fi`
        : `$interp "$f" </dev/null`;
    const script = `
f=$(mktemp) || exit 1
trap 'rm -f "$f"' EXIT
printf '%s' ${shellQuote(encoded)} | base64 -d > "$f" || { echo "Couldn't write the script on this machine"; exit 1; }
chmod 700 "$f"
first=$(head -n 1 "$f")
case "$first" in
    '#!'*) interp=\${first#??} ;;
    *) interp=$(command -v bash || echo sh) ;;
esac
echo "${START_MARKER} $(whoami)${sudo ? ' (sudo)' : ''} on $(hostname) ---"
${run}
rc=$?
echo "--- Finished with exit code $rc ---"
exit $rc
`;
    return `sh -c ${shellQuote(script)}`;
}

module.exports = function scriptsRouter({ db, streamCommand }) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS scripts (
            id          TEXT PRIMARY KEY,
            name        TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            content     TEXT NOT NULL,
            created_by  TEXT NOT NULL,
            created_at  TEXT NOT NULL,
            updated_by  TEXT NOT NULL,
            updated_at  TEXT NOT NULL
        )
    `);

    const listAll = db.prepare('SELECT * FROM scripts ORDER BY name COLLATE NOCASE');
    const getOne = db.prepare('SELECT * FROM scripts WHERE id = ?');
    const insert = db.prepare(`
        INSERT INTO scripts (id, name, description, content, created_by, created_at, updated_by, updated_at)
        VALUES (@id, @name, @description, @content, @by, @at, @by, @at)
    `);
    const update = db.prepare(`
        UPDATE scripts SET name = @name, description = @description, content = @content,
            updated_by = @by, updated_at = @at WHERE id = @id
    `);
    const remove = db.prepare('DELETE FROM scripts WHERE id = ?');

    const toJson = (row) => ({
        id: row.id,
        name: row.name,
        description: row.description,
        content: row.content,
        createdBy: row.created_by,
        createdAt: row.created_at,
        updatedBy: row.updated_by,
        updatedAt: row.updated_at,
    });

    // ActionError -> 400 with its message.
    const handle = (fn) => (req, res, next) => {
        try {
            fn(req, res, next);
        } catch (err) {
            if (err instanceof ActionError) return res.status(err.status).json({ error: err.message });
            next(err);
        }
    };

    const router = express.Router();
    const canRead = access.requirePermission('scripts', 'scriptsEdit');
    const canWrite = access.requirePermission('scriptsEdit');

    router.get('/', canRead, (req, res) => {
        res.json(listAll.all().map(toJson));
    });

    router.post('/', canWrite, handle((req, res) => {
        const row = {
            id: `s-${crypto.randomBytes(6).toString('hex')}`,
            name: cleanName(req.body?.name),
            description: cleanDescription(req.body?.description),
            content: cleanContent(req.body?.content),
            by: req.user.username,
            at: new Date().toISOString(),
        };
        insert.run(row);
        console.log(`${req.user.username}: saved new script "${row.name}"`);
        res.status(201).json(toJson(getOne.get(row.id)));
    }));

    router.patch('/:id', canWrite, handle((req, res) => {
        const existing = getOne.get(req.params.id);
        if (!existing) return res.status(404).json({ error: 'That script no longer exists' });
        const body = req.body || {};
        update.run({
            id: existing.id,
            name: 'name' in body ? cleanName(body.name) : existing.name,
            description: 'description' in body ? cleanDescription(body.description) : existing.description,
            content: 'content' in body ? cleanContent(body.content) : existing.content,
            by: req.user.username,
            at: new Date().toISOString(),
        });
        console.log(`${req.user.username}: changed script "${existing.name}"`);
        res.json(toJson(getOne.get(existing.id)));
    }));

    router.delete('/:id', canWrite, (req, res) => {
        const existing = getOne.get(req.params.id);
        if (!existing) return res.status(404).json({ error: 'That script no longer exists' });
        remove.run(existing.id);
        console.log(`${req.user.username}: deleted script "${existing.name}"`);
        res.json({ ok: true });
    });

    router.post('/run', canRead, access.requireServer, handle((req, res) => {
        const body = req.body || {};
        let content;
        let label;
        if (body.scriptId) {
            const saved = getOne.get(String(body.scriptId));
            if (!saved) return res.status(404).json({ error: 'That script no longer exists' });
            content = saved.content;
            label = `script "${saved.name}"`;
        } else {
            // Unsaved text from the editor: only for people who can write scripts.
            if (!access.can(req.user, ['scriptsEdit'])) {
                return res.status(403).json({ error: "Your account can only run saved scripts. Ask an admin." });
            }
            content = cleanContent(body.content);
            label = 'an unsaved script';
        }

        const login = requireSshLogin(body);
        const sudo = body.sudo === true;
        console.log(`${req.user.username}: running ${label} on ${login.user}@${login.ipAddress}${sudo ? ' with sudo' : ''}`);
        streamCommand(res, sshCommand(login, remoteScript(content, sudo), sudo), sshEnv(login));
    }));

    return router;
};

module.exports.START_MARKER = START_MARKER;
