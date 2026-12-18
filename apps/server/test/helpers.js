// Shared test setup. Require this first in every test file: auth.js reads
// CARRIER_DATA_DIR as it loads, so each test process gets its own empty data
// folder instead of touching ./data.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carrier-test-'));
process.env.CARRIER_DATA_DIR = dataDir;
process.on('exit', () => fs.rmSync(dataDir, { recursive: true, force: true }));

// Dummy secrets: easy to search for in generated commands, never real.
const DUMMY_PASSWORD = 'dummy-Pa55word-not-real';
const OTHER_DUMMY_PASSWORD = 'other-dummy-Pa55word';

// A stand-in for hostSpawn/streamCommand: records what would run and with
// which environment, and finishes straight away with `exitCode`.
function fakeSpawner(exitCode = 0) {
    const calls = [];
    function spawn(command, env) {
        const proc = new EventEmitter();
        proc.stdout = new PassThrough();
        proc.stderr = new PassThrough();
        proc.stdin = new PassThrough();
        proc.stdin.resume();
        proc.pid = 0;
        proc.exitCode = null;
        proc.signalCode = null;
        calls.push({ command, env: env || {} });
        setImmediate(() => {
            proc.stdout.end();
            proc.stderr.end();
            proc.exitCode = exitCode;
            proc.emit('close', exitCode);
        });
        return proc;
    }
    return { spawn, calls };
}

// Serves `mount(app)` on a free port, with every request signed in as `user`
// unless `useAuth` is set (then the real Authorization check runs).
async function startApp(mount, { user, useAuth = false } = {}) {
    const express = require('express');
    const auth = require('../auth');
    const app = express();
    app.use(express.json());
    if (useAuth) {
        app.use('/auth', auth.router);
        app.use(auth.requireAuth);
    } else {
        app.use((req, res, next) => { req.user = user; next(); });
    }
    mount(app);
    const server = await new Promise((resolve) => {
        const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    return {
        baseUrl,
        close: () => new Promise((resolve) => server.close(resolve)),
        request: async (method, urlPath, body, headers = {}) => {
            const response = await fetch(baseUrl + urlPath, {
                method,
                headers: { 'Content-Type': 'application/json', ...headers },
                body: body === undefined ? undefined : JSON.stringify(body),
            });
            const text = await response.text();
            let json = null;
            try { json = JSON.parse(text); } catch { /* not JSON */ }
            return { status: response.status, json, text };
        },
    };
}

const ADMIN = { username: 'test-admin', groups: ['admins'] };

// The real backend (index.js) on its fixed port 4456, with this process's
// data folder. index.js shells out to Linux tools as it starts, so tests that
// use this only run on Linux; npm test runs test files one at a time, so
// they never share the port.
const ONLY_ON_LINUX = process.platform !== 'linux' && 'index.js needs Linux';
async function startBackend(context) {
    const { spawn } = require('node:child_process');
    const path = require('node:path');
    const backend = spawn(process.execPath, [path.join(__dirname, '..', 'index.js')], {
        env: { ...process.env, CARRIER_DATA_DIR: dataDir },
        stdio: 'ignore',
    });
    context.after(() => backend.kill());
    const baseUrl = 'http://127.0.0.1:4456';
    for (let tries = 0; tries < 100; tries++) {
        try {
            if ((await fetch(`${baseUrl}/health`)).ok) return baseUrl;
        } catch { /* not up yet */ }
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error('index.js did not start');
}

module.exports = { dataDir, DUMMY_PASSWORD, OTHER_DUMMY_PASSWORD, fakeSpawner, startApp, ADMIN, ONLY_ON_LINUX, startBackend };
