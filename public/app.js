const state = {
  home: { trending: [], latest: [], channels: [] },
  channels: [],
  videos: [],
  adminToken: localStorage.getItem("adminToken") || "",
  currentVideoId: null,
};

const els = {
  views: {
    home: document.getElementById("homeView"),
    watch: document.getElementById("watchView"),
    upload: document.getElementById("uploadView"),
    channels: document.getElementById("channelsView"),
    admin: document.getElementById("adminView"),
  },
  banner: document.getElementById("banner"),
  trendingGrid: document.getElementById("trendingGrid"),
  latestGrid: document.getElementById("latestGrid"),
  videoPlayer: document.getElementById("videoPlayer"),
  videoMeta: document.getElementById("videoMeta"),
  commentsList: document.getElementById("commentsList"),
  watchPanel: document.getElementById("watchPanel"),
  watchEmpty: document.getElementById("watchEmpty"),
  adOverlay: document.getElementById("adOverlay"),
  uploadChannelId: document.getElementById("uploadChannelId"),
  channelsList: document.getElementById("channelsList"),
  adminPanel: document.getElementById("adminPanel"),
  adminStats: document.getElementById("adminStats"),
  adminVideos: document.getElementById("adminVideos"),
  adminChannels: document.getElementById("adminChannels"),
  adminAds: document.getElementById("adminAds"),
  assignmentsList: document.getElementById("assignmentsList"),
  assignVideoSelect: document.getElementById("assignVideoSelect"),
  assignVideoAdSelect: document.getElementById("assignVideoAdSelect"),
  assignChannelSelect: document.getElementById("assignChannelSelect"),
  assignChannelAdSelect: document.getElementById("assignChannelAdSelect"),
};

function showBanner(message, isError = false) {
  els.banner.textContent = message;
  els.banner.classList.remove("hidden");
  els.banner.style.background = isError ? "#3d1f1f" : "#1f3b2b";
  els.banner.style.borderColor = isError ? "#8c3f3f" : "#3f8c5f";
  setTimeout(() => els.banner.classList.add("hidden"), 3500);
}

async function api(path, options = {}) {
  const headers = options.headers ? { ...options.headers } : {};
  if (state.adminToken) {
    headers.Authorization = `Bearer ${state.adminToken}`;
  }

  const response = await fetch(path, { ...options, headers });
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const message = data.error || `Request failed (${response.status})`;
    throw new Error(message);
  }
  return data;
}

function setView(viewName) {
  Object.entries(els.views).forEach(([name, node]) => {
    node.classList.toggle("hidden", name !== viewName);
  });
  document.querySelectorAll(".nav-btn").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === viewName);
  });
}

function renderVideoGrid(container, videos) {
  container.innerHTML = "";
  if (!videos.length) {
    container.innerHTML = `<div class="empty">No videos found.</div>`;
    return;
  }

  videos.forEach((video) => {
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <h4>${video.title}</h4>
      <div class="muted">${video.channel ? video.channel.name : "Unknown channel"}</div>
      <div class="muted">${video.views} views • ${new Date(video.uploadedAt).toLocaleString()}</div>
      <div class="muted">${video.commentsCount || 0} comments</div>
      <button data-video-id="${video.id}">Watch</button>
    `;
    card.querySelector("button").addEventListener("click", () => openVideo(video.id));
    container.appendChild(card);
  });
}

function renderChannels() {
  els.channelsList.innerHTML = "";
  if (!state.channels.length) {
    els.channelsList.innerHTML = `<div class="empty">No channels yet.</div>`;
    return;
  }

  state.channels.forEach((channel) => {
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <h4>${channel.name}</h4>
      <div class="muted">${channel.description || "No description"}</div>
      <div class="muted">${channel.subscribers} subscribers • ${channel.videoCount} videos</div>
    `;
    els.channelsList.appendChild(card);
  });
}

function fillUploadChannelOptions() {
  els.uploadChannelId.innerHTML = "";
  state.channels.forEach((channel) => {
    const option = document.createElement("option");
    option.value = channel.id;
    option.textContent = channel.name;
    els.uploadChannelId.appendChild(option);
  });
}

async function loadHome() {
  const payload = await api("/api/home");
  state.home = payload;
  renderVideoGrid(els.trendingGrid, payload.trending);
  renderVideoGrid(els.latestGrid, payload.latest);
}

async function loadChannels() {
  state.channels = await api("/api/channels");
  fillUploadChannelOptions();
  renderChannels();
}

async function loadVideos() {
  state.videos = await api("/api/videos?all=1");
}

