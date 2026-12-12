// Groups and what they're allowed to do.
//
// Every account belongs to zero or more groups. A group has a list of
// features (FEATURES below); a user can use a feature if any of their groups
// has it. The built-in Admins group always has every feature, and only admins
// can manage accounts and groups or run raw shell commands (/run).
//
// Groups live in <data dir>/groups.json next to users.json. Permissions are
// worked out on every request, so changes apply right away.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const auth = require('./auth');

const GROUPS_FILE = path.join(auth.DATA_DIR, 'groups.json');
const ADMIN_GROUP = auth.ADMIN_GROUP;

// What can be switched on per group. Keys are used by actions.js and the
// frontend; labels and descriptions are shown on the Settings page.
const FEATURES = [
    { key: 'dashboard', label: 'Server stats', description: 'See CPU, memory, disk and container stats on Home.' },
    { key: 'discover', label: 'Discover devices', description: 'Scan the network and save the devices it finds.' },
    { key: 'wake', label: 'Wake devices', description: 'Send Wake-on-LAN packets and see which devices are online.' },
    { key: 'wol', label: 'Set up Wake-on-LAN', description: 'Log in to devices over SSH to check or turn on Wake-on-LAN.' },
    { key: 'servers', label: 'Manage servers', description: 'Add, edit, remove and ping saved servers.' },
    { key: 'ssh', label: 'SSH to servers', description: 'Test SSH logins to saved servers.' },
    { key: 'scripts', label: 'Run scripts', description: 'Run saved scripts on saved servers (with their own SSH login).' },
    { key: 'scriptsEdit', label: 'Write scripts', description: 'Write, save, change and delete scripts, and run unsaved ones.' },
    { key: 'mount', label: 'Mount NAS', description: 'Use the Mount NAS tool.' },
    { key: 'updates', label: 'Install updates', description: 'Install new versions of Outpost.' },
];
const FEATURE_KEYS = FEATURES.map(f => f.key);

const DEFAULT_GROUPS = [
    { id: ADMIN_GROUP, name: 'Admins', permissions: FEATURE_KEYS },
    { id: 'users', name: 'Users', permissions: ['dashboard', 'wake'] },
];

// ---------- storage ----------

function saveGroups(groups) {
    fs.writeFileSync(GROUPS_FILE, JSON.stringify(groups, null, 2), { mode: 0o600 });
}

function loadGroups() {
    let groups;
    try {
        groups = JSON.parse(fs.readFileSync(GROUPS_FILE, 'utf8'));
    } catch (err) {
        if (err.code !== 'ENOENT') throw err;
        groups = DEFAULT_GROUPS.map(g => ({ ...g, createdAt: new Date().toISOString() }));
        saveGroups(groups);
    }
    // Admins always exists and always has everything.
    let admins = groups.find(g => g.id === ADMIN_GROUP);
    if (!admins) {
        admins = { ...DEFAULT_GROUPS[0], createdAt: new Date().toISOString() };
        groups.unshift(admins);
        saveGroups(groups);
    }
    admins.permissions = FEATURE_KEYS;
    return groups;
}

loadGroups(); // create the defaults on first start

// ---------- checks ----------

const isAdmin = (user) => Array.isArray(user?.groups) && user.groups.includes(ADMIN_GROUP);

function permissionsFor(user) {
    if (isAdmin(user)) return [...FEATURE_KEYS];
    const mine = new Set(user?.groups || []);
    const allowed = new Set();
    for (const group of loadGroups()) {
        if (!mine.has(group.id)) continue;
        for (const key of group.permissions || []) {
            if (FEATURE_KEYS.includes(key)) allowed.add(key);
        }
    }
    return FEATURE_KEYS.filter(key => allowed.has(key));
}

// `features`: any one of them is enough. null/empty: any signed-in user.
function can(user, features) {
    if (!features || features.length === 0) return true;
    const mine = permissionsFor(user);
    return features.some(f => mine.includes(f));
}

