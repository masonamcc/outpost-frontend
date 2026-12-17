# Carrier

A dashboard for a home server rack, currently called Outpost in the app. This repo holds both the frontend and the backend, as npm workspaces.

| Folder | |
| --- | --- |
| [`apps/web`](apps/web) | React/Vite frontend |
| [`apps/server`](apps/server) | Express backend |

## Development

You need Node 24. Install once, from the repo root:

```sh
npm install
```

| Command | |
| --- | --- |
| `npm run dev:server` | Backend on http://localhost:4456 |
| `npm run dev:web` | Frontend on http://localhost:4455 |
| `npm run build` | Build the frontend into `apps/web/dist` |
| `npm run lint` | Lint the frontend |

To use your local backend, start the frontend with `OUTPOST_BACKEND=http://localhost:4456 npm run dev:web`. The backend targets Linux.

To add a dependency to one app: `npm install <package> --workspace apps/web`.

## Docker images

Both images build from the repo root:

```sh
docker build -f apps/web/Dockerfile -t outpost-frontend .
docker build -f apps/server/Dockerfile -t outpost-backend .
```