async function openVideo(videoId) {
  const details = await api(`/api/videos/${videoId}`);
  state.currentVideoId = videoId;
  setView("watch");
  els.watchEmpty.classList.add("hidden");
  els.watchPanel.classList.remove("hidden");

  els.videoPlayer.src = details.streamUrl || "";
  els.videoMeta.innerHTML = `
    <h3>${details.title}</h3>
    <div class="muted">${details.channel ? details.channel.name : "Unknown"} • ${details.views} views</div>
    <p>${details.description || ""}</p>
    <div class="muted">Tags: ${(details.tags || []).join(", ") || "none"}</div>
  `;

  els.commentsList.innerHTML = "";
  (details.comments || []).forEach((comment) => {
    const node = document.createElement("div");
    node.className = "card";
    node.innerHTML = `<strong>${comment.author}</strong><div>${comment.text}</div>`;
    els.commentsList.appendChild(node);
  });

  await api(`/api/videos/${videoId}/view`, { method: "POST" });
  await playWithPreRoll(details);
}

async function playWithPreRoll(videoDetails) {
  const preRoll = (videoDetails.ads || []).find(
    (entry) => entry.position === "pre-roll" || entry.position === "default"
  );
  if (!preRoll) {
    els.adOverlay.classList.add("hidden");
    els.videoPlayer.play().catch(() => {});
    return;
  }

  let seconds = 5;
  els.adOverlay.classList.remove("hidden");
  const ad = preRoll.ad;
  const adLink = ad.targetUrl ? `<a href="${ad.targetUrl}" target="_blank">Open ad link</a>` : "";

  const timer = setInterval(() => {
    els.adOverlay.innerHTML = `
      <h3>Advertisement</h3>
      <div>${ad.title}</div>
      <div>${ad.description || ""}</div>
      ${ad.creativePath ? `<div><img src="${ad.creativePath}" alt="${ad.title}" style="max-height: 170px; max-width: 100%;" /></div>` : ""}
      ${adLink}
      <small>Video starts in ${seconds}s</small>
    `;
    seconds -= 1;
    if (seconds < 0) {
      clearInterval(timer);
      els.adOverlay.classList.add("hidden");
      els.videoPlayer.play().catch(() => {});
    }
  }, 1000);
}

function renderAdminStats(stats) {
  els.adminStats.innerHTML = `
    <div class="stat-box"><strong>${stats.channels}</strong><div class="muted">Channels</div></div>
    <div class="stat-box"><strong>${stats.videos}</strong><div class="muted">Videos</div></div>
    <div class="stat-box"><strong>${stats.comments}</strong><div class="muted">Comments</div></div>
    <div class="stat-box"><strong>${stats.ads}</strong><div class="muted">Ads</div></div>
    <div class="stat-box"><strong>${stats.totalViews}</strong><div class="muted">Views</div></div>
  `;
}

function optionHtml(items, formatter) {
  return items.map((item) => `<option value="${item.id}">${formatter(item)}</option>`).join("");
}

function renderAssignments(assignments) {
  const videoRows = assignments.videoAssignments
    .map(
      (row) => `
      <div class="card">
        <strong>Video:</strong> ${row.video ? row.video.title : "Deleted video"}<br />
        <strong>Ad:</strong> ${row.ad ? row.ad.title : "Deleted ad"}<br />
        <strong>Position:</strong> ${row.position}<br />
        <button data-remove-video-assignment="${row.id}">Remove</button>
      </div>
    `
    )
    .join("");

  const channelRows = assignments.channelAssignments
    .map(
      (row) => `
      <div class="card">
        <strong>Channel:</strong> ${row.channel ? row.channel.name : "Deleted channel"}<br />
        <strong>Ad:</strong> ${row.ad ? row.ad.title : "Deleted ad"}<br />
        <strong>Position:</strong> ${row.position}<br />
        <button data-remove-channel-assignment="${row.id}">Remove</button>
      </div>
    `
    )
    .join("");

  els.assignmentsList.innerHTML = `${videoRows}${channelRows || ""}` || `<div class="empty">No assignments.</div>`;

  els.assignmentsList.querySelectorAll("[data-remove-video-assignment]").forEach((button) => {
    button.addEventListener("click", async () => {
      try {
        await api(`/api/admin/ads/assign/video/${button.dataset.removeVideoAssignment}`, {
          method: "DELETE",
        });
        await loadAdminData();
      } catch (error) {
        showBanner(error.message, true);
      }
    });
  });
  els.assignmentsList.querySelectorAll("[data-remove-channel-assignment]").forEach((button) => {
    button.addEventListener("click", async () => {
      try {
        await api(`/api/admin/ads/assign/channel/${button.dataset.removeChannelAssignment}`, {
          method: "DELETE",
        });
        await loadAdminData();
      } catch (error) {
        showBanner(error.message, true);
      }
    });
  });
}

