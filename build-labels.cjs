// Image labels that let a running Outpost show what changed in a newer image
// (read by the backend's updates.js): version, git revision, build time, the
// recent commit list, and whether the build had uncommitted changes.
//
// Usage from a build script:
//   const { labelArgs } = require('./build-labels.cjs')
//   execFileSync('docker', ['buildx', 'build', ...labelArgs(), ...], { stdio: 'inherit' })
//
// The same file is in outpost-frontend and outpost-backend; keep them in sync.

const { execFileSync } = require('node:child_process');
const path = require('node:path');

const COMMITS = 40;
const MAX_FILES = 40;

// Output with trailing whitespace removed. (Not leading: `git status
// --porcelain` lines start with a status column that may be a space.)
function git(args) {
    try {
        return execFileSync('git', args, { cwd: __dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trimEnd();
    } catch {
        return '';
    }
}

function buildLabels() {
    const { version } = require(path.join(__dirname, 'package.json'));

    // One commit per line: short sha, date, subject (unit-separator delimited).
    const changelog = git(['log', `-n${COMMITS}`, '--format=%h%x1f%cs%x1f%s'])
        .split('\n')
        .filter(Boolean)
        .map(line => {
            const [sha, date, subject] = line.split('\x1f');
            return { sha, date, subject };
        });

    const uncommitted = git(['status', '--porcelain'])
        .split('\n')
        .filter(Boolean)
        .map(line => line.slice(3));

    return {
        'org.opencontainers.image.version': version || '',
        'org.opencontainers.image.revision': git(['rev-parse', 'HEAD']),
        'org.opencontainers.image.created': new Date().toISOString(),
        'io.outpost.changelog': JSON.stringify(changelog),
        'io.outpost.dirty': String(uncommitted.length > 0),
        'io.outpost.uncommitted': JSON.stringify(uncommitted.slice(0, MAX_FILES)),
    };
}

function labelArgs() {
    return Object.entries(buildLabels()).flatMap(([key, value]) => ['--label', `${key}=${value}`]);
}

module.exports = { buildLabels, labelArgs };

if (require.main === module) console.log(buildLabels());
