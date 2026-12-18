// #4: without Manage servers, saving the server list may only change what the
// user's features need: Wake-on-LAN fields (wake/wol) or new servers (discover).
// Removing a server or changing its address or name is refused with a 403.

const { dataDir } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const auth = require('../auth');
const access = require('../access');

const SERVERS = [
    { id: 's1', name: 'NAS', ipAddress: '192.0.2.10', category: 'storage', macAddress: 'aa:bb:cc:dd:ee:01' },
    { id: 's2', name: 'Media', ipAddress: '192.0.2.11', category: '', macAddress: '' },
];
const GROUPS = [
    { id: 'admins', name: 'Admins', permissions: [] },
    { id: 'wakers', name: 'Wakers', permissions: ['dashboard', 'wake'] },
    { id: 'wol-setup', name: 'WoL setup', permissions: ['wol'] },
    { id: 'finders', name: 'Finders', permissions: ['discover'] },
    { id: 'managers', name: 'Managers', permissions: ['servers'] },
    { id: 'nas-wakers', name: 'NAS wakers', permissions: ['wake'], servers: ['s1'] },
];
const ADMIN = { username: 'admin', groups: ['admins'] };
const WAKER = { username: 'waker', groups: ['wakers'] };
const WOL_SETUP = { username: 'wol-setup', groups: ['wol-setup'] };
const FINDER = { username: 'finder', groups: ['finders'] };
const MANAGER = { username: 'manager', groups: ['managers'] };
const NAS_WAKER = { username: 'nas-waker', groups: ['nas-wakers'] };

fs.writeFileSync(path.join(dataDir, 'groups.json'), JSON.stringify(GROUPS));

let stored = structuredClone(SERVERS);
access.useComponents(() => stored);
const copy = () => structuredClone(SERVERS);
const withChange = (index, change) => copy().map((server, position) => position === index ? { ...server, ...change } : server);

// ---------- the merge rules ----------

test('wake-only: can change a MAC address', () => {
    stored = copy();
    const result = access.mergeComponents(WAKER, withChange(1, { macAddress: 'aa:bb:cc:dd:ee:02' }));
    assert.equal(result.error, undefined);
    assert.equal(result.components[1].macAddress, 'aa:bb:cc:dd:ee:02');
    assert.deepEqual(result.components[0], SERVERS[0]);
});

test('wake-only: cannot change an address, name or category', () => {
    stored = copy();
    for (const change of [{ ipAddress: '203.0.113.66' }, { name: 'Not the NAS' }, { category: 'other' }]) {
        assert.match(access.mergeComponents(WAKER, withChange(0, change)).error, /only change .*MAC/, JSON.stringify(change));
    }
    // A MAC change alongside an address change is refused as a whole.
    assert.ok(access.mergeComponents(WAKER, withChange(0, { macAddress: 'aa:bb:cc:dd:ee:09', ipAddress: '203.0.113.66' })).error);
});