function describeUser(user) {
    const groups = loadGroups();
    return {
        username: user.username,
        isAdmin: isAdmin(user),
        groups: (user.groups || []).map(id => groups.find(g => g.id === id)?.name).filter(Boolean),
        permissions: permissionsFor(user),
    };
}

// Middleware: needs one of `features` (after requireAuth).
function requirePermission(...features) {
    return (req, res, next) => {
        if (can(req.user, features)) return next();
        res.status(403).json({ error: "Your account doesn't have access to this. Ask an admin." });
    };
}

function requireAdmin(req, res, next) {
    if (isAdmin(req.user)) return next();
    res.status(403).json({ error: 'Only admins can do this.' });
}

// ---------- admin API (/admin, admins only) ----------

const router = express.Router();
router.use(requireAdmin);

const adminCount = (users) => users.filter(u => (u.groups || []).includes(ADMIN_GROUP)).length;

function cleanGroupIds(ids) {
    if (!Array.isArray(ids)) return { error: 'groups must be a list' };
    const known = new Set(loadGroups().map(g => g.id));
    const unknown = ids.filter(id => !known.has(id));
    if (unknown.length) return { error: `Unknown group: ${unknown.join(', ')}` };
    return { groups: [...new Set(ids)] };
}

function publicUser(user) {
    return {
        username: user.username,
        groups: user.groups || [],
        isAdmin: (user.groups || []).includes(ADMIN_GROUP),
        createdAt: user.createdAt || null,
        passwordChangedAt: user.passwordChangedAt || null,
    };
}

router.get('/users', (req, res) => {
    res.json(auth.loadUsers().map(publicUser));
});

router.post('/users', async (req, res) => {
    const { username, password } = req.body || {};
    const problem = auth.validateCredentials(username, password);
    if (problem) return res.status(400).json({ error: problem });

    const cleaned = cleanGroupIds(req.body?.groups ?? []);
    if (cleaned.error) return res.status(400).json({ error: cleaned.error });

    const passwordHash = await auth.hashPassword(password);

    // Checked after the async hash so two requests can't create the same name.
    const users = auth.loadUsers();
    if (auth.findUser(users, username)) {
        return res.status(409).json({ error: `There's already an account called ${username}.` });
    }
    const user = { username, passwordHash, groups: cleaned.groups, createdAt: new Date().toISOString(), createdBy: req.user.username };
    users.push(user);
    auth.saveUsers(users);
    console.log(`${req.user.username} created account '${username}'`);
    res.status(201).json(publicUser(user));
});

// { password?, groups? }. A new password signs the account out everywhere.
router.patch('/users/:username', async (req, res) => {
    const { password, groups } = req.body || {};

    let passwordHash = null;
    if (password !== undefined) {
        if (typeof password !== 'string' || password.length < 8 || password.length > 256) {
            return res.status(400).json({ error: 'Password must be at least 8 characters.' });
        }
        passwordHash = await auth.hashPassword(password);
    }

    let cleaned = null;
    if (groups !== undefined) {
        cleaned = cleanGroupIds(groups);
        if (cleaned.error) return res.status(400).json({ error: cleaned.error });
    }

    const users = auth.loadUsers();
    const user = auth.findUser(users, req.params.username);
    if (!user) return res.status(404).json({ error: 'No such account.' });

    if (cleaned) {
        const wasAdmin = (user.groups || []).includes(ADMIN_GROUP);
        if (wasAdmin && !cleaned.groups.includes(ADMIN_GROUP) && adminCount(users) <= 1) {
            return res.status(400).json({ error: 'Outpost needs at least one admin. Make someone else an admin first.' });
        }
        user.groups = cleaned.groups;
    }

    let token;
    if (passwordHash) {
        user.passwordHash = passwordHash;
        user.passwordChangedAt = new Date().toISOString();
        user.sessionsValidAfter = Date.now();
        // Changing your own password would sign you out too, so hand back a new session.
        if (user.username === req.user.username) token = auth.createToken(user.username);
    }

    auth.saveUsers(users);
    console.log(`${req.user.username} updated account '${user.username}'${passwordHash ? ' (new password)' : ''}`);
    res.json({ ...publicUser(user), ...(token ? { token } : {}) });
});

