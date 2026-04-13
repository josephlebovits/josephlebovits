const express = require("express");
const cors = require("cors");
const morgan = require("morgan");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { v4: uuidv4 } = require("uuid");

const { readDb, withDb, ensureDb } = require("./store");
const { validatePin, createAdminToken, requireAdmin } = require("./auth");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const uploadsRoot = path.join(__dirname, "..", "uploads");
const videosDir = path.join(uploadsRoot, "videos");
const adsDir = path.join(uploadsRoot, "ads");

const MAX_VIDEO_UPLOAD_BYTES = Number(
  process.env.MAX_VIDEO_UPLOAD_BYTES || 8 * 1024 * 1024 * 1024
);
const MAX_AD_UPLOAD_BYTES = Number(
  process.env.MAX_AD_UPLOAD_BYTES || 500 * 1024 * 1024
);

ensureDb();
fs.mkdirSync(videosDir, { recursive: true });
fs.mkdirSync(adsDir, { recursive: true });

app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(morgan("dev"));
app.use("/uploads", express.static(uploadsRoot));
app.use(express.static(path.join(__dirname, "..", "public")));

const videoStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, videosDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    cb(null, `${Date.now()}-${uuidv4()}${ext}`);
  },
});

const adStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, adsDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    cb(null, `${Date.now()}-${uuidv4()}${ext}`);
  },
});

const uploadVideo = multer({
  storage: videoStorage,
  limits: { fileSize: MAX_VIDEO_UPLOAD_BYTES },
});

const uploadAdCreative = multer({
  storage: adStorage,
  limits: { fileSize: MAX_AD_UPLOAD_BYTES },
});

function parseTags(value) {
  return String(value || "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function safeUnlink(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (_error) {
    // Deletion failures should not crash the API.
  }
}

function getChannelById(db, channelId) {
  return db.channels.find((channel) => channel.id === channelId) || null;
}

function getAdById(db, adId) {
  return db.ads.find((ad) => ad.id === adId) || null;
}

function getVideoAds(db, video) {
  const videoAssignments = db.videoAds.filter((entry) => entry.videoId === video.id);
  const channelAssignments = db.channelAds.filter(
    (entry) => entry.channelId === video.channelId
  );

  const allAssignments = [...videoAssignments, ...channelAssignments].map(
    (assignment) => {
      const ad = getAdById(db, assignment.adId);
      return ad && ad.isActive
        ? {
            assignmentId: assignment.id,
            scope: assignment.videoId ? "video" : "channel",
            position: assignment.position,
            ad,
          }
        : null;
    }
  );

  return allAssignments.filter(Boolean);
}

function toVideoSummary(db, video) {
  const channel = getChannelById(db, video.channelId);
  return {
    ...video,
    channel: channel
      ? {
          id: channel.id,
          name: channel.name,
          subscribers: channel.subscribers,
        }
      : null,
    commentsCount: db.comments.filter((comment) => comment.videoId === video.id).length,
  };
}

function toVideoDetails(db, video) {
  const summary = toVideoSummary(db, video);
  const comments = db.comments
    .filter((comment) => comment.videoId === video.id)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  return {
    ...summary,
    comments,
    ads: getVideoAds(db, video),
    streamUrl:
      video.fileName && video.fileName.length > 0
        ? `/api/videos/${video.id}/stream`
        : null,
  };
}

function removeVideoFromDb(db, videoId) {
  const video = db.videos.find((entry) => entry.id === videoId);
  if (!video) {
    return null;
  }

  db.videos = db.videos.filter((entry) => entry.id !== videoId);
  db.comments = db.comments.filter((entry) => entry.videoId !== videoId);
  db.videoAds = db.videoAds.filter((entry) => entry.videoId !== videoId);

  if (video.fileName) {
    safeUnlink(path.join(videosDir, video.fileName));
  }

  return video;
}

function removeChannelFromDb(db, channelId) {
  const channel = db.channels.find((entry) => entry.id === channelId);
  if (!channel) {
    return null;
  }

  const channelVideoIds = db.videos
    .filter((video) => video.channelId === channelId)
    .map((video) => video.id);

  channelVideoIds.forEach((videoId) => removeVideoFromDb(db, videoId));
  db.channelAds = db.channelAds.filter((entry) => entry.channelId !== channelId);
  db.channels = db.channels.filter((entry) => entry.id !== channelId);

  return channel;
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    maxVideoUploadBytes: MAX_VIDEO_UPLOAD_BYTES,
  });
});