test('wake-only: cannot remove or add servers', () => {
    stored = copy();
    assert.match(access.mergeComponents(WAKER, [SERVERS[0]]).error, /can't remove/);
    assert.match(access.mergeComponents(WAKER, []).error, /can't remove/);
    const extra = { id: 's3', name: 'New', ipAddress: '192.0.2.12' };
    assert.match(access.mergeComponents(WAKER, [...copy(), extra]).error, /can't add/);
    assert.match(access.mergeComponents(WAKER, { not: 'a list' }).error, /must be a list/);
    assert.match(access.mergeComponents(WAKER, [...copy(), SERVERS[0]]).error, /twice/);
});

test('Wake-on-LAN setup can save its check results and login name', () => {
    stored = copy();
    const wol = { status: 'on', persistent: true, iface: 'eth0', supports: 'pumbg', wireless: false, ethtoolMissing: false, checkedAt: '2026-12-18T00:00:00.000Z' };
    const result = access.mergeComponents(WOL_SETUP, withChange(0, { wol, sshUser: 'root', macAddress: 'aa:bb:cc:dd:ee:07' }));
    assert.equal(result.error, undefined);
    assert.deepEqual(result.components[0], { ...SERVERS[0], wol, sshUser: 'root', macAddress: 'aa:bb:cc:dd:ee:07' });
});

test('discover-only: can add new servers, but not change or remove saved ones', () => {
    stored = copy();
    const found = { id: 's3', name: 'printer', ipAddress: '192.0.2.12', category: '', macAddress: '' };
    const result = access.mergeComponents(FINDER, [...copy(), found]);
    assert.equal(result.error, undefined);
    assert.deepEqual(result.components, [...SERVERS, found]);
    assert.match(access.mergeComponents(FINDER, withChange(0, { macAddress: 'aa:bb:cc:dd:ee:02' })).error, /can't change/);
    assert.match(access.mergeComponents(FINDER, [SERVERS[0], found]).error, /can't remove/);
    // Re-using a saved server's key isn't "new".
    assert.match(access.mergeComponents(FINDER, [...copy(), { ...SERVERS[0], ipAddress: '203.0.113.66' }]).error, /twice/);
});

test('wake-only with some servers: hidden servers are kept and can\'t be touched', () => {
    stored = copy();
    // They only see s1, so that's all they send.
    const result = access.mergeComponents(NAS_WAKER, [{ ...SERVERS[0], macAddress: 'aa:bb:cc:dd:ee:05' }]);
    assert.equal(result.error, undefined);
    assert.deepEqual(result.components, [{ ...SERVERS[0], macAddress: 'aa:bb:cc:dd:ee:05' }, SERVERS[1]]);
    assert.match(access.mergeComponents(NAS_WAKER, [SERVERS[0], SERVERS[1]]).error, /can't add/);
});

test('admins and Manage servers keep full control', () => {
    stored = copy();
    for (const user of [ADMIN, MANAGER]) {
        const edited = [{ ...SERVERS[0], ipAddress: '192.0.2.99', name: 'Renamed' }, { id: 's3', name: 'New', ipAddress: '192.0.2.12' }];
        assert.deepEqual(access.mergeComponents(user, edited), { components: edited }, user.username);
    }
});

// ---------- the real PUT/DELETE /store/components (index.js) ----------
// index.js shells out to Linux tools as it starts, so this part runs on Linux.

test('PUT and DELETE /store/components as wake-only, manager and admin', { skip: process.platform !== 'linux' && 'index.js needs Linux' }, async (context) => {
    auth.saveUsers([ADMIN, WAKER, MANAGER].map(user => ({ ...user, passwordHash: 'unused' })));
    const server = spawn(process.execPath, [path.join(__dirname, '..', 'index.js')], {
        env: { ...process.env, CARRIER_DATA_DIR: dataDir },
        stdio: 'ignore',
    });
    context.after(() => server.kill());
    const baseUrl = 'http://127.0.0.1:4456';
    for (let tries = 0; tries < 100; tries++) {
        try { if ((await fetch(`${baseUrl}/health`)).ok) break; } catch { /* not up yet */ }
        await new Promise(resolve => setTimeout(resolve, 100));
    }

    const call = async (user, method, value) => {
        const response = await fetch(`${baseUrl}/store/components`, {
            method,
            headers: { Authorization: `Bearer ${auth.createToken(user.username)}`, 'Content-Type': 'application/json' },
            body: value === undefined ? undefined : JSON.stringify({ value }),
        });
        return response.status;
    };
    const read = async () => {
        const response = await fetch(`${baseUrl}/store/components`, { headers: { Authorization: `Bearer ${auth.createToken(ADMIN.username)}` } });
        return (await response.json()).value;
    };

    assert.equal(await call(ADMIN, 'PUT', copy()), 200);

    assert.equal(await call(WAKER, 'PUT', withChange(1, { macAddress: 'aa:bb:cc:dd:ee:02' })), 200, 'MAC change');
    const afterMac = await read();
    assert.equal(afterMac[1].macAddress, 'aa:bb:cc:dd:ee:02');

    assert.equal(await call(WAKER, 'PUT', withChange(0, { ipAddress: '203.0.113.66' })), 403, 'IP change');
    assert.deepEqual(await read(), afterMac, 'stored list unchanged after a refused IP change');
    assert.equal(await call(WAKER, 'PUT', [afterMac[0]]), 403, 'removing a server');
    assert.equal(await call(WAKER, 'PUT', [...afterMac, { id: 's3', name: 'New', ipAddress: '192.0.2.12' }]), 403, 'adding a server');
    assert.equal(await call(WAKER, 'DELETE'), 403, 'clearing the list');
    assert.deepEqual(await read(), afterMac);

    const edited = [{ ...afterMac[0], ipAddress: '192.0.2.99' }, { id: 's3', name: 'New', ipAddress: '192.0.2.12' }];
    assert.equal(await call(MANAGER, 'PUT', edited), 200, 'Manage servers can change addresses, add and remove');
    assert.deepEqual(await read(), edited);
    assert.equal(await call(ADMIN, 'DELETE'), 200, 'admins can clear the list');
});