function renderAdminVideos(videos) {
  els.adminVideos.innerHTML = "";
  videos.forEach((video) => {
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <strong>${video.title}</strong>
      <div class="muted">${video.channel ? video.channel.name : "Unknown channel"} • ${video.views} views</div>
      <div class="inline">
        <button data-action="edit">Edit</button>
        <button data-action="toggle">${video.isPublished ? "Unpublish" : "Publish"}</button>
        <button data-action="delete">Delete</button>
      </div>
    `;
    const [editBtn, toggleBtn, deleteBtn] = card.querySelectorAll("button");
    editBtn.addEventListener("click", async () => {
      const title = prompt("New video title:", video.title);
      if (!title) return;
      try {
        await api(`/api/admin/videos/${video.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title }),
        });
        await loadAdminData();
      } catch (error) {
        showBanner(error.message, true);
      }
    });
    toggleBtn.addEventListener("click", async () => {
      try {
        await api(`/api/admin/videos/${video.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isPublished: !video.isPublished }),
        });
        await loadAdminData();
      } catch (error) {
        showBanner(error.message, true);
      }
    });
    deleteBtn.addEventListener("click", async () => {
      if (!confirm(`Delete "${video.title}"?`)) return;
      try {
        await api(`/api/admin/videos/${video.id}`, { method: "DELETE" });
        await loadEverything();
        await loadAdminData();
      } catch (error) {
        showBanner(error.message, true);
      }
    });
    els.adminVideos.appendChild(card);
  });
}

function renderAdminChannels(channels) {
  els.adminChannels.innerHTML = "";
  channels.forEach((channel) => {
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <strong>${channel.name}</strong>
      <div class="muted">${channel.subscribers} subscribers</div>
      <div class="inline">
        <button data-action="edit">Edit</button>
        <button data-action="delete">Delete Channel</button>
      </div>
    `;
    const [editBtn, deleteBtn] = card.querySelectorAll("button");
    editBtn.addEventListener("click", async () => {
      const name = prompt("New channel name:", channel.name);
      if (!name) return;
      try {
        await api(`/api/admin/channels/${channel.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        });
        await loadEverything();
        await loadAdminData();
      } catch (error) {
        showBanner(error.message, true);
      }
    });
    deleteBtn.addEventListener("click", async () => {
      if (!confirm(`Delete channel "${channel.name}" and all its videos?`)) return;
      try {
        await api(`/api/admin/channels/${channel.id}`, { method: "DELETE" });
        await loadEverything();
        await loadAdminData();
      } catch (error) {
        showBanner(error.message, true);
      }
    });
    els.adminChannels.appendChild(card);
  });
}

function renderAdminAds(ads) {
  els.adminAds.innerHTML = "";
  ads.forEach((ad) => {
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <strong>${ad.title}</strong>
      <div class="muted">Type: ${ad.mediaType} • Active: ${ad.isActive ? "yes" : "no"}</div>
      <div class="muted">${ad.targetUrl || "No target URL"}</div>
      ${ad.creativePath ? `<a href="${ad.creativePath}" target="_blank">Creative</a>` : ""}
      <div class="inline">
        <button data-action="toggle">${ad.isActive ? "Disable" : "Enable"}</button>
        <button data-action="delete">Delete</button>
      </div>
    `;
    const [toggleBtn, deleteBtn] = card.querySelectorAll("button");
    toggleBtn.addEventListener("click", async () => {
      try {
        await api(`/api/admin/ads/${ad.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isActive: !ad.isActive }),
        });
        await loadAdminData();
      } catch (error) {
        showBanner(error.message, true);
      }
    });
    deleteBtn.addEventListener("click", async () => {
      if (!confirm(`Delete ad "${ad.title}"?`)) return;
      try {
        await api(`/api/admin/ads/${ad.id}`, { method: "DELETE" });
        await loadAdminData();
      } catch (error) {
        showBanner(error.message, true);
      }
    });
    els.adminAds.appendChild(card);
  });
}

async function loadAdminData() {
  if (!state.adminToken) {
    els.adminPanel.classList.add("hidden");
    return;
  }

  try {
    const [stats, videos, channels, ads, assignments] = await Promise.all([
      api("/api/admin/dashboard"),
      api("/api/admin/videos"),
      api("/api/channels"),
      api("/api/admin/ads"),
      api("/api/admin/ad-assignments"),
    ]);

    renderAdminStats(stats);
    renderAdminVideos(videos);
    renderAdminChannels(channels);
    renderAdminAds(ads);
    renderAssignments(assignments);

    els.assignVideoSelect.innerHTML = optionHtml(videos, (video) => video.title);
    els.assignVideoAdSelect.innerHTML = optionHtml(ads, (ad) => ad.title);
    els.assignChannelSelect.innerHTML = optionHtml(channels, (channel) => channel.name);
    els.assignChannelAdSelect.innerHTML = optionHtml(ads, (ad) => ad.title);

    els.adminPanel.classList.remove("hidden");
  } catch (error) {
    state.adminToken = "";
    localStorage.removeItem("adminToken");
    els.adminPanel.classList.add("hidden");
    showBanner(error.message, true);
  }
}

async function loadEverything() {
  await Promise.all([loadHome(), loadChannels(), loadVideos()]);
}

document.querySelectorAll(".nav-btn").forEach((button) => {
  button.addEventListener("click", async () => {
    const view = button.dataset.view;
    setView(view);
    if (view === "admin") {
      await loadAdminData();
    }
  });
});

document.getElementById("refreshBtn").addEventListener("click", async () => {
  try {
    await loadEverything();
    if (!els.views.admin.classList.contains("hidden")) {
      await loadAdminData();
    }
    showBanner("Refreshed.");
  } catch (error) {
    showBanner(error.message, true);
  }
});

document.getElementById("searchForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const q = document.getElementById("searchInput").value.trim();
  if (!q) {
    await loadHome();
    return;
  }
  try {
    const payload = await api(`/api/search?q=${encodeURIComponent(q)}`);
    renderVideoGrid(els.trendingGrid, payload.videos || []);
    renderVideoGrid(els.latestGrid, []);
    setView("home");
  } catch (error) {
    showBanner(error.message, true);
  }
});

document.getElementById("uploadForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);

  try {
    await api("/api/videos/upload", {
      method: "POST",
      body: formData,
    });
    form.reset();
    await loadEverything();
    showBanner("Video uploaded successfully.");
    setView("home");
  } catch (error) {
    showBanner(error.message, true);
  }
});

document.getElementById("channelForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const payload = {
    name: form.name.value,
    description: form.description.value,
  };
  try {
    await api("/api/channels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    form.reset();
    await loadChannels();
    showBanner("Channel created.");
  } catch (error) {
    showBanner(error.message, true);
  }
});

document.getElementById("likeBtn").addEventListener("click", async () => {
  if (!state.currentVideoId) return;
  try {
    await api(`/api/videos/${state.currentVideoId}/reaction`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reaction: "like" }),
    });
    await openVideo(state.currentVideoId);
  } catch (error) {
    showBanner(error.message, true);
  }
});

document.getElementById("dislikeBtn").addEventListener("click", async () => {
  if (!state.currentVideoId) return;
  try {
    await api(`/api/videos/${state.currentVideoId}/reaction`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reaction: "dislike" }),
    });
    await openVideo(state.currentVideoId);
  } catch (error) {
    showBanner(error.message, true);
  }
});

document.getElementById("commentForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!state.currentVideoId) return;

  const author = document.getElementById("commentAuthor").value;
  const text = document.getElementById("commentText").value;

  try {
    await api(`/api/videos/${state.currentVideoId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ author, text }),
    });
    document.getElementById("commentText").value = "";
    await openVideo(state.currentVideoId);
  } catch (error) {
    showBanner(error.message, true);
  }
});

document.getElementById("adminLoginBtn").addEventListener("click", async () => {
  const pin = document.getElementById("adminPin").value;
  try {
    const data = await api("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin }),
    });
    state.adminToken = data.token;
    localStorage.setItem("adminToken", data.token);
    showBanner("Admin mode unlocked.");
    await loadAdminData();
  } catch (error) {
    showBanner(error.message, true);
  }
});

document.getElementById("adForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);

  try {
    await api("/api/admin/ads", {
      method: "POST",
      body: formData,
    });
    form.reset();
    await loadAdminData();
    showBanner("Ad created.");
  } catch (error) {
    showBanner(error.message, true);
  }
});

document.getElementById("assignVideoAdForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await api("/api/admin/ads/assign/video", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        videoId: els.assignVideoSelect.value,
        adId: els.assignVideoAdSelect.value,
        position: document.getElementById("assignVideoPosition").value,
      }),
    });
    await loadAdminData();
    showBanner("Ad assigned to video.");
  } catch (error) {
    showBanner(error.message, true);
  }
});

document.getElementById("assignChannelAdForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await api("/api/admin/ads/assign/channel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        channelId: els.assignChannelSelect.value,
        adId: els.assignChannelAdSelect.value,
        position: document.getElementById("assignChannelPosition").value,
      }),
    });
    await loadAdminData();
    showBanner("Ad assigned to channel.");
  } catch (error) {
    showBanner(error.message, true);
  }
});

(async function init() {
  try {
    await loadEverything();
    if (state.adminToken) {
      await loadAdminData();
    }
    showBanner("Platform loaded.");
  } catch (error) {
    showBanner(error.message, true);
  }
})();
