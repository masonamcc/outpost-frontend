// #2: every SSH login Carrier makes is password-only, so the host's own keys
// (/root/.ssh/id_*) can never get someone into another machine.

const { DUMMY_PASSWORD, fakeSpawner, startApp, ADMIN } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const Module = require('node:module');
const { SSH_AUTH_OPTS } = require('../ssh-options');
const { actions, sshExec } = require('../actions');

const REQUIRED = ['PubkeyAuthentication=no', 'GSSAPIAuthentication=no', 'PreferredAuthentications=keyboard-interactive,password'];
const login = { user: 'tester', password: DUMMY_PASSWORD, ipAddress: '192.0.2.10' };

// Every `ssh` in the command text is followed by all three options.
function assertPasswordOnly(command) {
    const sshCalls = command.match(/sshpass -e ssh [^\n]*/g) || [];
    assert.ok(sshCalls.length > 0, 'no ssh in the command');
    for (const call of sshCalls) {
        for (const option of REQUIRED) {
            assert.ok(call.includes(`'-o' '${option}'`), `missing ${option} in: ${call}`);
        }
    }
}

test('the shared options are the three password-only settings', () => {
    assert.deepEqual(SSH_AUTH_OPTS.filter((part) => part !== '-o'), REQUIRED);
});

test('sshExec and the ssh actions use them', () => {
    for (const mode of [false, true, 'stream']) assertPasswordOnly(sshExec(login, 'true', mode));
    for (const name of ['sshTest', 'wolCheck', 'wolEnable']) assertPasswordOnly(actions[name].build(login));
});

test('every files and scripts command uses them', async (context) => {
    const spawner = fakeSpawner(0);
    const app = await startApp((express) => express.use('/files', require('../files')({ hostSpawn: spawner.spawn })), { user: ADMIN });
    context.after(app.close);
    await app.request('POST', '/files/list', { ...login, path: '/tmp' });
    await app.request('POST', '/files/delete', { ...login, dir: '/tmp', names: ['a'] });
    await app.request('POST', '/files/transfer', {
        from: { ...login, dir: '/tmp' }, to: { ...login, ipAddress: '192.0.2.11', dir: '/srv' }, names: ['a'], mode: 'copy',
    });
    assert.equal(spawner.calls.length, 4);
    for (const call of spawner.calls) assertPasswordOnly(call.command);

    const Database = require('better-sqlite3');
    const runs = [];
    const scripts = await startApp((express) => express.use('/scripts', require('../scripts')({
        db: new Database(':memory:'),
        streamCommand: (res, command) => { runs.push(command); res.end(); },
    })), { user: ADMIN });
    context.after(scripts.close);
    await scripts.request('POST', '/scripts/run', { ...login, content: 'echo hello' });
    assert.equal(runs.length, 1);
    assertPasswordOnly(runs[0]);
});

test('live SSH sessions (shell.js) use them', async (context) => {
    // A stand-in for node-pty that records what would be started.
    const spawned = [];
    const fakePty = {
        spawn: (file, args) => {
            spawned.push({ file, args });
            return { onData: () => {}, onExit: () => {}, write: () => {}, resize: () => {}, kill: () => {} };
        },
    };
    const realResolve = Module._resolveFilename;
    const ptyPath = realResolve('@lydell/node-pty', module);
    require.cache[ptyPath] = { id: ptyPath, filename: ptyPath, loaded: true, exports: fakePty };

    const auth = require('../auth');
    auth.saveUsers([{ username: 'shell-tester', passwordHash: 'unused', groups: ['admins'] }]);
    const token = auth.createToken('shell-tester');

    const server = http.createServer();
    require('../shell')(server, { verifyToken: auth.verifyToken, isDocker: false });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    context.after(() => new Promise((resolve) => server.close(resolve)));

    const { WebSocket } = require('ws');
    const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/shell`);
    await new Promise((resolve, reject) => { socket.on('open', resolve); socket.on('error', reject); });
    socket.send(JSON.stringify({ type: 'start', token, ...login, cols: 80, rows: 24 }));
    for (let tries = 0; tries < 50 && !spawned.length; tries++) await new Promise((resolve) => setTimeout(resolve, 10));
    socket.close();

    assert.equal(spawned.length, 1);
    assert.equal(spawned[0].file, 'ssh');
    const args = spawned[0].args;
    for (const option of REQUIRED) {
        const index = args.indexOf(option);
        assert.ok(index > 0 && args[index - 1] === '-o', `missing -o ${option}`);
    }
    // The password is typed at ssh's prompt, never passed as an argument.
    assert.ok(!args.join(' ').includes(DUMMY_PASSWORD));
});
