# Outpost — backend

The Express server behind [Outpost](../web), a dashboard for a home server rack. It handles accounts and permissions, and stores saved data in SQLite. It also runs commands on the host and on other machines over SSH, streaming their output back to the browser, and updates Outpost itself.

Outpost targets Linux hosts.

## Installing

On the Linux machine that should run Outpost:

```sh
curl -fsSL https://api.rackie.io/install-outpost.sh | bash
```

The installer:

1. installs Docker if it's missing;
2. writes `/opt/outpost/docker-compose.yml`;
3. starts the frontend and backend containers;
4. prints a one-time **setup code**.

Open `http://<server>:4455` and enter the code to create the first account, which becomes an admin. You can re-run the installer to update; accounts are kept.

Only the frontend container is published, on port 4455. It proxies `/api/*` to this backend over the private Docker network, so the backend is never reachable directly from the network. The backend container runs with:

- `pid: host` and `privileged: true`, so it can run commands on the host with `nsenter`;
- `/var/run/docker.sock` mounted, so it can read container stats and update itself;
- `/opt/outpost/data` mounted, so accounts and data survive updates;
- `TRUST_PROXY=1`, so sign-in lockouts apply per client IP instead of to everyone.

## How it works

### Running commands

In Docker, commands run **on the host**: the backend uses `nsenter --target 1` to enter the host's mount, UTS, network and PID namespaces and runs `sh -c` there. Output from stdout and stderr is streamed back as plain text as it arrives, ending with:

```
[exit code: N]
```

Run outside Docker, as in development, commands run in a local shell on **your own machine**.

Commands that reach other machines (Wake-on-LAN setup, scripts, files) use `sshpass -e ssh` from the host:

- The password is passed through the `SSHPASS` environment variable, never on a command line.
- New host keys are accepted the first time (`StrictHostKeyChecking=accept-new`).
- When sudo is needed, the same password is sent to `sudo -S` on standard input.

The host needs these tools for each feature:

| Feature | Needs on the host |
| --- | --- |
| Server stats | `top`, `free`, `df`, `docker` |
| Discover | `ip`, `ping` (`nmap` if installed: faster, and also finds vendor names) |
| Wake devices | `perl` (magic packet), `ping`, `ip` |
| Wake-on-LAN setup, SSH test, scripts, files | `ssh`, `sshpass` |

### Named actions

The browser never sends shell text for normal features. It calls `POST /action/<name>` with a few parameters. `actions.js` validates them (IPv4 addresses, MAC addresses, SSH usernames), shell-quotes them, and builds the command. Before anything runs, the backend checks that the user's groups include the feature the action belongs to.

Raw commands (`POST /run`) are for **admins only**.

### Accounts and permissions

Accounts are handled in `auth.js`:

- Passwords are hashed with scrypt and a random salt, and compared in constant time.
- Sessions are HMAC-signed tokens that last 7 days and are sent as `Authorization: Bearer <token>`.
- Registration is only open until the first account exists, and needs the setup code. The code is printed to the log and written to `<data>/setup-code`, then deleted once used.
- 10 wrong passwords or setup codes from one IP within 15 minutes lock that IP out until the 15 minutes are up.
- Usernames are matched case-insensitively.
- Resetting a password signs that user out everywhere: tokens issued before the reset are rejected.

Groups and permissions are handled in `access.js`:

- Every user belongs to zero or more groups. A group has a list of features, and a user can use a feature if any of their groups has it.
- The built-in `admins` group always has every feature, and is the only group that can manage accounts or groups, use `/run` or `/apps`, or write most `/store` keys.
- Permissions are worked out on every request, so changes apply immediately.
- Outpost won't let you remove the last admin.
- Accounts created before groups existed are moved into `admins` on startup.

Feature keys:

| Key | Label | Allows |
| --- | --- | --- |
| `dashboard` | Server stats | The `serverStatus` action |
| `discover` | Discover devices | `discover`, saving devices |
| `wake` | Wake devices | `wake` and `deviceStatus` actions |
| `wol` | Set up Wake-on-LAN | `wolCheck` and `wolEnable` actions over SSH; `deviceStatus` |
| `servers` | Manage servers | `ping`, editing the saved device list |
| `ssh` | SSH to servers | The `sshTest` action; live sessions at `/shell` |
| `scripts` | Run scripts | Listing and running saved scripts |
| `scriptsEdit` | Write scripts | Creating, editing and deleting scripts, and running unsaved ones |
| `files` | Browse files | Listing, viewing and downloading files over SSH |
| `mount` | Mount NAS | The `mountCheck` action |
| `updates` | Install updates | `POST /update/apply` |

### Scripts

`scripts.js` handles saved scripts, which are stored in SQLite.

To run one, the backend sends the script base64-encoded over SSH to the chosen machine. There it is written to a temp file, run with its `#!` interpreter (bash, or `sh` if bash isn't installed, when there's no `#!` line), and deleted afterwards. Scripts run with standard input closed.

The output is bracketed by `--- Running as <user> on <host> ---` and `--- Finished with exit code N ---`. The final `[exit code: N]` is the script's own exit code, or ssh's (255) or sshpass's (5) if the script never got to run. Scripts can be up to 48 KB, and Windows line endings are removed when they're saved.

### Files

`files.js` lets people browse saved servers over SSH. It is read-only: nothing on the other machine is changed.

- `list` runs `find -printf` in the folder and returns its entries (type, size, modified time, mode, owner, symlink target). It needs GNU find on the other machine, and returns at most 5,000 entries.
- `read` returns the first 1 MB of a file, or says it's binary if there's a NUL byte in the first 8 KB.
- `download` streams the whole file.

