# StreamHub (YouTube-style platform)

StreamHub is a full-stack video platform inspired by YouTube, built as a single Node.js app with:

- Video uploads and streaming (HTTP range requests for smooth playback)
- Channels and channel management
- Video browsing, search, likes/dislikes, comments
- Admin mode with PIN unlock (`1234` by default)
- Admin controls for managing every video/channel
- Ad system with ad creative uploads and assignment to videos/channels
- Pre-roll ad playback overlay on watch page

> Important note: this is a custom YouTube-style implementation, not an official clone of YouTube's proprietary infrastructure.

## Tech stack

- Node.js + Express
- Multer for uploads
- JSON file datastore (`data/db.json`)
- Vanilla HTML/CSS/JavaScript frontend

## Run locally

```bash
npm install
npm run start
```

Open:

- App: `http://localhost:3000`
- Health: `http://localhost:3000/api/health`

## Deploy to a real domain (HTTPS)

The repository now includes production deployment files:

- `Dockerfile`
- `docker-compose.yml`
- `Caddyfile` (automatic HTTPS via Let's Encrypt)
- `.env.example`

### 1) Prepare your server

- Use a Linux server with a public IP
- Install Docker + Docker Compose
- Clone this repo to the server

### 2) Configure environment

```bash
cp .env.example .env
```

Edit `.env`:

- `DOMAIN=yourdomain.com` (or `app.yourdomain.com`)
- `ADMIN_PIN=1234` (change this in production)
- `JWT_SECRET=<long-random-secret>`
- upload limits as needed

### 3) Point DNS to your server

At your domain provider:

- Add an **A record** for your domain/subdomain pointing to your server public IP
- Wait for DNS to propagate

### 4) Start production stack

```bash
docker compose up -d --build
```

Caddy will:

- serve your app on HTTPS (`https://yourdomain.com`)
- request and renew TLS certificates automatically

### 5) Verify

- Open your domain in a browser
- Check health endpoint: `https://yourdomain.com/api/health`

### Optional: `www` redirect

If you also want `www`, add DNS records for `www` and update `Caddyfile`:

```caddy
yourdomain.com, www.yourdomain.com {
    encode zstd gzip
    tls your-email@example.com
    reverse_proxy app:3000
}
```

## Environment variables

- `PORT` (default `3000`)
- `ADMIN_PIN` (default `1234`)
- `JWT_SECRET` (default `dev-admin-secret`)
- `MAX_VIDEO_UPLOAD_BYTES` (default `8589934592` = 8GB)
- `MAX_AD_UPLOAD_BYTES` (default `524288000` = 500MB)

## Main API endpoints

### Public

- `GET /api/home`
- `GET /api/search?q=...`
- `GET /api/channels`
- `POST /api/channels`
- `GET /api/videos`
- `GET /api/videos/:videoId`
- `POST /api/videos/upload` (`multipart/form-data`, field: `video`)
- `GET /api/videos/:videoId/stream`
- `POST /api/videos/:videoId/view`
- `POST /api/videos/:videoId/reaction`
- `GET /api/videos/:videoId/comments`
- `POST /api/videos/:videoId/comments`

### Admin

- `POST /api/admin/login` with `{ "pin": "1234" }`
- `GET /api/admin/dashboard`
- `GET /api/admin/videos`
- `PUT /api/admin/videos/:videoId`
- `DELETE /api/admin/videos/:videoId`
- `PUT /api/admin/channels/:channelId`
- `DELETE /api/admin/channels/:channelId`
- `GET /api/admin/ads`
- `POST /api/admin/ads`
- `PUT /api/admin/ads/:adId`
- `DELETE /api/admin/ads/:adId`
- `GET /api/admin/ad-assignments`
- `POST /api/admin/ads/assign/video`
- `POST /api/admin/ads/assign/channel`
- `DELETE /api/admin/ads/assign/video/:assignmentId`
- `DELETE /api/admin/ads/assign/channel/:assignmentId`

## Upload performance note

Large file upload support is controlled via `MAX_VIDEO_UPLOAD_BYTES` (default 8GB, i.e. >5GB enabled).  
Playback is optimized with byte-range streaming.
