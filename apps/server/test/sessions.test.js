// #6: tokens of a deleted account must not work for a new account with the
// same name, and signing out everywhere must end every earlier session.

const { startApp } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const auth = require('../auth');
const access = require('../access');

const ADMIN_NAME = 'session-admin';
const PASSWORD = 'dummy-account-password';

// Tokens carry their iat in ms; sessionsValidAfter is set to Date.now(), so a
// token from the same millisecond still counts. Wait one out between them.
const nextMillisecond = () => new Promise((resolve) => setTimeout(resolve, 5));

async function setup(context) {
    auth.saveUsers([{ username: ADMIN_NAME, passwordHash: await auth.hashPassword(PASSWORD), groups: ['admins'] }]);
    const app = await startApp((express) => express.use('/admin', access.router), { useAuth: true });
    context.after(app.close);
    const as = (token) => ({ Authorization: `Bearer ${token}` });
    const login = async (username) => {
        const result = await app.request('POST', '/auth/login', { username, password: PASSWORD });
        assert.equal(result.status, 200, `sign-in as ${username}`);
        return result.json.token;
    };
    const me = async (token) => (await app.request('GET', '/auth/me', undefined, as(token))).status;
    const adminToken = auth.createToken(ADMIN_NAME);
    const admin = (method, urlPath, body) => app.request(method, urlPath, body, as(adminToken));
    return { app, as, login, me, admin };
}

test('a deleted account\'s token does not work for a new account with the same name', async (context) => {
    const { login, me, admin } = await setup(context);

    assert.equal((await admin('POST', '/admin/users', { username: 'alice', password: PASSWORD, groups: [] })).status, 201);
    const oldToken = await login('alice');
    assert.equal(await me(oldToken), 200);

    assert.equal((await admin('DELETE', '/admin/users/alice')).status, 200);
    assert.equal(await me(oldToken), 401, 'deleted account');

    await nextMillisecond();
    assert.equal((await admin('POST', '/admin/users', { username: 'alice', password: PASSWORD, groups: ['admins'] })).status, 201);
    assert.equal(await me(oldToken), 401, 'old token must not work for the re-created account');
    assert.equal(await me(await login('alice')), 200, 'a new sign-in works');
});

test('logout-all ends earlier sessions, and signing in again works', async (context) => {
    const { app, as, login, me, admin } = await setup(context);
    await admin('POST', '/admin/users', { username: 'bob', password: PASSWORD, groups: [] });

    const first = await login('bob');
    const second = await login('bob');
    await nextMillisecond();
    assert.equal((await app.request('POST', '/auth/logout-all', undefined, as(first))).status, 200);

    assert.equal(await me(first), 401);
    assert.equal(await me(second), 401);
    assert.equal(await me(await login('bob')), 200);
    assert.equal((await app.request('POST', '/auth/logout-all')).status, 401, 'needs sign-in');
});

test('admins can revoke another account\'s sessions; others cannot', async (context) => {
    const { app, as, login, me, admin } = await setup(context);
    await admin('POST', '/admin/users', { username: 'carol', password: PASSWORD, groups: [] });
    await admin('POST', '/admin/users', { username: 'dave', password: PASSWORD, groups: ['users'] });

    const carolToken = await login('carol');
    const daveToken = await login('dave');
    assert.equal((await app.request('POST', '/admin/users/carol/revoke-sessions', undefined, as(daveToken))).status, 403);
    assert.equal(await me(carolToken), 200);

    await nextMillisecond();
    assert.equal((await admin('POST', '/admin/users/carol/revoke-sessions')).status, 200);
    assert.equal(await me(carolToken), 401);
    assert.equal(await me(daveToken), 200, 'other accounts are not affected');
    assert.equal((await admin('POST', '/admin/users/nobody/revoke-sessions')).status, 404);
});
