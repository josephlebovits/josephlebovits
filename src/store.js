const fs = require("fs");
const path = require("path");
const { v4: uuidv4 } = require("uuid");

const dataDir = path.join(__dirname, "..", "data");
const dbPath = path.join(dataDir, "db.json");

const defaultDb = {
  channels: [],
  videos: [],
  comments: [],
  ads: [],
  videoAds: [],
  channelAds: [],
  subscriptions: [],
};

function ensureDb() {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  if (!fs.existsSync(dbPath)) {
    const now = new Date().toISOString();
    const channelId = uuidv4();
    const demoVideoId = uuidv4();

    const seededDb = {
      ...defaultDb,
      channels: [
        {
          id: channelId,
          name: "Creator Studio Demo",
          description: "Demo channel created automatically.",
          subscribers: 1250,
          createdAt: now,
        },
      ],
      videos: [
        {
          id: demoVideoId,
          channelId,
          title: "Welcome to the platform",
          description: "Upload your first video using the upload form.",
          fileName: "",
          originalName: "",
          mimeType: "video/mp4",
          size: 0,
          duration: 0,
          views: 218,
          likes: 15,
          dislikes: 0,
          tags: ["welcome", "demo"],
          isPublished: true,
          uploadedAt: now,
        },
      ],
      comments: [
        {
          id: uuidv4(),
          videoId: demoVideoId,
          author: "System",
          text: "Start by creating channels, uploading videos and configuring ads.",
          likes: 4,
          createdAt: now,
        },
      ],
    };

    fs.writeFileSync(dbPath, JSON.stringify(seededDb, null, 2), "utf8");
  }
}

function readDb() {
  ensureDb();
  const raw = fs.readFileSync(dbPath, "utf8");
  return JSON.parse(raw);
}

function writeDb(nextDb) {
  ensureDb();
  const tmpPath = `${dbPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(nextDb, null, 2), "utf8");
  fs.renameSync(tmpPath, dbPath);
}

function withDb(mutator) {
  const db = readDb();
  const result = mutator(db);
  writeDb(db);
  return result;
}

module.exports = {
  readDb,
  writeDb,
  withDb,
  ensureDb,
};
