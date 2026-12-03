# SyncStream Drive

A private, real-time **two-person Watch Party** web application built with React, TypeScript, Tailwind CSS, Node.js, Express, and Socket.io so two friends in different locations can watch a Google Drive movie (or direct stream / local video file) together in sync.

## Features

- **Private 2-Person Rooms (Host & Guest):** Create a room with a shareable 6-character code or `?room=CODE` invite link. Live presence indicator shows when both friends are connected.
- **Google Drive Link Parser & Fallbacks:** Extracts the `FILE_ID` from `/file/d/<FILE_ID>/view`, `/open?id=<FILE_ID>`, `/uc?id=<FILE_ID>`, or `drive.usercontent.google.com` URLs. Includes automatic fallback options when Google Drive blocks direct `<video>` streaming (files >100 MB virus-scan prompt or CORS):
  1. **Google Drive Preview Embed** (`/preview` iframe + synchronized party cue timer)
  2. **Direct Video URL** (`.mp4`, `.webm`, and `.m3u8` HLS via `hls.js`)
  3. **Local File Sync** (both friends pick the same downloaded video file locally; only timestamps & playback state sync over Socket.io)
- **Anti-Looping Playback Synchronization:** Synchronizes `play`, `pause`, `seek`, `rate-change`, and `sync-request` events with mid-session join timestamp extrapolation and toast notifications (`"Friend paused at 01:14:22"`, `"Synced to 00:42:10"`).
- **Live Chat & Floating Reactions:** Real-time chat panel with timestamps and quick reactions (`😂`, `😱`, `🔥`, `❤️`, `👏`) that float over the cinema stage.

## Project Structure

```text
party/
├── .env.example          # Combined env reference
├── package.json          # Root convenience scripts (install:all, dev, build, test)
├── server/               # Node.js + Express + Socket.io backend
│   ├── .env.example
│   └── src/
│       ├── index.ts
│       ├── roomStore.ts
│       └── types.ts
└── client/               # Vite + React + TypeScript + Tailwind CSS frontend
    ├── .env.example
    └── src/
        ├── components/
        ├── hooks/
        ├── types/
        └── utils/
```

## Setup & Running Locally

### 1. Install Dependencies

From `d:\party`:

```bash
npm run install:all
```

*(Or install each individually: `npm install`, `npm --prefix server install`, `npm --prefix client install`.)*

### 2. Configure Environment Variables

Copy the example files (defaults work out of the box for local development):

- **Windows PowerShell:**

  ```powershell
  Copy-Item server\.env.example server\.env
  Copy-Item client\.env.example client\.env
  ```

Defaults:

- Backend (`server/.env`): `PORT=4000`, `CLIENT_ORIGIN=http://localhost:5173`
- Frontend (`client/.env`): `VITE_SOCKET_URL=http://localhost:4000`

### 3. Run Backend & Frontend Together

Start both servers and open the app automatically in your browser:

```bash
npm start
```

Or run them without auto-opening a browser tab:

```bash
npm run dev
```

Or run them in two separate terminals:

- **Terminal 1 (Backend Socket.io server on `http://localhost:4000`):**

  ```bash
  npm --prefix server run dev
  ```

- **Terminal 2 (Frontend Vite dev server on `http://localhost:5173`):**

  ```bash
  npm --prefix client run dev
  ```

### 4. Build & Test

```bash
npm test
npm run build
```