Every request logs in again with the password it's sent, so nothing is kept on the backend. SSH connection sharing (`ControlMaster`) is deliberately not used: the next request would get in on the shared connection without its password being checked. With `sudo`, the commands run through `sudo -S` like scripts do.

Paths must be absolute and are normalized. Problems with the path come back as `400 { error }`. Failed logins come back as `502 { error, output, exitCode }`, where `output` is ssh's or sudo's stderr.

### Live SSH sessions

`shell.js` serves a WebSocket at `/shell` (`/api/shell` through nginx) for the terminal drawer's SSH tabs.

- `ssh` runs on the host in a pseudo-terminal (`@lydell/node-pty`, which ships prebuilt binaries for Linux x64 and arm64), so full-screen programs, Ctrl+C and resizing work.
- Browsers can't send an `Authorization` header on a WebSocket, so the first message signs in: `{type: 'start', token, user, password, ipAddress, cols, rows}`. The token isn't put in the URL, so it stays out of proxy logs.
- After that, the client sends `{type: 'input', data}` and `{type: 'resize', cols, rows}`. The server sends `{type: 'output', data}`, then `{type: 'exit', code}` or `{type: 'error', message}`, and closes.
- It needs the `ssh` feature, and the user's server access is checked as for actions.
- Logins are password-only (`PubkeyAuthentication=no`), so the host's own SSH keys never let anyone in. The password is typed into ssh's prompt once; it never goes on a command line or in the environment. With no password, the user types it into the session.
- Each user can have 4 sessions open, and the server 16. The token and permission are checked again every minute, so signing someone out or removing the feature ends their sessions.

### Updates

`updates.js` finds its own install from the labels Docker Compose puts on its containers. It compares each running image's digest with the same tag on Docker Hub, and reads the version and changelog from the image's labels without downloading the image. Those labels are stamped on at build time by `build-labels.cjs`.

Applying an update runs `docker compose pull && docker compose up -d` in a separate process on the host. It uses a temporary systemd unit, or a throwaway `docker:cli` container if systemd isn't available, because recreating the containers stops this backend partway through.

## API

All routes need a signed-in user except `/health` and `/auth/status`, `/auth/register` and `/auth/login`. Through the frontend, every route is prefixed with `/api`.

| Route | Who | |
| --- | --- | --- |
| `GET /health` | anyone | Uptime, and whether it's running in Docker |
| `GET /auth/status` | anyone | `{ setupRequired }` |
| `POST /auth/register` | anyone, until the first account exists | `{ username, password, setupCode }` → `{ token }` |
| `POST /auth/login` | anyone | `{ username, password }` → `{ token }` |
| `GET /auth/me` | signed in | `{ username, isAdmin, groups, permissions }` |
| `POST /action/:name` | depends on the action | `{ params }` → streamed output |
| `POST /run` | admins | `{ command }` → streamed output |
| `GET/POST /scripts`, `PATCH/DELETE /scripts/:id` | scripts / scriptsEdit | Saved scripts |
| `WS /shell` | ssh | Live SSH session (see below) |
| `POST /files/list`, `/files/read`, `/files/download` | files | `{ user, password, ipAddress, sudo, path }` → listing / preview / file bytes |
| `POST /scripts/run` | scripts / scriptsEdit | `{ scriptId \| content, user, password, ipAddress, sudo }` → streamed output |
| `GET/POST /admin/users`, `PATCH/DELETE /admin/users/:username` | admins | Accounts |
| `GET/POST /admin/groups`, `PATCH/DELETE /admin/groups/:id` | admins | Groups and their features |
| `GET /store`, `GET /store/:key` | signed in | Key-value storage (saved devices are `components`) |
| `PUT/DELETE /store/:key` | admins; `components` also servers / discover / wake / wol | |
| `GET /update/status` | signed in | Whether an update is available (`?force=1` skips the cache) |
| `POST /update/apply` | updates | Starts an update |
| `GET /apps` | admins | Reads `/opt/rackie/apps/docker-compose.yml` |

## Data

Everything is kept in `OUTPOST_DATA_DIR`. The default is `/opt/outpost/data` in Docker, or `./data` next to the code when run directly.

| File | |
| --- | --- |
| `users.json` | Accounts (password hashes, groups) |
| `groups.json` | Groups and their features |
| `session-secret` | Key that signs session tokens |
| `setup-code` | One-time code; only exists until the first account is created |
| `outpost.db` | SQLite: key-value store and saved scripts |

The folder is created with mode 700. `data/` is gitignored and excluded from the Docker image. Never commit it.

## Development

You need Node 24. Run `npm install` once in the repo root, then in this folder:

```sh
npm run dev      # nodemon, http://localhost:4456
npm start
```

Point the frontend's dev server at it with `OUTPOST_BACKEND=http://localhost:4456 npm run dev`, run in `apps/web`.

Outside Docker, `/run` and actions run commands **on your machine**.

Environment variables:

| Variable | |
| --- | --- |
| `OUTPOST_DATA_DIR` | Where accounts and the database live |
| `TRUST_PROXY` | Set when behind a proxy (the installer sets `1`) so `req.ip` is the real client. Leave it unset if clients can reach the backend directly, or they could fake their IP |

## Project layout

```
index.js          app setup, command streaming, /action, /run, /store, /health
auth.js           accounts, setup code, tokens, sign-in lockout
access.js         features, groups, permission checks, /admin routes
actions.js        named actions and the commands they build
scripts.js        saved scripts and running them over SSH
files.js          browsing files on saved servers over SSH
shell.js          live SSH sessions over a WebSocket
updates.js        update checks and self-update
build-labels.cjs  image labels (version, revision, changelog) used by updates
Dockerfile        node:24 image, port 4456
```
