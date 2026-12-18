// #7: update status only for people who can install updates, ?force=1 only
// for admins and at most once a minute; the failed sign-in table is swept and
// capped; no CORS headers for other sites.

const { startApp, ADMIN, ONLY_ON_LINUX, startBackend } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { dataDir } = require('./helpers');
const auth = require('../auth');

const UPDATER = { username: 'updater', groups: ['updaters'] };
const VIEWER = { username: 'viewer', groups: ['viewers'] };
fs.writeFileSync(path.join(dataDir, 'groups.json'), JSON.stringify([
    { id: 'admins', name: 'Admins', permissions: [] },
    { id: 'updaters', name: 'Updaters', permissions: ['updates'] },
    { id: 'viewers', name: 'Viewers', permissions: ['dashboard', 'wake'] },
]));

// A Carrier install as `docker inspect` describes it, for a fake hostShell.
function fakeHostShell(command) {
    if (command.startsWith('docker ps')) return Promise.resolve('c1\n');
    if (command.startsWith('tail ')) return Promise.resolve('');
    if (command.includes("'sha256:image'")) {
        return Promise.resolve(JSON.stringify([{ RepoDigests: ['sysarca/carrier-backend@sha256:running'], Config: { Labels: {} } }]));
    }
    return Promise.resolve(JSON.stringify([{
        Name: '/carrier-backend',
        Image: 'sha256:image',
        Config: {
            Image: 'sysarca/carrier-backend:latest',
            Labels: {
                'com.docker.compose.project': 'carrier',
                'com.docker.compose.service': 'backend',
                'com.docker.compose.project.working_dir': '/opt/carrier',
                'com.docker.compose.project.config_files': '/opt/carrier/docker-compose.yml',
            },
        },
    }]));
}

test('update status: needs Install updates; force only for admins, once a minute', async (context) => {
    // Docker Hub is stubbed: count the digest checks a forced status makes.
    const realFetch = globalThis.fetch;
    let digestChecks = 0;
    globalThis.fetch = async (url, options) => {
        const address = String(url);
        if (address.startsWith('https://auth.docker.io/')) return new Response(JSON.stringify({ token: 'dummy' }));
        if (address.startsWith('https://registry-1.docker.io/')) {
            digestChecks += 1;
            return new Response(null, { headers: { 'docker-content-digest': 'sha256:running' } });
        }
        return realFetch(url, options);
    };
    context.after(() => { globalThis.fetch = realFetch; });

    const users = { admin: ADMIN, updater: UPDATER, viewer: VIEWER };
    const createUpdater = require('../updates');
    const app = await startApp((express) => {
        express.use((req, res, next) => { req.user = users[req.get('X-Test-User')]; next(); });
        express.use('/update', createUpdater({ hostShell: fakeHostShell, isDocker: true }));
    });
    context.after(app.close);
    const status = async (who, force) => app.request('GET', `/update/status${force ? '?force=1' : ''}`, undefined, { 'X-Test-User': who });

    assert.equal((await status('viewer')).status, 403);
    assert.equal((await status('viewer', true)).status, 403);

    const first = await status('updater');
    assert.equal(first.status, 200);
    assert.equal(first.json.updateAvailable, false);
    assert.equal(digestChecks, 1, 'first check goes to Docker Hub');

    assert.equal((await status('updater')).status, 200);
    assert.equal((await status('updater', true)).status, 200);
    assert.equal(digestChecks, 1, 'cached; force is ignored for non-admins');

    assert.equal((await status('admin', true)).status, 200);
    assert.equal(digestChecks, 2, 'an admin can force a fresh check');
    assert.equal((await status('admin', true)).status, 200);
    assert.equal(digestChecks, 2, 'a second force within a minute uses the cache');
});

test('the failed sign-in table drops expired entries and stays under its cap', () => {
    auth.failedLogins.clear();
    auth.failedLogins.set('198.51.100.1', { count: 3, resetAt: Date.now() - 1 });
    auth.failedLogins.set('198.51.100.2', { count: 3, resetAt: Date.now() + 60_000 });
    auth.sweepFailedLogins();
    assert.deepEqual([...auth.failedLogins.keys()], ['198.51.100.2']);

    auth.failedLogins.clear();
    for (let index = 0; index < auth.MAX_TRACKED_IPS + 50; index++) auth.recordFailedLogin(`ip-${index}`);
    assert.equal(auth.failedLogins.size, auth.MAX_TRACKED_IPS);
    assert.ok(!auth.failedLogins.has('ip-0'), 'the oldest entries go first');
    assert.ok(auth.failedLogins.has(`ip-${auth.MAX_TRACKED_IPS + 49}`));

    // An address that's already tracked still counts up.
    const last = `ip-${auth.MAX_TRACKED_IPS + 49}`;
    auth.recordFailedLogin(last);
    assert.equal(auth.failedLogins.get(last).count, 2);
    assert.equal(auth.failedLogins.size, auth.MAX_TRACKED_IPS);
    auth.failedLogins.clear();
});

test('no CORS headers, whatever the origin', { skip: ONLY_ON_LINUX }, async (context) => {
    const baseUrl = await startBackend(context);
    for (const origin of ['http://evil.example:4455', 'http://192.0.2.1:4455']) {
        const response = await fetch(`${baseUrl}/health`, { headers: { Origin: origin } });
        assert.equal(response.headers.get('access-control-allow-origin'), null, origin);
        const preflight = await fetch(`${baseUrl}/run`, {
            method: 'OPTIONS',
            headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization' },
        });
        assert.equal(preflight.headers.get('access-control-allow-origin'), null, `${origin} preflight`);
    }
});