app.get("/api/home", (_req, res) => {
  const db = readDb();
  const videos = db.videos.filter((video) => video.isPublished);

  const trending = [...videos]
    .sort((a, b) => b.views - a.views || new Date(b.uploadedAt) - new Date(a.uploadedAt))
    .slice(0, 20)
    .map((video) => toVideoSummary(db, video));

  const latest = [...videos]
    .sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt))
    .slice(0, 20)
    .map((video) => toVideoSummary(db, video));

  const channels = [...db.channels]
    .sort((a, b) => b.subscribers - a.subscribers)
    .slice(0, 20);

  res.json({ trending, latest, channels });
});

app.get("/api/search", (req, res) => {
  const query = String(req.query.q || "").trim().toLowerCase();
  const db = readDb();

  if (!query) {
    return res.json({ videos: [], channels: [] });
  }

  const channels = db.channels.filter((channel) => {
    const haystack = `${channel.name} ${channel.description}`.toLowerCase();
    return haystack.includes(query);
  });

  const videos = db.videos
    .filter((video) => {
      const channel = getChannelById(db, video.channelId);
      const haystack = [
        video.title,
        video.description,
        ...(video.tags || []),
        channel ? channel.name : "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    })
    .map((video) => toVideoSummary(db, video));

  return res.json({ videos, channels });
});

app.get("/api/channels", (_req, res) => {
  const db = readDb();
  const channels = db.channels.map((channel) => {
    const videoCount = db.videos.filter((video) => video.channelId === channel.id).length;
    return { ...channel, videoCount };
  });
  res.json(channels);
});

app.post("/api/channels", (req, res) => {
  const { name, description } = req.body || {};
  if (!String(name || "").trim()) {
    return res.status(400).json({ error: "Channel name is required." });
  }

  const now = new Date().toISOString();
  const channel = {
    id: uuidv4(),
    name: String(name).trim(),
    description: String(description || "").trim(),
    subscribers: 0,
    createdAt: now,
  };

  withDb((db) => {
    db.channels.push(channel);
  });

  return res.status(201).json(channel);
});

app.get("/api/videos", (req, res) => {
  const db = readDb();
  const channelId = String(req.query.channelId || "").trim();
  const q = String(req.query.q || "").trim().toLowerCase();

  let videos = db.videos.filter((video) => (video.isPublished ? true : Boolean(req.query.all)));

  if (channelId) {
    videos = videos.filter((video) => video.channelId === channelId);
  }
  if (q) {
    videos = videos.filter((video) =>
      `${video.title} ${video.description} ${(video.tags || []).join(" ")}`
        .toLowerCase()
        .includes(q)
    );
  }

  videos = videos.sort(
    (a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime()
  );

  return res.json(videos.map((video) => toVideoSummary(db, video)));
});

app.get("/api/videos/:videoId", (req, res) => {
  const db = readDb();
  const video = db.videos.find((entry) => entry.id === req.params.videoId);
  if (!video) {
    return res.status(404).json({ error: "Video not found." });
  }
  return res.json(toVideoDetails(db, video));
});

app.post("/api/videos/upload", uploadVideo.single("video"), (req, res) => {
  const { title, description, channelId, tags, duration } = req.body || {};
  if (!req.file) {
    return res.status(400).json({ error: "Video file is required." });
  }

  if (!String(title || "").trim()) {
    safeUnlink(req.file.path);
    return res.status(400).json({ error: "Video title is required." });
  }

  const db = readDb();
  const channel = getChannelById(db, String(channelId || ""));
  if (!channel) {
    safeUnlink(req.file.path);
    return res.status(400).json({ error: "Valid channelId is required." });
  }

  const video = {
    id: uuidv4(),
    channelId: channel.id,
    title: String(title).trim(),
    description: String(description || "").trim(),
    fileName: req.file.filename,
    originalName: req.file.originalname,
    mimeType: req.file.mimetype,
    size: req.file.size,
    duration: Number(duration || 0),
    views: 0,
    likes: 0,
    dislikes: 0,
    tags: parseTags(tags),
    isPublished: true,
    uploadedAt: new Date().toISOString(),
  };

  withDb((dbWritable) => {
    dbWritable.videos.push(video);
  });

  return res.status(201).json(video);
});

app.get("/api/videos/:videoId/stream", (req, res) => {
  const db = readDb();
  const video = db.videos.find((entry) => entry.id === req.params.videoId);
  if (!video || !video.fileName) {
    return res.status(404).json({ error: "Video file not found." });
  }

  const filePath = path.join(videosDir, video.fileName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: "Stored file is missing." });
  }

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (!range) {
    res.writeHead(200, {
      "Content-Length": fileSize,
      "Content-Type": video.mimeType || "video/mp4",
      "Accept-Ranges": "bytes",
    });
    return fs.createReadStream(filePath).pipe(res);
  }

  const [startStr, endStr] = range.replace(/bytes=/, "").split("-");
  const start = Number(startStr);
  const end = endStr ? Number(endStr) : Math.min(start + 1024 * 1024, fileSize - 1);

  if (Number.isNaN(start) || Number.isNaN(end) || start >= fileSize || end >= fileSize) {
    return res.status(416).send("Requested range not satisfiable");
  }

  const chunkSize = end - start + 1;
  res.writeHead(206, {
    "Content-Range": `bytes ${start}-${end}/${fileSize}`,
    "Accept-Ranges": "bytes",
    "Content-Length": chunkSize,
    "Content-Type": video.mimeType || "video/mp4",
  });
  return fs.createReadStream(filePath, { start, end }).pipe(res);
});

app.post("/api/videos/:videoId/view", (req, res) => {
  const { videoId } = req.params;
  const updated = withDb((db) => {
    const video = db.videos.find((entry) => entry.id === videoId);
    if (!video) {
      return null;
    }
    video.views += 1;
    return video;
  });

  if (!updated) {
    return res.status(404).json({ error: "Video not found." });
  }
  return res.json(updated);
});

app.post("/api/videos/:videoId/reaction", (req, res) => {
  const reaction = String(req.body.reaction || "").toLowerCase();
  if (!["like", "dislike"].includes(reaction)) {
    return res.status(400).json({ error: "reaction must be like or dislike." });
  }

  const updated = withDb((db) => {
    const video = db.videos.find((entry) => entry.id === req.params.videoId);
    if (!video) {
      return null;
    }
    if (reaction === "like") {
      video.likes += 1;
    } else {
      video.dislikes += 1;
    }
    return video;
  });

  if (!updated) {
    return res.status(404).json({ error: "Video not found." });
  }
  return res.json(updated);
});

app.get("/api/videos/:videoId/comments", (req, res) => {
  const db = readDb();
  const comments = db.comments
    .filter((entry) => entry.videoId === req.params.videoId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return res.json(comments);
});

app.post("/api/videos/:videoId/comments", (req, res) => {
  const author = String(req.body.author || "").trim() || "Anonymous";
  const text = String(req.body.text || "").trim();
  if (!text) {
    return res.status(400).json({ error: "Comment text is required." });
  }

  const db = readDb();
  const video = db.videos.find((entry) => entry.id === req.params.videoId);
  if (!video) {
    return res.status(404).json({ error: "Video not found." });
  }

  const comment = {
    id: uuidv4(),
    videoId: req.params.videoId,
    author,
    text,
    likes: 0,
    createdAt: new Date().toISOString(),
  };

  withDb((dbWritable) => {
    dbWritable.comments.push(comment);
  });

  return res.status(201).json(comment);
});

app.post("/api/admin/login", (req, res) => {
  const pin = req.body ? req.body.pin : "";
  if (!validatePin(pin)) {
    return res.status(401).json({ error: "Invalid PIN." });
  }
  const token = createAdminToken();
  return res.json({ token });
});

app.get("/api/admin/dashboard", requireAdmin, (_req, res) => {
  const db = readDb();
  const totalViews = db.videos.reduce((sum, video) => sum + video.views, 0);

  res.json({
    channels: db.channels.length,
    videos: db.videos.length,
    comments: db.comments.length,
    ads: db.ads.length,
    totalViews,
    videoAdAssignments: db.videoAds.length,
    channelAdAssignments: db.channelAds.length,
  });
});

app.get("/api/admin/videos", requireAdmin, (_req, res) => {
  const db = readDb();
  res.json(db.videos.map((video) => toVideoSummary(db, video)));
});

app.put("/api/admin/videos/:videoId", requireAdmin, (req, res) => {
  const payload = req.body || {};
  const updated = withDb((db) => {
    const video = db.videos.find((entry) => entry.id === req.params.videoId);
    if (!video) {
      return null;
    }

    if (payload.channelId && getChannelById(db, payload.channelId)) {
      video.channelId = payload.channelId;
    }
    if (typeof payload.title === "string") {
      video.title = payload.title.trim();
    }
    if (typeof payload.description === "string") {
      video.description = payload.description.trim();
    }
    if (typeof payload.tags === "string") {
      video.tags = parseTags(payload.tags);
    } else if (Array.isArray(payload.tags)) {
      video.tags = payload.tags.map((item) => String(item).trim()).filter(Boolean);
    }
    if (typeof payload.isPublished === "boolean") {
      video.isPublished = payload.isPublished;
    }
    return video;
  });

  if (!updated) {
    return res.status(404).json({ error: "Video not found." });
  }
  return res.json(updated);
});

app.delete("/api/admin/videos/:videoId", requireAdmin, (req, res) => {
  const removed = withDb((db) => removeVideoFromDb(db, req.params.videoId));
  if (!removed) {
    return res.status(404).json({ error: "Video not found." });
  }
  return res.json({ deleted: true, videoId: req.params.videoId });
});

app.put("/api/admin/channels/:channelId", requireAdmin, (req, res) => {
  const payload = req.body || {};
  const updated = withDb((db) => {
    const channel = db.channels.find((entry) => entry.id === req.params.channelId);
    if (!channel) {
      return null;
    }
    if (typeof payload.name === "string" && payload.name.trim()) {
      channel.name = payload.name.trim();
    }
    if (typeof payload.description === "string") {
      channel.description = payload.description.trim();
    }
    if (typeof payload.subscribers === "number" && payload.subscribers >= 0) {
      channel.subscribers = Math.floor(payload.subscribers);
    }
    return channel;
  });

  if (!updated) {
    return res.status(404).json({ error: "Channel not found." });
  }
  return res.json(updated);
});

app.delete("/api/admin/channels/:channelId", requireAdmin, (req, res) => {
  const removed = withDb((db) => removeChannelFromDb(db, req.params.channelId));
  if (!removed) {
    return res.status(404).json({ error: "Channel not found." });
  }
  return res.json({ deleted: true, channelId: req.params.channelId });
});

app.get("/api/admin/ads", requireAdmin, (_req, res) => {
  const db = readDb();
  return res.json(db.ads);
});

app.post("/api/admin/ads", requireAdmin, uploadAdCreative.single("creative"), (req, res) => {
  const title = String(req.body.title || "").trim();
  if (!title) {
    if (req.file) safeUnlink(req.file.path);
    return res.status(400).json({ error: "Ad title is required." });
  }

  const ad = {
    id: uuidv4(),
    title,
    description: String(req.body.description || "").trim(),
    targetUrl: String(req.body.targetUrl || "").trim(),
    mediaType: String(req.body.mediaType || "image").trim(),
    budget: Number(req.body.budget || 0),
    isActive: true,
    creativePath: req.file ? `/uploads/ads/${req.file.filename}` : "",
    createdAt: new Date().toISOString(),
  };

  withDb((db) => {
    db.ads.push(ad);
  });
  return res.status(201).json(ad);
});

app.put("/api/admin/ads/:adId", requireAdmin, (req, res) => {
  const payload = req.body || {};
  const updated = withDb((db) => {
    const ad = db.ads.find((entry) => entry.id === req.params.adId);
    if (!ad) {
      return null;
    }
    if (typeof payload.title === "string" && payload.title.trim()) {
      ad.title = payload.title.trim();
    }
    if (typeof payload.description === "string") {
      ad.description = payload.description.trim();
    }
    if (typeof payload.targetUrl === "string") {
      ad.targetUrl = payload.targetUrl.trim();
    }
    if (typeof payload.mediaType === "string" && payload.mediaType.trim()) {
      ad.mediaType = payload.mediaType.trim();
    }
    if (typeof payload.budget === "number" && Number.isFinite(payload.budget)) {
      ad.budget = payload.budget;
    }
    if (typeof payload.isActive === "boolean") {
      ad.isActive = payload.isActive;
    }
    return ad;
  });

  if (!updated) {
    return res.status(404).json({ error: "Ad not found." });
  }
  return res.json(updated);
});

app.delete("/api/admin/ads/:adId", requireAdmin, (req, res) => {
  const removed = withDb((db) => {
    const ad = db.ads.find((entry) => entry.id === req.params.adId);
    if (!ad) {
      return null;
    }

    db.ads = db.ads.filter((entry) => entry.id !== req.params.adId);
    db.videoAds = db.videoAds.filter((entry) => entry.adId !== req.params.adId);
    db.channelAds = db.channelAds.filter((entry) => entry.adId !== req.params.adId);
    return ad;
  });

  if (!removed) {
    return res.status(404).json({ error: "Ad not found." });
  }

  if (removed.creativePath) {
    safeUnlink(path.join(__dirname, "..", removed.creativePath));
  }

  return res.json({ deleted: true, adId: req.params.adId });
});

app.get("/api/admin/ad-assignments", requireAdmin, (_req, res) => {
  const db = readDb();
  const videoAssignments = db.videoAds.map((assignment) => ({
    ...assignment,
    ad: getAdById(db, assignment.adId),
    video: db.videos.find((video) => video.id === assignment.videoId) || null,
  }));
  const channelAssignments = db.channelAds.map((assignment) => ({
    ...assignment,
    ad: getAdById(db, assignment.adId),
    channel: getChannelById(db, assignment.channelId),
  }));

  return res.json({
    videoAssignments,
    channelAssignments,
  });
});

app.post("/api/admin/ads/assign/video", requireAdmin, (req, res) => {
  const { adId, videoId, position } = req.body || {};
  if (!adId || !videoId) {
    return res.status(400).json({ error: "adId and videoId are required." });
  }

  const assignment = withDb((db) => {
    const ad = getAdById(db, adId);
    const video = db.videos.find((entry) => entry.id === videoId);
    if (!ad || !video) {
      return null;
    }

    const existing = db.videoAds.find(
      (entry) => entry.adId === adId && entry.videoId === videoId
    );
    if (existing) {
      existing.position = String(position || existing.position || "pre-roll");
      return existing;
    }

    const created = {
      id: uuidv4(),
      adId,
      videoId,
      position: String(position || "pre-roll"),
      createdAt: new Date().toISOString(),
    };
    db.videoAds.push(created);
    return created;
  });

  if (!assignment) {
    return res.status(404).json({ error: "Video or ad not found." });
  }
  return res.status(201).json(assignment);
});

app.post("/api/admin/ads/assign/channel", requireAdmin, (req, res) => {
  const { adId, channelId, position } = req.body || {};
  if (!adId || !channelId) {
    return res.status(400).json({ error: "adId and channelId are required." });
  }

  const assignment = withDb((db) => {
    const ad = getAdById(db, adId);
    const channel = getChannelById(db, channelId);
    if (!ad || !channel) {
      return null;
    }

    const existing = db.channelAds.find(
      (entry) => entry.adId === adId && entry.channelId === channelId
    );
    if (existing) {
      existing.position = String(position || existing.position || "pre-roll");
      return existing;
    }

    const created = {
      id: uuidv4(),
      adId,
      channelId,
      position: String(position || "pre-roll"),
      createdAt: new Date().toISOString(),
    };
    db.channelAds.push(created);
    return created;
  });

  if (!assignment) {
    return res.status(404).json({ error: "Channel or ad not found." });
  }
  return res.status(201).json(assignment);
});

app.delete("/api/admin/ads/assign/video/:assignmentId", requireAdmin, (req, res) => {
  const removed = withDb((db) => {
    const existing = db.videoAds.find((entry) => entry.id === req.params.assignmentId);
    if (!existing) {
      return null;
    }
    db.videoAds = db.videoAds.filter((entry) => entry.id !== req.params.assignmentId);
    return existing;
  });

  if (!removed) {
    return res.status(404).json({ error: "Assignment not found." });
  }
  return res.json({ deleted: true, assignmentId: req.params.assignmentId });
});

app.delete("/api/admin/ads/assign/channel/:assignmentId", requireAdmin, (req, res) => {
  const removed = withDb((db) => {
    const existing = db.channelAds.find((entry) => entry.id === req.params.assignmentId);
    if (!existing) {
      return null;
    }
    db.channelAds = db.channelAds.filter((entry) => entry.id !== req.params.assignmentId);
    return existing;
  });

  if (!removed) {
    return res.status(404).json({ error: "Assignment not found." });
  }
  return res.json({ deleted: true, assignmentId: req.params.assignmentId });
});

app.get("/api/videos/:videoId/ads", (req, res) => {
  const db = readDb();
  const video = db.videos.find((entry) => entry.id === req.params.videoId);
  if (!video) {
    return res.status(404).json({ error: "Video not found." });
  }
  return res.json(getVideoAds(db, video));
});

app.use((err, _req, res, _next) => {
  if (err && err.name === "MulterError") {
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: "File exceeds configured size limit." });
    }
  }
  return res.status(500).json({
    error: "Internal server error.",
    detail: process.env.NODE_ENV === "production" ? undefined : String(err),
  });
});

app.get(/^\/(?!api).*/, (_req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
