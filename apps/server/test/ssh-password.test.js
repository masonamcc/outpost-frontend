// #1: SSH and sudo passwords must never be in a command's text. That text is
// on nsenter's/sh's command line, which anyone on the host can read (ps aux).
// The password goes in through the environment (SSHPASS, for sshpass -e).

const { DUMMY_PASSWORD, OTHER_DUMMY_PASSWORD, fakeSpawner, startApp, ADMIN } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const { actions, sshCommand, sshExec, sshEnv } = require('../actions');

const login = { user: 'tester', password: DUMMY_PASSWORD, ipAddress: '192.0.2.10' };
const params = { ...login };

function assertNoPassword(command, ...passwords) {
    assert.doesNotMatch(command, /SSHPASS=/, 'command sets SSHPASS');
    for (const password of [DUMMY_PASSWORD, ...passwords]) {
        assert.ok(!command.includes(password), 'command contains the password');
    }
}

test('sshExec and sshCommand never put the password in the command', () => {
    for (const mode of [false, true, 'stream']) {
        const exec = sshExec(login, 'true', mode);
        assertNoPassword(exec);
        assert.match(exec, /sshpass -e ssh /);
        assertNoPassword(sshCommand(login, 'true', mode));
    }
});

test('sshEnv carries the password for sshpass -e', () => {
    assert.deepEqual(sshEnv(login), { SSHPASS: DUMMY_PASSWORD });
});

test('ssh actions build commands without the password and pass it in env', () => {
    for (const name of ['sshTest', 'wolCheck', 'wolEnable']) {
        assertNoPassword(actions[name].build(params));
        assert.deepEqual(actions[name].env(params), { SSHPASS: DUMMY_PASSWORD }, name);
    }
});

test('files routes run ssh with the password only in env', async (context) => {
    const spawner = fakeSpawner(0);
    const filesRouter = require('../files');
    const app = await startApp((express) => express.use('/files', filesRouter({ hostSpawn: spawner.spawn })), { user: ADMIN });
    context.after(app.close);

    const sudoLogin = { ...login, sudo: true };
    await app.request('POST', '/files/list', { ...sudoLogin, path: '/tmp' });
    await app.request('POST', '/files/read', { ...sudoLogin, path: '/tmp/a.txt' });
    await app.request('POST', '/files/download', { ...sudoLogin, path: '/tmp/a.txt' });
    await app.request('POST', '/files/delete', { ...sudoLogin, dir: '/tmp', names: ['a.txt'] });
    // Same server (one cp/mv), then between servers with two different logins.
    await app.request('POST', '/files/transfer', {
        from: { ...sudoLogin, dir: '/tmp' }, to: { ...sudoLogin, dir: '/srv' }, names: ['a.txt'], mode: 'move',
    });
    await app.request('POST', '/files/transfer', {
        from: { ...sudoLogin, dir: '/tmp' },
        to: { user: 'other', password: OTHER_DUMMY_PASSWORD, ipAddress: '192.0.2.11', sudo: true, dir: '/srv' },
        names: ['a.txt'],
        mode: 'move',
    });
    const upload = await fetch(`${app.baseUrl}/files/upload`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/octet-stream',
            'X-Carrier-Upload': Buffer.from(JSON.stringify({ ...sudoLogin, dir: '/tmp', name: 'up.txt' })).toString('base64'),
        },
        body: 'file contents',
    });
    await upload.text();

    // list, read, download, delete, same-server transfer, pack + unpack + remove originals, upload
    const scripts = ['listScript', 'readScript', 'readScript', 'deleteScript', 'localScript', 'packScript', 'unpackScript', 'removeScript', 'uploadScript'];
    assert.equal(spawner.calls.length, scripts.length);
    assert.match(spawner.calls[7].command, /rm -rf/, 'the move removes the originals');
    assert.match(spawner.calls[8].command, /carrier-upload/);
    for (const call of spawner.calls) {
        assertNoPassword(call.command, OTHER_DUMMY_PASSWORD);
        assert.match(call.command, /sshpass -e ssh /);
        const expected = call.command.includes("'other@192.0.2.11'") ? OTHER_DUMMY_PASSWORD : DUMMY_PASSWORD;
        assert.equal(call.env.SSHPASS, expected);
    }
});

test('running a script passes the password in env', async (context) => {
    const Database = require('better-sqlite3');
    const db = new Database(':memory:');
    const runs = [];
    const streamCommand = (res, command, env) => {
        runs.push({ command, env: env || {} });
        res.end();
    };
    const scriptsRouter = require('../scripts');
    const app = await startApp((express) => express.use('/scripts', scriptsRouter({ db, streamCommand })), { user: ADMIN });
    context.after(app.close);

    await app.request('POST', '/scripts/run', { ...login, sudo: true, content: 'echo hello' });
    assert.equal(runs.length, 1);
    assertNoPassword(runs[0].command);
    assert.equal(runs[0].env.SSHPASS, DUMMY_PASSWORD);
});