router.delete('/users/:username', (req, res) => {
    const users = auth.loadUsers();
    const user = auth.findUser(users, req.params.username);
    if (!user) return res.status(404).json({ error: 'No such account.' });
    if (user.username === req.user.username) {
        return res.status(400).json({ error: "You can't delete your own account." });
    }
    if ((user.groups || []).includes(ADMIN_GROUP) && adminCount(users) <= 1) {
        return res.status(400).json({ error: 'Outpost needs at least one admin.' });
    }
    auth.saveUsers(users.filter(u => u !== user));
    console.log(`${req.user.username} deleted account '${user.username}'`);
    res.json({ ok: true });
});

function publicGroups() {
    const users = auth.loadUsers();
    return loadGroups().map(group => ({
        id: group.id,
        name: group.name,
        permissions: group.permissions || [],
        builtIn: group.id === ADMIN_GROUP,
        members: users.filter(u => (u.groups || []).includes(group.id)).map(u => u.username),
    }));
}

function cleanGroupName(name, groups, exceptId) {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (trimmed.length < 1 || trimmed.length > 40) return { error: 'Group names must be 1-40 characters.' };
    if (groups.some(g => g.id !== exceptId && g.name.toLowerCase() === trimmed.toLowerCase())) {
        return { error: `There's already a group called ${trimmed}.` };
    }
    return { name: trimmed };
}

function cleanPermissions(permissions) {
    if (!Array.isArray(permissions)) return { error: 'permissions must be a list' };
    const unknown = permissions.filter(p => !FEATURE_KEYS.includes(p));
    if (unknown.length) return { error: `Unknown feature: ${unknown.join(', ')}` };
    return { permissions: FEATURE_KEYS.filter(k => permissions.includes(k)) };
}

router.get('/groups', (req, res) => {
    res.json({ features: FEATURES, groups: publicGroups() });
});

router.post('/groups', (req, res) => {
    const groups = loadGroups();
    const name = cleanGroupName(req.body?.name, groups);
    if (name.error) return res.status(400).json({ error: name.error });
    const perms = cleanPermissions(req.body?.permissions ?? []);
    if (perms.error) return res.status(400).json({ error: perms.error });

    const group = { id: `g-${crypto.randomBytes(4).toString('hex')}`, name: name.name, permissions: perms.permissions, createdAt: new Date().toISOString() };
    groups.push(group);
    saveGroups(groups);
    console.log(`${req.user.username} created group '${group.name}'`);
    res.status(201).json(publicGroups().find(g => g.id === group.id));
});

// { name?, permissions? }. The Admins group can't be changed.
router.patch('/groups/:id', (req, res) => {
    const groups = loadGroups();
    const group = groups.find(g => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: 'No such group.' });
    if (group.id === ADMIN_GROUP) return res.status(400).json({ error: 'The Admins group always has every feature.' });

    if (req.body?.name !== undefined) {
        const name = cleanGroupName(req.body.name, groups, group.id);
        if (name.error) return res.status(400).json({ error: name.error });
        group.name = name.name;
    }
    if (req.body?.permissions !== undefined) {
        const perms = cleanPermissions(req.body.permissions);
        if (perms.error) return res.status(400).json({ error: perms.error });
        group.permissions = perms.permissions;
    }
    saveGroups(groups);
    res.json(publicGroups().find(g => g.id === group.id));
});

// Deleting a group takes everyone out of it.
router.delete('/groups/:id', (req, res) => {
    const groups = loadGroups();
    const group = groups.find(g => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: 'No such group.' });
    if (group.id === ADMIN_GROUP) return res.status(400).json({ error: "The Admins group can't be deleted." });

    saveGroups(groups.filter(g => g !== group));
    const users = auth.loadUsers();
    for (const user of users) user.groups = (user.groups || []).filter(id => id !== group.id);
    auth.saveUsers(users);
    console.log(`${req.user.username} deleted group '${group.name}'`);
    res.json({ ok: true });
});

module.exports = { router, FEATURES, isAdmin, can, permissionsFor, describeUser, requirePermission, requireAdmin };
