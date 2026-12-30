# Crossyear 2027 — Two-player 3D PoC

Public deployment source for the current proof of concept. It contains only the placeholder 3D room, two-player synchronization, shared-item/door state and basic persistence. Personal photos, letters, account credentials and API keys are not included.

## Runtime

- Node.js 20+
- Colyseus WebSocket room server
- Three.js browser client bundled by esbuild

## Local development

```powershell
cd colyseus-poc
npm install
npm run build
npm start
```

Open `http://127.0.0.1:2570`. The server listens on `0.0.0.0` and honors `PORT`.

## Render

The root `render.yaml` defines a free Node Web Service with `colyseus-poc` as `rootDir`.

- Build: `npm install --include=dev && npm run build`
- Start: `npm start`
- Health check: `/api/health`

The free deployment is for cross-machine PoC verification. Its local JSON room files are ephemeral: refresh/reconnect persistence is supported while the process stays alive, but room state can be lost after a restart, redeploy or free-instance sleep. This is not yet the final New Year's Eve production deployment.
