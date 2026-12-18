// Update checks and self-updates for a Carrier install.
//
// Carrier finds its own install from the labels Docker Compose puts on its
// containers (project name, compose file, folder), so it works for prod
// (/opt/carrier) and NPE (/opt/carrier-npe) alike with no extra settings.
//
// "Is there an update?" compares the image digest each container is running
// with the digest of the same tag on Docker Hub. The changes come from labels
// the build scripts stamp on every image (see build-labels.cjs): version,
// git revision and a changelog of recent commits. They're read from the
// registry without downloading the image.
//
// Updating runs `docker compose pull && docker compose up -d` in a separate
// process on the host (a transient systemd unit, or a throwaway docker:cli
// container if systemd isn't there), because recreating the containers stops
// this backend halfway through.

const os = require('os');
const fs = require('fs');
const express = require('express');
const access = require('./access');

const LABEL = {
    version: 'org.opencontainers.image.version',
    revision: 'org.opencontainers.image.revision',
    created: 'org.opencontainers.image.created',
    changelog: 'io.carrier.changelog',
    dirty: 'io.carrier.dirty',
    uncommitted: 'io.carrier.uncommitted',
};

// How long the timer-based checks reuse Docker Hub's answer. Refreshes skip it
// (?force=1); that's cheap because a check is just a HEAD request per image.
const REMOTE_CACHE_MS = 15 * 60 * 1000;
// ?force=1 is for admins, and at most this often: anything sooner uses the cache.
const FORCE_INTERVAL_MS = 60 * 1000;
const STALE_UPDATE_MS = 20 * 60 * 1000; // a "started" update with no result after this has failed
const UPDATE_LOG = 'carrier-update.log';

const MANIFEST_TYPES = [
    'application/vnd.oci.image.index.v1+json',
    'application/vnd.docker.distribution.manifest.list.v2+json',
    'application/vnd.oci.image.manifest.v1+json',
    'application/vnd.docker.distribution.manifest.v2+json',
].join(', ');

const shq = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;

// ---------- Docker Hub ----------

