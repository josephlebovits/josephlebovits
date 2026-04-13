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