// "sysarca/carrier-frontend:latest" -> {repo, tag}. Only Docker Hub images.
function parseImageRef(ref) {
    let name = String(ref || '');
    if (name.includes('@')) return null; // pinned by digest: nothing to update
    let tag = 'latest';
    const lastColon = name.lastIndexOf(':');
    if (lastColon > name.lastIndexOf('/')) {
        tag = name.slice(lastColon + 1);
        name = name.slice(0, lastColon);
    }
    name = name.replace(/^(docker\.io|index\.docker\.io|registry-1\.docker\.io)\//, '');
    const first = name.split('/')[0];
    if (name.includes('/') && (first.includes('.') || first.includes(':') || first === 'localhost')) return null;
    if (!name.includes('/')) name = `library/${name}`;
    return { repo: name, tag };
}

async function hubFetch(repo, path, { method = 'GET', token } = {}) {
    const res = await fetch(`https://registry-1.docker.io/v2/${repo}/${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, Accept: MANIFEST_TYPES },
        signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`Docker Hub returned ${res.status} for ${repo}/${path}`);
    return res;
}

async function hubToken(repo) {
    const res = await fetch(
        `https://auth.docker.io/token?service=registry.docker.io&scope=repository:${repo}:pull`,
        { signal: AbortSignal.timeout(15000) }
    );
    if (!res.ok) throw new Error(`Docker Hub sign-in failed (${res.status})`);
    return (await res.json()).token;
}

const ARCH = { x64: 'amd64', arm64: 'arm64', arm: 'arm' };

// Docker Hub counts every manifest GET against the server's pull limit (the
// same one `docker pull` uses), but not HEAD requests. So a check is a HEAD
// for the tag's digest, and the labels (two manifest GETs) are only fetched
// once per new digest, then kept: a digest's contents never change.
const labelsByDigest = new Map();

function hubRepo(ref) {
    const parsed = parseImageRef(ref);
    if (!parsed) throw new Error(`Can't check ${ref} for updates (not a Docker Hub tag)`);
    return parsed;
}

// Digest of the tag on Docker Hub right now. Doesn't count as a pull.
async function fetchRemoteDigest(ref) {
    const { repo, tag } = hubRepo(ref);
    const token = await hubToken(repo);
    const res = await hubFetch(repo, `manifests/${tag}`, { method: 'HEAD', token });
    const digest = res.headers.get('docker-content-digest');
    if (!digest) throw new Error(`Docker Hub didn't return a digest for ${ref}`);
    return digest;
}

// Labels of this machine's platform image under that digest.
async function fetchRemoteLabels(ref, digest) {
    if (labelsByDigest.has(digest)) return labelsByDigest.get(digest);
    const labels = await fetchLabelsUncached(ref, digest);
    if (labelsByDigest.size > 20) labelsByDigest.clear();
    labelsByDigest.set(digest, labels);
    return labels;
}

async function fetchRemoteImage(ref) {
    const digest = await fetchRemoteDigest(ref);
    return { digest, labels: await fetchRemoteLabels(ref, digest) };
}

async function fetchLabelsUncached(ref, digest) {
    const { repo } = hubRepo(ref);
    const token = await hubToken(repo);
    let manifest = await (await hubFetch(repo, `manifests/${digest}`, { token })).json();

    if (manifest.manifests) {
        const arch = ARCH[process.arch] || process.arch;
        const candidates = manifest.manifests.filter(m => m.platform?.os === 'linux' && m.platform?.architecture === arch);
        const pick = candidates.find(m => !m.platform.variant) || candidates[0];
        if (!pick) throw new Error(`${ref} has no image for linux/${arch}`);
        manifest = await (await hubFetch(repo, `manifests/${pick.digest}`, { token })).json();
    }

    let labels = {};
    if (manifest.config?.digest) {
        const config = await (await hubFetch(repo, `blobs/${manifest.config.digest}`, { token })).json();
        labels = config.config?.Labels || {};
    }
    return labels;
}

// ---------- Changes between two builds ----------

function jsonList(value) {
    try {
        const parsed = JSON.parse(value || '[]');
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function describeBuild(labels = {}) {
    const changelog = jsonList(labels[LABEL.changelog]);
    return {
        version: labels[LABEL.version] || null,
        revision: labels[LABEL.revision] || null,
        created: labels[LABEL.created] || null,
        dirty: labels[LABEL.dirty] === 'true',
        uncommitted: jsonList(labels[LABEL.uncommitted]),
        changelog,
    };
}

// The commits in the new build that the running build doesn't have.
function changesBetween(current, latest) {
    const log = latest.changelog;
    if (!log.length) {
        return { changes: [], note: 'This build has no change list.' };
    }
    if (!current.revision) {
        return { changes: log.slice(0, 15), note: 'Your current version has no change history, so these are the most recent changes.' };
    }
    const index = log.findIndex(c => current.revision.startsWith(c.sha) || c.sha.startsWith(current.revision));
    if (index === 0) {
        return {
            changes: [],
            note: latest.dirty
                ? 'Same commit as your version, rebuilt with uncommitted changes.'
                : 'Same code as your version, rebuilt.',
        };
    }
    if (index > 0) return { changes: log.slice(0, index), note: latest.dirty ? 'Also includes uncommitted changes.' : '' };
    return { changes: log, note: 'Your version is older than this change list goes back.' };
}

// ---------- The install ----------

// This container's ID: Docker sets the hostname to its short ID, unless the
// compose file sets a hostname, in which case it's in the mount table.
function selfContainerId() {
    try {
        const match = fs.readFileSync('/proc/self/mountinfo', 'utf8').match(/\/containers\/([0-9a-f]{64})\//);
        if (match) return match[1];
    } catch { /* not Linux */ }
    return os.hostname();
}

module.exports = function createUpdater({ hostShell, isDocker }) {
    const router = express.Router();
    let remoteCache = { at: 0, byRef: {} };
    let lastForcedAt = 0;

    // Whether this request may skip the Docker Hub cache (see FORCE_INTERVAL_MS).
    function allowForce(req) {
        if (req.query.force !== '1' || !access.isAdmin(req.user)) return false;
        if (Date.now() - lastForcedAt < FORCE_INTERVAL_MS) return false;
        lastForcedAt = Date.now();
        return true;
    }

    async function inspect(ids) {
        if (!ids.length) return [];
        return JSON.parse(await hostShell(`docker inspect ${ids.map(shq).join(' ')}`));
    }

    // This container's compose project and the containers in it.
    async function findInstall() {
        if (!isDocker) throw new Error('Updates only work when Carrier runs in Docker.');
        const [self] = await inspect([selfContainerId()]);
        const labels = self?.Config?.Labels || {};
        const project = labels['com.docker.compose.project'];
        if (!project) throw new Error('Carrier was not started with Docker Compose, so it can\'t update itself.');

        const ids = (await hostShell(
            `docker ps -aq --filter ${shq(`label=com.docker.compose.project=${project}`)}`
        )).split(/\s+/).filter(Boolean);
        const containers = await inspect(ids);

        const images = [];
        for (const c of containers) {
            const ref = c.Config.Image;
            const [image] = await inspect([c.Image]);
            images.push({
                service: c.Config.Labels['com.docker.compose.service'] || c.Name.replace(/^\//, ''),
                ref,
                repoDigests: image?.RepoDigests || [],
                labels: image?.Config?.Labels || {},
            });
        }
        images.sort((a, b) => a.service.localeCompare(b.service));

        return {
            project,
            workdir: labels['com.docker.compose.project.working_dir'],
            configFiles: (labels['com.docker.compose.project.config_files'] || '').split(',').filter(Boolean),
            images,
        };
    }

    // The update log lives in the install folder on the host, so its result
    // can still be read after the update has replaced this container.
    async function readUpdateLog(workdir) {
        try {
            return await hostShell(`tail -n 60 ${shq(`${workdir}/${UPDATE_LOG}`)} 2>/dev/null || true`);
        } catch {
            return '';
        }
    }

    function updateState(log) {
        const markers = [...log.matchAll(/^=== Update (started|finished|failed) (\S+)/gm)];
        const last = markers.at(-1);
        if (!last) return { state: 'idle' };
        const [, state, at] = last;
        const lastRun = log.slice(log.lastIndexOf('=== Update started'));
        if (state === 'started' && Date.now() - Date.parse(at) > STALE_UPDATE_MS) {
            return { state: 'failed', at, log: lastRun };
        }
        return { state: state === 'started' ? 'running' : state, at, log: lastRun };
    }

    async function status(force) {
        if (!isDocker) return { supported: false, reason: 'Updates only work when Carrier runs in Docker.' };

        const install = await findInstall();
        if (force || Date.now() - remoteCache.at > REMOTE_CACHE_MS) remoteCache = { at: Date.now(), byRef: {} };

        const images = await Promise.all(install.images.map(async (img) => {
            const current = describeBuild(img.labels);
            const result = { service: img.service, image: img.ref, current };
            try {
                if (!remoteCache.byRef[img.ref]) remoteCache.byRef[img.ref] = fetchRemoteDigest(img.ref);
                const digest = await remoteCache.byRef[img.ref];
                const running = img.repoDigests.some(d => d.endsWith(`@${digest}`));
                result.updateAvailable = !running;
                if (!running) {
                    // Only now read what's in the new image (once per digest).
                    result.latest = describeBuild(await fetchRemoteLabels(img.ref, digest));
                    Object.assign(result, changesBetween(current, result.latest));
                }
            } catch (err) {
                delete remoteCache.byRef[img.ref]; // try again next time
                result.error = err.message;
            }
            delete result.current.changelog;
            if (result.latest) delete result.latest.changelog;
            return result;
        }));

        return {
            supported: true,
            project: install.project,
            checkedAt: new Date(remoteCache.at).toISOString(),
            updateAvailable: images.some(i => i.updateAvailable),
            images,
            update: updateState(await readUpdateLog(install.workdir)),
        };
    }

    async function startUpdate() {
        const install = await findInstall();
        if (!install.workdir || !install.configFiles.length) {
            throw new Error('Can\'t find the compose file for this install.');
        }
        const current = updateState(await readUpdateLog(install.workdir));
        if (current.state === 'running') return current;

        const files = install.configFiles.map(f => `-f ${shq(f)}`).join(' ');
        const log = `${install.workdir}/${UPDATE_LOG}`;
        const ids = install.images.map(i => i.ref);
        const stamp = '$(date -u +%Y-%m-%dT%H:%M:%SZ)';

        // Runs on the host, outside this container.
        const script = [
            `cd ${shq(install.workdir)} || exit 1`,
            `if docker compose version >/dev/null 2>&1; then dc() { docker compose -p ${shq(install.project)} ${files} "$@"; }`,
            `else dc() { docker-compose -p ${shq(install.project)} ${files} "$@"; }; fi`,
            '{',
            `  echo "=== Update started ${stamp}"`,
            // The images in use now. Afterwards, any of them left with no name
            // (replaced by the pull) are deleted; ones still tagged are kept.
            `  OLD=$(docker image inspect --format '{{.Id}}' ${ids.map(shq).join(' ')} 2>/dev/null)`,
            '  if dc pull --quiet && dc up -d; then',
            '    for id in $OLD; do',
            `      [ "$(docker image inspect --format '{{len .RepoTags}}' "$id" 2>/dev/null)" = "0" ] && docker image rm "$id" >/dev/null 2>&1`,
            '    done',
            `    echo "=== Update finished ${stamp}"`,
            '  else',
            `    echo "=== Update failed ${stamp}"`,
            '  fi',
            `} >> ${shq(log)} 2>&1`,
        ].join('\n');

        const unit = `carrier-update-${Date.now()}`;
        // Trim the log to its last 300 lines, then mark the update as started
        // before it runs, so a status check right after this already sees it.
        const tmp = `${log}.tmp`;
        await hostShell(
            `if [ -f ${shq(log)} ]; then tail -n 300 ${shq(log)} > ${shq(tmp)} && mv ${shq(tmp)} ${shq(log)}; fi; ` +
            `echo >> ${shq(log)}; echo "=== Update started ${stamp} (queued)" >> ${shq(log)}`
        );
        await hostShell(
            `if command -v systemd-run >/dev/null 2>&1 && [ -d /run/systemd/system ]; then ` +
            `systemd-run --quiet --collect --unit ${shq(unit)} sh -c ${shq(script)}; ` +
            `else docker run -d --rm --name ${shq(unit)} -v /var/run/docker.sock:/var/run/docker.sock ` +
            `-v ${shq(`${install.workdir}:${install.workdir}`)} docker:cli sh -c ${shq(script)}; fi`
        );
        return { state: 'running' };
    }

    // Only for people who can install updates (the update notice is only shown
    // to them): it runs docker inspect on the host and shows the update log.
    router.get('/status', access.requirePermission('updates'), async (req, res) => {
        try {
            res.json(await status(allowForce(req)));
        } catch (err) {
            console.error('Update check failed:', err);
            res.status(500).json({ error: err.message });
        }
    });

    router.post('/apply', async (req, res) => {
        try {
            res.json(await startUpdate());
        } catch (err) {
            console.error('Update failed to start:', err);
            res.status(500).json({ error: err.message });
        }
    });

    return router;
};

module.exports.changesBetween = changesBetween;
module.exports.parseImageRef = parseImageRef;
module.exports.fetchRemoteImage = fetchRemoteImage;
