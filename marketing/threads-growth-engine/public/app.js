"use strict";
const screens = [
  ["overview", "◫", "Overview"],
  ["calendar", "▦", "Calendar"],
  ["studio", "✧", "Studio"],
  ["visuals", "◧", "Visual review"],
  ["analytics", "↗", "Analytics"],
  ["audience", "◎", "Audience"],
  ["strategy", "⌘", "Strategy"],
  ["settings", "⚙", "Settings"],
  ["exchange", "⇄", "Exchange"],
  ["lab", "✦", "AI Growth Lab"],
];
const mediaCache = new Map();
let launchDate = new Date(Date.now() + 86400000).toISOString().slice(0, 10),
  launchVolume = 3,
  launchPreview = null;
let token = "",
  state = null,
  loadError = "",
  busy = false,
  selected = null,
  category = "all",
  query = "";
const utf8 = (text) => new TextEncoder().encode(text).length;
const $ = (s) => document.querySelector(s),
  esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
const parse = (v, f = {}) => {
  if (typeof v === "object" && v !== null) return v;
  try {
    return JSON.parse(v) || f;
  } catch {
    return f;
  }
};
const identity = () =>
  state?.connection ||
  (!Array.isArray(state?.account) ? state?.account : null) ||
  {};
const accountMetrics = () => {
  const a = Array.isArray(state?.account) ? state.account[0] : state?.account;
  return parse(a?.metrics_json, a || {});
};
const posts = () => state?.posts || [],
  screen = () =>
    screens.some((s) => s[0] === location.hash.slice(1))
      ? location.hash.slice(1)
      : "overview";
const fmt = (v, options = {}) =>
  v
    ? new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        month: "short",
        day: "numeric",
        ...options,
      }).format(new Date(v))
    : "Unscheduled";
const time = (v) =>
  fmt(v, {
    month: undefined,
    day: undefined,
    hour: "numeric",
    minute: "2-digit",
  });
const dateKey = (v) =>
  v
    ? new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/New_York",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date(v))
    : "Unscheduled";
const metric = (v) =>
  typeof v === "number"
    ? v
    : (v?.data?.[0]?.values?.[0]?.value ??
      v?.data?.[0]?.total_value?.value ??
      null);
const number = (v) => (typeof v === "number" ? v.toLocaleString("en-US") : "—");
function notify(message) {
  $("#toast").textContent = message;
  $("#toast").hidden = false;
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => ($("#toast").hidden = true), 5000);
}
async function api(path, method = "GET", body) {
  if (!token) throw Error("Connect your workspace to continue.");
  const response = await fetch(path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Error(data.error || `Request failed (${response.status}).`);
  return data;
}
async function fillRevisions(posts) {
  await Promise.all(
    posts.map(async (p) => {
      if (p.revision) return;
      const data = new TextEncoder().encode(
        JSON.stringify([
          p.text,
          p.media_json,
          p.scheduled_at,
          p.campaign_link,
          p.account_id ?? null,
        ]),
      );
      p.revision = Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
      )
        .map((v) => v.toString(16).padStart(2, "0"))
        .join("");
    }),
  );
  return posts;
}
async function refresh() {
  busy = true;
  render();
  try {
    launchPreview = null;
    const sessionToken = token;
    const nextState = await api("/api/state");
    const pagination = nextState.postPagination;
    const generation = pagination?.generation;
    if (
      pagination &&
      (!Number.isInteger(generation) ||
        generation !== nextState.accountContext?.generation)
    )
      throw Error("Account context changed. Refresh the workspace.");
    const loaded = new Map((nextState.posts || []).map((p) => [p.id, p]));
    let nextOffset = pagination?.nextOffset ?? null;
    // Initial state is page one. At most seven further requests initially load120; older history has an explicit continuation.
    for (let page = 1; pagination && nextOffset !== null && page < 8; page++) {
      if (!Number.isInteger(nextOffset) || nextOffset < 0)
        throw Error("Invalid post pagination. Refresh the workspace.");
      const result = await api(
        "/api/posts/page?offset=" + nextOffset + "&generation=" + generation,
      );
      if (result.generation !== generation || !Array.isArray(result.posts))
        throw Error(
          "Account context changed while loading posts. Refresh the workspace.",
        );
      for (const post of result.posts) loaded.set(post.id, post);
      nextOffset = result.nextOffset ?? null;
    }
    if (token !== sessionToken) return;
    nextState.posts = await fillRevisions([...loaded.values()].slice(0, 120));
    if (token !== sessionToken) return;
    if (pagination)
      nextState.postPagination = {
        ...pagination,
        nextOffset,
        loaded: nextState.posts.length,
        capped: nextOffset !== null,
      };
    nextState.visualReview = await api("/api/visual-review").catch(() => null);
    state = nextState;
    loadError = "";
    $("#connect").textContent = "Disconnect";
    $("#sync-label").textContent =
      `Updated ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  } catch (e) {
    loadError = e.message;
  } finally {
    busy = false;
    render();
  }
}
async function mutate(path, method, body, message) {
  if (busy) return;
  busy = true;
  render();
  try {
    await api(path, method, body);
    await refresh();
    notify(message);
  } catch (e) {
    notify(e.message);
  } finally {
    busy = false;
    render();
  }
}
function badge(status) {
  return `<span class="badge ${esc(status)}">${esc(status || "draft")}</span>`;
}
function empty(
  title,
  description = "Connect your workspace to load live data.",
) {
  return `<div class="empty"><div class="empty-icon">◌</div><h3>${esc(title)}</h3>${esc(description)}</div>`;
}
function card(title, subtitle, body, extra = "") {
  return `<section class="card"><div class="card-title"><div><h2>${title}</h2>${subtitle ? `<small>${subtitle}</small>` : ""}</div>${extra}</div>${body}</section>`;
}
function heading(title, sub, actions = "") {
  return `<div class="page-heading"><div><div class="eyebrow">THREADS GROWTH ENGINE</div><h1>${title}</h1><p class="subtitle">${sub}</p></div><div class="row">${actions}</div></div>`;
}
function button(text, action, primary = false) {
  return `<button type="button" class="button ${primary ? "primary" : ""}" data-action="${action}" ${busy ? "disabled" : ""}>${text}</button>`;
}
function stats(items) {
  return `<div class="stats">${items.map(([label, value, note]) => `<div class="card stat"><div class="stat-label">${label}<span>↗</span></div><div class="stat-value">${value}</div><div class="stat-note">${note}</div></div>`).join("")}</div>`;
}
function postRow(p) {
  return `<div class="post-row"><div class="post-time">${esc(fmt(p.scheduled_at))}<br>${esc(time(p.scheduled_at))}</div><div class="copy"><div class="meta">${badge(p.status)}<span>${esc(p.category)}</span></div><p>${esc(p.text)}</p><div class="meta">${p.campaign_link ? "↗ App Store link" : ""}${parse(p.media_json, []).length ? " · Image attached" : ""}</div></div><button class="button" data-post="${esc(p.id)}">Review</button></div>`;
}
function hasPostTotals() {
  const totals = state?.postTotals;
  return (
    totals !== null &&
    typeof totals === "object" &&
    !Array.isArray(totals) &&
    Object.values(totals).every(
      (value) => Number.isSafeInteger(value) && value >= 0,
    )
  );
}
function postCount(statuses) {
  if (!state) return null;
  return hasPostTotals()
    ? statuses.reduce((sum, status) => sum + (state.postTotals[status] ?? 0), 0)
    : posts().filter((post) => statuses.includes(post.status)).length;
}
function postCountLabel(label) {
  return state && !hasPostTotals() ? `${label} (loaded)` : label;
}
function overview() {
  const next = posts()
    .filter((p) => !["published", "cancelled", "failed"].includes(p.status))
    .sort((a, b) =>
      String(a.scheduled_at).localeCompare(String(b.scheduled_at)),
    )
    .slice(0, 3);
  const account = identity(),
    metrics = accountMetrics();
  return (
    heading(
      "A little more intentional.",
      "Your content, conversations, and next move. All in one place.",
      button(busy ? "Refreshing…" : "↻ Refresh", "refresh") +
        `<a class="button primary" href="#studio">Open studio ↗</a>`,
    ) +
    (!token
      ? `<div class="notice">Your private editorial workspace is ready. Connect with your admin token to see drafts and account data.</div>`
      : "") +
    stats([
      [
        postCountLabel("Published posts"),
        number(postCount(["published"])),
        "From this workspace",
      ],
      [
        postCountLabel("Queued posts"),
        number(postCount(["approved", "processing", "scheduled"])),
        "Approved and preparing",
      ],
      [
        postCountLabel("Drafts to review"),
        number(postCount(["draft"])),
        "Your editorial attention",
      ],
      [
        "Followers",
        number(metric(metrics.followers_count ?? metrics.followers)),
        "Threads account data",
      ],
    ]) +
    `<div class="columns">${card("Publishing pulse", "A clear picture, when real numbers arrive.", state?.snapshots?.length ? trendChart(state.snapshots) : `<div class="chart-empty">${empty("Your next chapter starts here", state ? "No 24-hour or 72-hour post observations collected yet. Measurements appear after collection at those windows." : "Post measurements will appear after you connect.")}</div>`, `<a class="mini-link" href="#analytics">View analytics ↗</a>`)}${card("Workspace health", "The things that keep your engine moving.", `<div class="card-body"><div class="health-row"><span>Publishing mode</span><span class="badge">${state?.health?.mode === "LIVE" ? "Live server gate" : "Review only"}</span></div><div class="health-row"><span>Threads connection</span><span>${esc(account.username ? "@" + account.username : "Not connected")}</span></div><div class="health-row"><span>Automation</span><span>${state?.settings?.pause === false ? "Unpaused" : "Paused"}</span></div><div class="health-row"><span>Schedule timezone</span><span>US Eastern</span></div><div class="callout"><h3>Approval follows your scope.</h3><p>${state?.health?.autonomousPolicy ? "An owner-scoped automatic approval policy is active. Runtime health shows its allowed categories and daily limit. Other drafts need manual approval." : "Review every draft, check every image, and approve with intention. Live activation is a separate owner step."}</p></div></div>`)}</div><div class="columns">${card("Up next", "A look at your editorial queue.", next.length ? next.map(postRow).join("") : empty("Nothing in the queue yet", state ? "Import a reviewed draft package or load the prepared calendar." : "Connect to see your upcoming posts."), `<a class="mini-link" href="#calendar">Full calendar ↗</a>`)}${card("The content balance", "Useful first. Promotional by design, not by default.", contentMix())}</div>`
  );
}
function contentMix() {
  if (!posts().length) return empty("Your mix will appear here");
  const counts = {};
  posts().forEach((p) => (counts[p.category] = (counts[p.category] || 0) + 1));
  return `<div class="card-body bars">${Object.entries(counts)
    .map(
      ([k, v]) =>
        `<div><div class="bar-label"><span>${esc(k)}</span><span>${v} posts · ${Math.round((v / posts().length) * 100)}%</span></div><div class="bar"><span style="width:${(v / posts().length) * 100}%"></span></div></div>`,
    )
    .join("")}</div>`;
}
function filtered() {
  return posts()
    .filter(
      (p) =>
        (category === "all" || p.category === category) &&
        (!query ||
          `${p.text} ${p.topic}`.toLowerCase().includes(query.toLowerCase())),
    )
    .sort((a, b) =>
      String(a.scheduled_at).localeCompare(String(b.scheduled_at)),
    );
}
function calendar() {
  const groups = {};
  filtered().forEach((p) => (groups[dateKey(p.scheduled_at)] ??= []).push(p));
  return (
    heading(
      "Make room for good content.",
      "Your publishing rhythm, in America/New_York. Review before anything goes live.",
      button("⇄ Import draft package", "generate", true),
    ) +
    visualPulse() +
    `<div class="toolbar"><input id="search" aria-label="Search posts" placeholder="Search drafts, topics, or a good idea…" value="${esc(query)}"><select id="category" aria-label="Filter category"><option value="all">All categories</option>${[...new Set(posts().map((p) => p.category))].map((c) => `<option ${category === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select><span class="badge">${filtered().length} posts</span></div>` +
    (Object.keys(groups).length
      ? Object.values(groups)
          .map(
            (list) =>
              `<section class="calendar-day"><div class="day-label"><strong>${esc(fmt(list[0].scheduled_at, { weekday: "long" }))}</strong><span>${list.length} posts · Eastern Time</span></div><div class="calendar-grid">${list.map((p) => `<article class="card post-tile" data-post="${esc(p.id)}" tabindex="0" role="button" aria-label="Review ${esc(p.topic || "post")}"><div class="meta">${badge(p.status)}<span>${esc(time(p.scheduled_at))}</span></div><p>${esc(p.text)}</p>${media(p, true)}<div class="meta">${esc(p.category)}${p.campaign_link ? " · ↗ App Store" : ""}</div></article>`).join("")}</div></section>`,
          )
          .join("")
      : card(
          "Editorial calendar",
          "",
          empty(
            "No drafts to show",
            state
              ? "Try another search or import a draft package."
              : "Connect your workspace to load the editorial calendar.",
          ),
        ))
  );
}
function media(p, small = false) {
  const assets = parse(p.media_json, []);
  return assets
    .map((a) =>
      a.mime === "video/mp4"
        ? `<video data-media="${esc(a.key)}" ${a.poster ? `data-poster="${esc(a.poster)}"` : ""} controls preload="none" aria-label="${esc(a.alt)}"></video>`
        : `<img data-media="${esc(String(a.key).replace(/^media\//, ""))}" alt="${esc(a.alt || "Post artwork")}" loading="lazy">`,
    )
    .join("");
}
function studio() {
  const p =
    posts().find((p) => p.id === selected) ||
    posts()
      .filter((p) => p.status === "draft")
      .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))[0] ||
    posts()[0];
  if (p) selected = p.id;
  const q = p ? parse(p.quality_json) : {};
  return (
    heading(
      "A thoughtful post starts here.",
      "Edit, preview, and give every detail a final look.",
      button("⇄ Import drafts", "generate"),
    ) +
    (!p
      ? card(
          "Your studio",
          "",
          empty(
            "A blank page with potential",
            state
              ? "Import a draft package in Exchange to get started."
              : "Connect your workspace to review drafts.",
          ),
        )
      : `<div class="editor-layout"><section class="card post-select">${posts()
          .map(
            (item) =>
              `<button class="post-choice ${item.id === p.id ? "selected" : ""}" data-post="${esc(item.id)}"><small>${esc(fmt(item.scheduled_at))} · ${esc(item.category)} · ${esc(item.status)}</small>${esc(item.text.slice(0, 105))}${item.text.length > 105 ? "…" : ""}</button>`,
          )
          .join(
            "",
          )}</section><section class="card"><div class="card-title"><div><h2>Draft workspace</h2><small>${esc(p.topic || p.category)} · ${esc(p.style || "Original draft")}</small></div>${badge(p.status)}</div><div class="card-body"><form id="editor"><label>Post copy<textarea id="post-text" maxlength="500" required ${["published", "publishing"].includes(p.status) ? "disabled" : ""}>${esc(p.text)}</textarea></label><div class="row"><span class="inline-feedback" id="char-count">${utf8(p.text)}/500 UTF-8 bytes</span><span class="inline-feedback">Edits clear previous approval</span></div>${alternativePicker(q)}<label>Publish time <span class="inline-feedback">Input: ${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)}. Calendar: America/New_York (ET).</span><input type="datetime-local" id="scheduled-at" value="${localInput(p.scheduled_at)}" ${["published", "publishing"].includes(p.status) ? "disabled" : ""}></label><p class="inline-feedback" id="schedule-label">${scheduleLabel(p.scheduled_at)}</p>${mediaPicker(p)}<div class="checks">${Object.entries(
          q,
        )
          .filter(([k]) => k !== "alternatives")
          .map(
            ([k, v]) =>
              `<span class="badge">${esc(k)}: ${esc(typeof v === "object" ? JSON.stringify(v) : v)}</span>`,
          )
          .join(
            "",
          )}</div><div class="row"><button class="button" ${busy || ["published", "publishing"].includes(p.status) ? "disabled" : ""}>Save changes</button>${button("Approve draft", "approve", true)}${button("Cancel post", "cancel")}</div></form><div class="preview"><div class="preview-head"><span class="avatar">v</span><div><strong>Veil</strong><small>Threads preview · ${esc(p.category)}</small></div></div><p id="preview-text">${esc(p.text)}</p><div id="preview-media">${media(p)}</div></div><p class="muted">Approval is tied to this exact copy and media. Check the image and the schedule before approving.</p></div></section></div>`)
  );
}
async function loadHistory() {
  const previous = state,
    sessionToken = token;
  const offset = previous?.postPagination?.nextOffset;
  if (busy || !sessionToken || !Number.isInteger(offset)) return;
  busy = true;
  render();
  try {
    const generation = previous.accountContext.generation;
    const result = await api(
      "/api/posts/page?offset=" + offset + "&generation=" + generation,
    );
    if (result.generation !== generation || !Array.isArray(result.posts))
      throw Error("Account context changed. Refresh the workspace.");
    const loaded = new Map(previous.posts.map((p) => [p.id, p]));
    for (const post of result.posts) loaded.set(post.id, post);
    const posts = await fillRevisions([...loaded.values()]);
    if (token !== sessionToken || state !== previous) return;
    state = {
      ...previous,
      posts,
      postPagination: {
        ...previous.postPagination,
        nextOffset: result.nextOffset,
        loaded: posts.length,
        capped: result.nextOffset !== null,
      },
    };
  } catch (e) {
    notify(e.message);
  } finally {
    busy = false;
    render();
  }
}
async function hydrateMedia() {
  const images = [
    ...document.querySelectorAll("img[data-media], video[data-media]"),
  ];
  await Promise.all(
    images.map(async (img) => {
      const key = img.dataset.media;
      try {
        if (!token) return;
        if (!mediaCache.has(key)) {
          const task = fetch(
            "/media/" + key.split("/").map(encodeURIComponent).join("/"),
            {
              headers: { Authorization: "Bearer " + token },
            },
          )
            .then(async (r) => {
              if (!r.ok) throw Error("Artwork unavailable");
              const blob = await r.blob();
              return URL.createObjectURL(blob);
            })
            .catch((e) => {
              mediaCache.delete(key);
              throw e;
            });
          mediaCache.set(key, task);
        }
        const url = await mediaCache.get(key);
        if (!token) {
          URL.revokeObjectURL(url);
          return;
        }
        if (img.isConnected) img.src = url;
        if (img.tagName === "VIDEO" && img.dataset.poster) {
          const posterKey = img.dataset.poster;
          if (!mediaCache.has(posterKey))
            mediaCache.set(
              posterKey,
              fetch(
                "/media/" +
                  posterKey.split("/").map(encodeURIComponent).join("/"),
                { headers: { Authorization: "Bearer " + token } },
              )
                .then(async (r) => {
                  if (!r.ok) throw Error("Poster unavailable");
                  return URL.createObjectURL(await r.blob());
                })
                .catch((e) => {
                  mediaCache.delete(posterKey);
                  throw e;
                }),
            );
          const poster = await mediaCache.get(posterKey);
          if (img.isConnected && token) img.poster = poster;
        }
      } catch {
        if (img.isConnected) {
          img.alt += " (Preview unavailable)";
          img.removeAttribute("data-media");
        }
      }
    }),
  );
}
function localInput(v) {
  if (!v) return "";
  const d = new Date(v);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
function metricsTable(rows) {
  if (!rows.length)
    return empty(
      "No snapshots yet",
      "Metrics are recorded after a successful sync.",
    );
  return `<div class="table-wrap"><table><thead><tr><th>Post</th><th>Window</th><th>Observed (UTC)</th><th>Views</th><th>Likes</th><th>Replies</th></tr></thead><tbody>${[
    ...rows,
  ]
    .sort((a, b) => String(b.observed_at).localeCompare(String(a.observed_at)))
    .slice(0, 30)
    .map((r) => {
      const m = parse(r.metrics_json, r);
      return `<tr><td>${esc(r.post_id || "—")}</td><td>${number(r.window_hours)}h</td><td>${esc(r.observed_at || "—")}</td><td>${number(m.views ?? m.impressions)}</td><td>${number(m.likes)}</td><td>${number(m.replies)}</td></tr>`;
    })
    .join("")}</tbody></table></div>`;
}
function trendChart(rows) {
  const latest = new Map();
  for (const r of rows) {
    const m = parse(r.metrics_json, r);
    if (
      ![24, 72].includes(Number(r.window_hours)) ||
      typeof m.views !== "number" ||
      !Number.isFinite(m.views) ||
      m.views < 0
    )
      continue;
    const key = r.post_id + ":" + r.window_hours;
    const old = latest.get(key);
    if (!old || String(r.observed_at) > String(old.observed_at))
      latest.set(key, { ...r, views: m.views });
  }
  const points = [...latest.values()]
    .map((r) => {
      const p = posts().find((p) => p.id === r.post_id);
      return {
        ...r,
        at: Date.parse(p?.published_at || p?.scheduled_at || r.observed_at),
      };
    })
    .filter((r) => Number.isFinite(r.at))
    .sort((a, b) => a.at - b.at);
  if (!points.length)
    return empty(
      "No comparable view observations yet",
      "The chart needs real per-post view snapshots at 24 or 72 hours.",
    );
  const low = Math.min(...points.map((r) => r.at)),
    high = Math.max(...points.map((r) => r.at)),
    max = Math.max(1, ...points.map((r) => r.views));
  const x = (r) => 58 + ((r.at - low) / Math.max(1, high - low)) * 670,
    y = (r) => 214 - (r.views / max) * 166;
  const grid = [0, 0.5, 1]
    .map(
      (f) =>
        `<line x1="58" y1="${214 - f * 166}" x2="728" y2="${214 - f * 166}" stroke="#e7ede5"/><text x="45" y="${218 - f * 166}" text-anchor="end" font-size="11" fill="#74807d">${esc(number(Math.round(max * f)))}</text>`,
    )
    .join("");
  return `<div class="card-body"><div class="chart-legend"><span><i class="series-24"></i>24 hours after publish</span><span><i class="series-72"></i>72 hours after publish</span></div><svg class="trend-chart" role="img" viewBox="0 0 780 260" aria-labelledby="trend-title trend-desc"><title id="trend-title">Views per post by publication date</title><desc id="trend-desc">Each point is one post's cumulative views observed at 24 or 72 hours. The series are compared separately and never added together.</desc>${grid}${[
    24, 72,
  ]
    .map((window) => {
      const series = points.filter((r) => Number(r.window_hours) === window),
        color = window === 24 ? "#256551" : "#a78d55";
      return `<polyline points="${series.map((r) => `${x(r)},${y(r)}`).join(" ")}" fill="none" stroke="${color}" stroke-width="2"/>${series.map((r) => `<circle cx="${x(r)}" cy="${y(r)}" r="4" fill="${color}" tabindex="0"><title>${esc(r.post_id)} · ${window}h · ${number(r.views)} views · observed ${esc(r.observed_at)} UTC</title></circle>`).join("")}`;
    })
    .join(
      "",
    )}<text x="58" y="247" font-size="11" fill="#74807d">${esc(fmt(new Date(low).toISOString()))} ET</text><text x="728" y="247" text-anchor="end" font-size="11" fill="#74807d">${esc(fmt(new Date(high).toISOString()))} ET</text></svg><p class="muted">Publication date on the x-axis · views on the y-axis. Hover or focus a point for the post, maturity window, and UTC observation time.</p></div>`;
}
function analytics() {
  return (
    heading(
      "Learn what resonates.",
      "Actual account signals. No estimated lifts or invented attribution.",
      button("↻ Run scheduler", "tick"),
    ) +
    stats([
      [
        "Snapshots",
        state ? number(state.snapshots?.length || 0) : "—",
        "Recorded post observations",
      ],
      [
        postCountLabel("Published"),
        number(postCount(["published"])),
        "Confirmed remote publications",
      ],
      [
        "Reports",
        state ? number(state.reports?.length || 0) : "—",
        "Saved performance reports",
      ],
      [
        "Verified downloads",
        number(acquisitionSummary().value),
        esc(acquisitionSummary().note),
      ],
    ]) +
    mediaComparison() +
    card(
      "Post view history",
      "Separate 24-hour and 72-hour observations per post; never summed.",
      trendChart(state?.snapshots || []),
    ) +
    card(
      "Post snapshots",
      "Per-post cumulative values at each observation window. These are not additive.",
      metricsTable(state?.snapshots || []),
    ) +
    `<div class="callout"><h3>Clicks aren’t installs.</h3><p>Threads engagement and App Store downloads are different measurements. Acquisition stays unverified until a supported source supplies attribution.</p></div>` +
    acquisitionBody() +
    card(
      "Latest report",
      "Computed from available evidence.",
      state?.reports?.length
        ? `<div class="card-body">${reportBody(state.reports[0])}</div>`
        : empty(
            "No report generated yet",
            "The scheduler records reports from available account data.",
          ),
      button("View latest report", "report"),
    )
  );
}
function audience() {
  const replies = state?.replies || [];
  return (
    heading(
      "Good growth is a conversation.",
      "Listen first. Keep replies useful, specific, and human.",
      button("↻ Run scheduler", "tick"),
    ) +
    stats([
      [
        "Conversations",
        state ? number(replies.length) : "—",
        "Replies available for review",
      ],
      [
        "Awaiting review",
        state
          ? number(
              replies.filter(
                (r) =>
                  ![
                    "approved",
                    "approved_for_manual_response",
                    "published",
                  ].includes(r.status),
              ).length,
            )
          : "—",
        "Suggested responses need approval",
      ],
      [
        "Account",
        identity().username ? "@" + esc(identity().username) : "—",
        "Connected Threads profile",
      ],
      ["Audience insights", "—", "Available when supplied by Threads"],
    ]) +
    card(
      "Conversation inbox",
      "Approval prepares a response for manual posting. Never auto-reply.",
      replies.length
        ? replies
            .map(
              (r) =>
                `<div class="post-row"><div class="copy"><div class="meta">${esc(r.username || r.author || "Threads conversation")} ${badge(r.status)}</div><p>${esc(r.text || r.reply_text || "")}</p><label>Suggested response<textarea data-reply-text="${esc(r.id)}" style="min-height:90px">${esc(r.suggestion || r.suggestion_text || r.suggested_text || "")}</textarea></label><div class="row"><button class="button" data-reply="${esc(r.id)}" data-reply-action="suggest">Suggest reply</button><button class="button primary" data-reply="${esc(r.id)}" data-reply-action="approve">Approve response</button></div></div></div>`,
            )
            .join("")
        : empty(
            "A little quiet for now",
            "Sync Threads to load available conversations.",
          ),
    )
  );
}
function strategy() {
  return (
    heading(
      "Be useful. Be unmistakably Veil.",
      "An editorial system built around the moments before we share.",
    ) +
    `<div class="columns">${card("The editorial compass", "Every post should earn its place in the feed.", `<div class="card-body"><ol class="strategy-list"><li><b>01</b><div><h3>Start with a recognizable moment</h3><p>A running club photo. A marketplace listing. A screenshot sent too quickly.</p></div></li><li><b>02</b><div><h3>Give one useful thing</h3><p>A small check, a practical habit, or a perspective worth keeping.</p></div></li><li><b>03</b><div><h3>Make privacy feel possible</h3><p>Warm, specific, and honest about limits. Avoid fear and absolute promises.</p></div></li><li><b>04</b><div><h3>Invite a real conversation</h3><p>Ask a question people can answer from their own experience.</p></div></li></ol></div>`)}${card("Content pillars", "The actual mix in your current calendar.", contentMix())}</div>` +
    card(
      "Active strategy",
      "Server-owned strategy and constraints.",
      state?.strategy
        ? `<div class="card-body">${strategyBody()}</div>`
        : empty(
            "Strategy is waiting to connect",
            "The server’s current strategy appears here once connected.",
          ),
    )
  );
}
function score(v) {
  return typeof v === "number" && Number.isFinite(v)
    ? (v * 100).toFixed(2) + "%"
    : "—";
}
function rankingTables(r) {
  return `<p class="muted" style="margin:20px 0">Score is smoothed weighted engagement per view, capped by the server model. It is an engagement proxy, not acquisition.</p><div class="report-rankings">${[
    ["Highest scores", r.winners],
    ["Lowest scores", r.losers],
  ]
    .map(
      ([label, rows]) =>
        `<section><h3>${label}</h3>${rows?.length ? `<div class="table-wrap"><table><thead><tr><th>Post / topic</th><th>Score</th></tr></thead><tbody>${rows.map((p) => `<tr><td class="wrap-cell">${esc(p.topic || p.post_id || p.id)}<small>${esc(p.text || "")}</small></td><td>${score(p.score)}</td></tr>`).join("")}</tbody></table></div>` : '<p class="muted">No scored observations yet.</p>'}</section>`,
    )
    .join("")}</div>`;
}
function dimensionTables(dimensions = {}) {
  return `<div class="dimension-grid">${[
    "topic",
    "category",
    "style",
    "hook",
    "media",
    "link",
    "hour",
    "weekday",
    "length",
  ]
    .map((name) => {
      const rows = Object.entries(dimensions[name] || {}).sort(
        (a, b) =>
          b[1].sum / Math.max(1, b[1].n) - a[1].sum / Math.max(1, a[1].n),
      );
      return `<details class="dimension-table"><summary>${esc(name)} <span>${rows.length} groups</span></summary>${rows.length ? `<div class="table-wrap"><table><thead><tr><th>Group${name === "hour" ? " (ET)" : ""}</th><th>Posts</th><th>Mean score</th></tr></thead><tbody>${rows.map(([key, v]) => `<tr><td class="wrap-cell">${esc(key)}</td><td>${number(v.n)}</td><td>${score(v.n ? v.sum / v.n : null)}</td></tr>`).join("")}</tbody></table></div>` : '<p class="muted">No mature observations for this dimension.</p>'}</details>`;
    })
    .join("")}</div>`;
}
function acquisitionSummary() {
  const eligible = (Array.isArray(state?.acquisition) ? state.acquisition : [])
    .filter(
      (r) =>
        r.metric === "downloads" &&
        !r.suppressed &&
        Number.isSafeInteger(r.value) &&
        r.value >= 0 &&
        /^\d{4}-\d{2}-\d{2}$/.test(r.start_date) &&
        /^\d{4}-\d{2}-\d{2}$/.test(r.end_date) &&
        r.start_date <= r.end_date &&
        typeof r.source === "string",
    )
    .sort(
      (a, b) =>
        b.end_date.localeCompare(a.end_date) ||
        b.start_date.localeCompare(a.start_date) ||
        String(b.reported_at).localeCompare(String(a.reported_at)),
    );
  if (!eligible.length)
    return { value: null, note: "No unsuppressed download evidence supplied" };
  const selected = eligible[0];
  const group = eligible.filter(
    (r) =>
      r.start_date === selected.start_date &&
      r.end_date === selected.end_date &&
      r.source === selected.source,
  );
  const campaigns = new Map();
  for (const r of group)
    if (!campaigns.has(r.campaign)) campaigns.set(r.campaign, r);
  return {
    value: [...campaigns.values()].reduce((sum, r) => sum + r.value, 0),
    note: `${selected.start_date}–${selected.end_date} · ${selected.source} · ${campaigns.size} campaign(s); one exact reporting period`,
  };
}
function scheduleLabel(value) {
  if (!value || !Number.isFinite(Date.parse(value)))
    return "Choose a valid publish time.";
  return (
    esc(
      new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value)),
    ) +
    " ET · " +
    esc(new Date(value).toISOString()) +
    " UTC"
  );
}
function mediaRegistry(p) {
  const registry = new Map();
  for (const a of [
    ...parse(p.media_json, []),
    ...(Array.isArray(state?.media) ? state.media : []),
  ])
    if (a.approved === true || a.approved === 1)
      registry.set(a.key, { ...a, approved: true });
  return [...registry.values()];
}
function chosenMedia(p) {
  const fields = [...document.querySelectorAll("[data-media-choice]")];
  if (!fields.length) return parse(p.media_json, []);
  const checked = new Set(
    fields.filter((x) => x.checked).map((x) => x.dataset.mediaChoice),
  );
  const registry = mediaRegistry(p);
  const previous = parse(p.media_json, [])
    .filter((x) => checked.has(x.key))
    .map((x) => x.key);
  const keys = [
    ...previous,
    ...[...checked].filter((key) => !previous.includes(key)),
  ];
  return keys.map((key) => registry.find((a) => a.key === key)).filter(Boolean);
}
function mediaChanged(p) {
  const revision = (items) =>
    JSON.stringify(items.map((a) => [a.key, a.sha256]));
  return revision(chosenMedia(p)) !== revision(parse(p.media_json, []));
}
const mediaLimit = () => state?.freeTier?.limits?.maxCarousel ?? 20;
function mediaPicker(p) {
  const registry = mediaRegistry(p),
    chosen = new Set(parse(p.media_json, []).map((a) => a.key));
  return `<fieldset class="media-picker"><legend>Approved artwork <span class="inline-feedback">Up to ${mediaLimit()} images; selection changes require saving.</span></legend>${registry.length ? `<div class="media-options">${registry.map((a) => `<label class="media-option"><input type="checkbox" data-media-choice="${esc(a.key)}" ${chosen.has(a.key) ? "checked" : ""} ${["published", "publishing"].includes(p.status) ? "disabled" : ""}><span><strong>${esc(a.key)}</strong><small>${esc(a.alt)}</small></span></label>`).join("")}</div>` : '<p class="muted">No approved media registered. You can save a text-only post.</p>'}<p class="inline-feedback" id="media-count">${chosen.size}/${mediaLimit()} images selected</p></fieldset>`;
}
function alternativePicker(q) {
  const alternatives = Array.isArray(q.alternatives) ? q.alternatives : [];
  if (!alternatives.length) return "";
  return `<label>Alternative hooks / copy<select id="alternative-copy"><option value="">Choose a saved candidate…</option>${alternatives.map((a, i) => `<option value="${i}">${esc(a.hook || a.text?.slice(0, 95) || "Candidate " + (i + 1))}</option>`).join("")}</select></label><p class="muted" id="alternative-details">Choosing a candidate replaces only the unsaved copy. Review and save before approval.</p>`;
}
function reportBody(row) {
  const r = parse(row.body_json, row);
  return `<div class="eyebrow">${esc(r.period || "Latest evidence")}</div><div class="health-row"><span>Mature post observations</span><strong>${number(r.maturePosts)}</strong></div><p class="muted" style="margin:16px 0">${esc(r.recommendations || "No recommendations recorded.")}</p><div class="callout"><h3>Strategy decision</h3><p>${esc(r.strategy?.explanation || "No strategy change recorded.")}</p></div>${(r.experiments || []).map((x) => `<div class="health-row"><div><h3>${esc(x.hypothesis)}</h3><p class="muted">${esc(x.method)}</p></div>${badge(x.status)}</div>`).join("")}${rankingTables(r)}${dimensionTables(r.dimensions)}<p class="muted" style="margin-top:16px">${esc(r.acquisition || "Acquisition is not inferred from engagement.")}</p>`;
}
function strategyBody() {
  const history = Array.isArray(state?.strategy) ? state.strategy : [];
  if (!history.length)
    return `<p class="muted">No learning decisions yet. The initial mix stays in place until mature observations support a change.</p>`;
  return history
    .map(
      (r) =>
        `<div class="health-row"><div><div class="eyebrow">${esc(fmt(r.at))}</div><h3>${esc(r.explanation)}</h3><div class="checks">${Object.entries(
          parse(r.mix_json),
        )
          .map(
            ([k, v]) =>
              `<span class="badge">${esc(k)} ${typeof v === "number" ? Math.round(v * 100) : "—"}%</span>`,
          )
          .join("")}</div></div></div>`,
    )
    .join("");
}
function usageBody() {
  const f = state?.freeTier;
  if (!f)
    return '<p class="muted">Connect the workspace to see measured free-tier usage.</p>';
  const limits = f.limits || {},
    usage = Array.isArray(f.usage) ? f.usage : [];
  return `<div class="health-row"><span>Operating mode</span><strong>${esc(f.mode || "ZERO_COST")}</strong></div><div class="health-row"><span>Scheduler interval</span><strong>${esc(f.cronMinutes ?? 5)} minutes</strong></div><div class="health-row"><span>Paid AI / runtime image generation</span><span class="badge">Disabled</span></div>${Object.entries(
    limits,
  )
    .map(
      ([k, v]) =>
        `<div class="health-row"><span>${esc(k.replace(/_/g, " "))}</span><strong>${esc(typeof v === "object" ? JSON.stringify(v) : v)}</strong></div>`,
    )
    .join("")}${
    usage.length
      ? `<div class="table-wrap"><table><thead><tr><th>Day UTC</th><th>Invocations</th><th>DB reads</th><th>DB writes</th></tr></thead><tbody>${usage
          .slice(0, 7)
          .map(
            (r) =>
              `<tr><td>${esc(r.day)}</td><td>${number(r.invocations)}</td><td>${number(r.db_reads)}</td><td>${number(r.db_writes)}</td></tr>`,
          )
          .join("")}</tbody></table></div>`
      : '<p class="muted" style="margin-top:16px">No measured daily usage yet. Missing counters do not establish free-tier headroom.</p>'
  }<p class="muted" style="margin-top:16px">Usage counters are local evidence. Provider account quotas remain authoritative; this view does not enable paid overages.</p>`;
}
function healthBody() {
  const h = state?.health;
  if (!h) return '<p class="muted">No runtime health data loaded.</p>';
  return [
    ["Server mode", h.mode],
    ["Live configured", h.liveConfigured ? "Yes" : "No"],
    ["Scheduler", h.paused ? "Paused" : "Unpaused"],
    ["Threads", h.connected ? "Connected" : "Not connected"],
    ["AI configuration", h.aiConfigured ? "Configured" : "Not configured"],
    [
      "Automatic approval",
      h.autonomousPolicy ? "Owner-scoped policy active" : "Off",
    ],
    ...(h.autonomousPolicy
      ? [
          ["Policy categories", h.autonomousPolicy.categories.join(", ")],
          ["Policy daily limit", h.autonomousPolicy.maxDaily],
          [
            "Policy links / media",
            (h.autonomousPolicy.allowLinks ? "Links allowed" : "No links") +
              " / " +
              (h.autonomousPolicy.allowMedia ? "Media allowed" : "No media"),
          ],
        ]
      : []),
    ["Token expires", h.tokenExpiresAt ? fmt(h.tokenExpiresAt) : "—"],
  ]
    .map(
      ([k, v]) =>
        `<div class="health-row"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`,
    )
    .join("");
}
function acquisitionBody() {
  const rows = Array.isArray(state?.acquisition) ? state.acquisition : [];
  return card(
    "Verified acquisition",
    "App Store data supplied by an authorized source.",
    rows.length
      ? `<div class="table-wrap"><table><thead><tr><th>Period</th><th>Campaign</th><th>Metric</th><th>Value</th><th>Source</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.start_date)} – ${esc(r.end_date)}</td><td>${esc(r.campaign)}</td><td>${esc(r.metric)}</td><td>${r.suppressed ? "Suppressed" : number(r.value)}</td><td>${esc(r.source)}</td></tr>`).join("")}</tbody></table></div>`
      : empty(
          "No acquisition evidence yet",
          "Import an authorized App Store Connect export through the acquisition API. Engagement does not establish downloads.",
        ),
  );
}
function context() {
  return (
    state?.accountContext || { account_id: null, generation: 0, reviewed: 0 }
  );
}
function accountControls() {
  const c = context(),
    pending = state?.pendingConnection;
  return `<div class="health-row"><span>Selected account ID</span><strong>${esc(c.account_id || "Unassigned review")}</strong></div><div class="health-row"><span>Identity reviewed</span><span class="badge">${c.reviewed ? "Confirmed" : "Review required"}</span></div><div class="health-row"><span>Current connection</span><strong>${esc(identity().username ? "@" + identity().username : "Not connected")}</strong></div><div class="row" style="margin:20px 0">${button("Connect Threads ↗", "oauth", true)}${button("Pause publishing", "pause")}</div>${pending ? `<section class="callout"><h3>Review the discovered account</h3><div class="health-row"><span>Username / ID</span><strong>@${esc(pending.username)} / ${esc(pending.account_id)}</strong></div><div class="health-row"><span>Scopes</span><span>${esc(Array.isArray(pending.scopes) ? pending.scopes.join(", ") : pending.scopes)}</span></div><div class="health-row"><span>Connection expiry</span><span>${esc(pending.expires_at)}</span></div><p>Confirm only the account you intend to operate. Confirmation keeps publishing paused.</p>${button("Confirm this account", "confirm-account", true)}</section>` : ""}<form id="switch-account"><label>Switch target account ID<input id="switch-target" value="${esc(c.account_id || "")}" maxlength="80" placeholder="Leave empty for unassigned review"></label><p class="muted">Switching pauses publishing and disconnects the current credentials. Historical posts keep their original account; they are never relabeled.</p><button class="button" style="margin-top:15px" ${busy || !state ? "disabled" : ""}>Switch target & pause</button></form>`;
}
function launchControls() {
  const c = context(),
    key = launchDate + ":" + launchVolume + ":" + c.generation,
    ready = launchPreview?.key === key && c.reviewed && c.account_id;
  return `<form id="launch-form"><label>Launch date (America/New_York)<input id="launch-date" type="date" value="${esc(launchDate)}" required></label><label>Daily volume<select id="launch-volume">${[3, 5].map((n) => `<option value="${n}" ${n === launchVolume ? "selected" : ""}>${n} posts per day${n === 3 ? " · recommended" : ""}</option>`).join("")}</select></label><p class="muted">Preview first. Applying assigns only eligible unassigned drafts to the confirmed account, updates their schedule, and clears approval. Publishing stays paused.</p><div class="row" style="margin-top:18px">${button("Preview schedule", "launch-preview")}<button class="button primary" ${ready && !busy ? "" : "disabled"}>Apply reviewed schedule</button></div></form>${
    launchPreview?.key === key
      ? `<div class="callout"><h3>${number(launchPreview.data.plan?.length || 0)} draft slots · ${launchVolume}/day</h3>${(
          launchPreview.data.plan || []
        )
          .slice(0, 6)
          .map(
            (p) =>
              `<div class="health-row"><span>${esc(p.id)}</span><span>${esc(fmt(p.scheduled_at))} ${esc(time(p.scheduled_at))} ET</span></div>`,
          )
          .join(
            "",
          )}<p>Preview targets ${esc(launchPreview.data.account_id || "unassigned review")}. ${c.reviewed ? "Identity confirmed; the final apply action remains yours." : "Confirm the discovered identity before applying."}</p></div>`
      : ""
  }`;
}
function settings() {
  const s = state?.settings || {};
  return (
    heading(
      "Keep the engine in your hands.",
      "A confirmed account, a reviewed launch, and a zero-cost operating rhythm.",
    ) +
    `<div class="notice">Paid AI generation and runtime image generation are disabled. Prepare content through the versioned exchange workflow. Live publishing still requires the separate owner-controlled server gate.</div><div class="settings-grid">${card("Publishing preferences", "Three posts a day by default; five is the maximum.", `<div class="card-body"><form id="settings-form"><label>Daily volume<input id="daily-volume" type="number" min="1" max="5" value="${esc(Math.min(5, s.dailyVolume ?? 3))}" required></label><label>App Store links per day<select id="link-target">${[0, 1, 2, 3].map((n) => `<option value="${n}" ${n === (s.linkTarget ?? 1) ? "selected" : ""}>${n} links per day</option>`).join("")}</select></label><label class="switch-label">Pause automation<input id="paused" type="checkbox" ${s.pause !== false ? "checked" : ""}></label><div class="health-row"><span>Paid AI generation</span><span class="badge">Disabled · $0 mode</span></div><div class="health-row"><span>Media source</span><span>Registered approved assets</span></div><div class="health-row"><span>Automatic approval</span><span class="badge">${state?.health?.autonomousPolicy ? "Owner policy active" : "Off"}</span></div><div class="health-row"><span>Schedule timezone</span><span>America/New_York</span></div><button class="button primary" style="margin-top:20px" ${!state || busy ? "disabled" : ""}>Save preferences</button></form></div>`)}${card("Account connection", "Review the actual identity before launch.", `<div class="card-body">${accountControls()}</div>`)}${card("Launch calendar", "A reversible review step; no publication is triggered.", `<div class="card-body">${launchControls()}</div>`)}${card("Infrastructure usage", "Reported counters and configured limits.", `<div class="card-body">${usageBody()}</div>`)}${card("Runtime health", "Connection and scheduler evidence.", `<div class="card-body">${healthBody()}</div>`)}</div>`
  );
}
function exchange() {
  const audits = Array.isArray(state?.exchange)
    ? state.exchange
    : state?.exchange?.imports || [];
  return (
    heading(
      "A clear handoff. A fresh review.",
      "Bring structured drafts in. Send real performance evidence back.",
      button("Download JSON", "export-json") +
        button("Download Markdown", "export-md"),
    ) +
    `<div class="notice">Every import is untrusted content. Valid packages create new drafts with no approval, publication IDs, or authority. A file never activates live publishing.</div><div class="columns">${card("Import a draft package", "Version 1 · up to 10 drafts · maximum 64 KiB.", `<div class="card-body"><form id="exchange-import"><label>JSON package file<input type="file" id="exchange-file" accept="application/json,.json" required></label><p class="muted">The entire package must pass schema, product fact, duplicate, account, and registered-media checks. Reimporting an unchanged package is safe; changing a used package ID returns a conflict.</p><div class="health-row"><span>Active destination</span><strong>${esc(context().account_id || "Unassigned review")}</strong></div><p class="muted" style="margin-top:12px">Use a null destination for unassigned review. Account-bound packages must name the confirmed account ID. Media references select approved assets by key and SHA-256; uploads and remote URLs are not accepted.</p><button class="button primary" style="margin-top:20px" ${!state || busy ? "disabled" : ""}>Validate & import as drafts</button></form></div>`)}${card("Dot handoff", "A documented file workflow; no invocation API assumed.", `<div class="card-body"><ol class="strategy-list"><li><b>01</b><div><h3>Export actual evidence</h3><p>Download JSON for analysis or Markdown for review. Replies, audience usernames, and credentials are excluded.</p></div></li><li><b>02</b><div><h3>Prepare a versioned package</h3><p>If your Dot has authorized GitHub access, ask for a PR with a JSON/Markdown pair. Otherwise use a downloaded file.</p></div></li><li><b>03</b><div><h3>Import, then review</h3><p>Check account identity, copy, approved artwork, and schedule in Studio. Review the launch plan separately.</p></div></li></ol><div class="callout"><h3>Connection status is not inferred.</h3><p>Your Dot’s GitHub permissions and recurring tasks have not been verified or created by this dashboard. Follow the repository’s DOT instructions to set them up explicitly.</p></div></div>`)}</div>${card(
      "Recent package imports",
      "Descriptive audit history for this workspace.",
      audits.length
        ? `<div class="table-wrap"><table><thead><tr><th>Imported UTC</th><th>Package</th><th>Account</th><th>Drafts</th><th>Digest</th></tr></thead><tbody>${audits
            .map((r) => {
              const result = parse(r.result_json);
              return `<tr><td>${esc(r.imported_at)}</td><td>${esc(r.package_id)}</td><td>${esc(r.account_id || "Unassigned")}</td><td>${number(result.imported)}</td><td>${esc(String(r.digest || "").slice(0, 12))}…</td></tr>`;
            })
            .join("")}</tbody></table></div>`
        : empty(
            "No packages imported yet",
            "Your first accepted package will appear here with its digest and original source audit.",
          ),
    )}`
  );
}
async function downloadExchange(format) {
  if (!token) return notify("Connect the workspace first.");
  try {
    const r = await fetch("/api/exchange/export?format=" + format, {
      headers: { Authorization: "Bearer " + token },
    });
    if (!r.ok) {
      const e = await r.json();
      throw Error(e.error || "Export failed.");
    }
    const blob = await r.blob(),
      url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = url;
    a.download =
      "veil-performance-" +
      new Date().toISOString().slice(0, 10) +
      "." +
      (format === "md" ? "md" : "json");
    a.click();
    URL.revokeObjectURL(url);
    notify("Performance evidence downloaded.");
  } catch (e) {
    notify(e.message);
  }
}
function visualPulse() {
  const v = state?.visualReview;
  if (!v) return "";
  const a = v.active,
    p = v.proposed;
  return `<div class="visual-pulse"><strong>${a.visual}/${a.total} live-queue posts with media · ${a.ratio === null ? "—" : (a.ratio * 100).toFixed(1) + "%"}</strong><span>Review proposal: ${p.visual}/${p.total} · ${((p.ratio || 0) * 100).toFixed(1)}%</span><a href="#visuals">Review visual inventory ↗</a></div>`;
}
function mediaComparison() {
  if (!state?.visualReview)
    return card(
      "Media versus text",
      "",
      empty(
        "Measurements unavailable",
        "Connect and refresh the visual workspace to compare actual snapshots.",
      ),
    );
  const data = state?.visualReview?.performance || [];
  const cells = [];
  for (const window of [24, 72])
    for (const kind of ["visual", "text"]) {
      const sample = data.filter(
        (p) =>
          p.window_hours === window &&
          (parse(p.media_json, []).length ? "visual" : "text") === kind,
      );
      const views = sample
        .map((p) => parse(p.metrics_json, {}).views)
        .filter((x) => typeof x === "number");
      const likes = sample
        .map((p) => parse(p.metrics_json, {}).likes)
        .filter((x) => typeof x === "number");
      cells.push(
        `<tr><td>${window}h · ${kind}</td><td>${sample.length}</td><td>${views.length ? number(Math.round(views.reduce((a, b) => a + b, 0) / views.length)) : "—"}</td><td>${likes.length ? number(Math.round(likes.reduce((a, b) => a + b, 0) / likes.length)) : "—"}</td></tr>`,
      );
    }
  return card(
    "Media versus text",
    "Actual snapshots compared at the same age window. Small samples are observational, not proof of lift.",
    `<div class="table-wrap"><table><thead><tr><th>Format / window</th><th>Posts</th><th>Mean views</th><th>Mean likes</th></tr></thead><tbody>${cells.join("")}</tbody></table></div>`,
  );
}
function visuals() {
  const v = state?.visualReview;
  if (!v)
    return (
      heading("Visual review", "The current publishing queue keeps running.") +
      empty(
        "No visual batch loaded",
        "Prepare assets and the versioned review package locally.",
      )
    );
  const coverage = {};
  v.batch.replacements.forEach((p) =>
    p.feature_refs.forEach((f) => (coverage[f] = (coverage[f] || 0) + 1)),
  );
  return (
    heading(
      "More picture. Less pitch.",
      "Review every image, caption and publishing slot before activating replacements.",
    ) +
    visualPulse() +
    `<div class="notice">${v.batch.media.length} distinct assets · ${v.batch.replacements.length} proposed replacements · ${v.conflicts.length} changed targets · ${(v.excluded || []).length} automatically excluded targets. ${v.conflicts.length ? "Refresh the batch against the current queue before activation." : "The live queue is unchanged until you approve this exact gallery."}</div>` +
    (v.excluded?.length
      ? `<div class="notice">Excluded: ${v.excluded.map((x) => esc(x.target_id) + " (" + esc(x.reason) + ")").join(", ")}. The digest covers only the remaining gallery and current calendar.</div>`
      : "") +
    (v.coverage_warning
      ? `<div class="notice">${esc(v.coverage_warning)}</div>`
      : "") +
    card(
      "Product demo coverage",
      "Proposed posts by verified feature.",
      `<div class="visual-coverage">${Object.entries(coverage)
        .map(
          ([k, n]) =>
            `<span>${esc(k.replaceAll("_", " "))}<strong>${n}</strong></span>`,
        )
        .join("")}</div>`,
    ) +
    `<div class="toolbar">${v.activated ? '<span class="badge">Exact gallery approved and activated</span>' : !v.batch.replacements.length ? '<span class="badge">Nothing remaining to approve</span>' : v.conflicts.length ? '<span class="badge">Activation blocked by changed queue revisions</span>' : button("Validate gallery", "validate-visuals", true) + button("Approve reviewed gallery & activate", "activate-visuals")}<span>${esc(v.batch.id)} · ${esc(v.digest.slice(0, 12))}</span></div>` +
    `<div class="visual-gallery">${v.batch.replacements
      .map((p) => {
        const target = v.current_posts.find((x) => x.id === p.target_id);
        const artwork = p.media_keys.map((key) =>
          v.batch.media.find((m) => m.key === key),
        );
        return `<article class="card visual-preview"><div class="meta"><span>${v.activated ? "Approved replacement" : "Unreviewed replacement"}</span><span>${esc(fmt(target?.scheduled_at))} ${esc(time(target?.scheduled_at))} · ET</span></div>${media({ media_json: JSON.stringify(artwork) })}<div class="card-body"><strong>@${esc(identity().username || "privacy.app24")}</strong><p class="post-copy">${esc(p.text)}</p><p class="muted">${p.feature_refs.map(esc).join(" · ")}</p><small>${esc(p.target_id)} ${v.conflicts.includes(p.target_id) ? "· Target changed" : ""}</small></div></article>`;
      })
      .join("")}</div>` +
    mediaComparison()
  );
}

function render() {
  const current = screen();
  $(".mode").innerHTML =
    "<i></i>" +
    (state?.health?.mode === "LIVE" ? "Live server mode" : "Review mode");
  $("#nav").innerHTML = screens
    .map(
      ([id, icon, label]) =>
        `<a href="#${id}" ${current === id ? 'class="active" aria-current="page"' : ""}><span class="icon">${icon}</span>${label}</a>`,
    )
    .join("");
  $("#crumb").textContent = screens.find((s) => s[0] === current)[2];
  $("#main").innerHTML =
    (loadError
      ? `<div class="error-box" role="alert">${esc(loadError)}</div>`
      : "") +
    (state?.health?.inventory?.inventory_low
      ? `<div class="notice">Reviewed content supply: ${number(state.health.inventory.inventory_count)} future posts (about ${Number(state.health.inventory.inventory_days).toFixed(1)} days). <a href="#exchange">Prepare and review more content</a>.</div>`
      : "") +
    (state?.settings?.pause && state.settings.pauseReason
      ? `<div class="error-box" role="alert">Automation paused: ${esc(state.settings.pauseReason.replaceAll("_", " "))}. Review system health before resuming.</div>`
      : "") +
    (state?.postPagination?.capped
      ? `<div class="notice">Showing the latest ${state.posts.length} loaded posts. Older history remains preserved; the calendar and lists show loaded posts. ${hasPostTotals() ? "Status totals cover the full workspace." : "Status counts cover loaded posts only."} ${button("Load more history", "load-history")}</div>`
      : "") +
    {
      overview,
      calendar,
      studio,
      visuals,
      analytics,
      audience,
      strategy,
      settings,
      exchange,
      lab: () =>
        typeof renderGrowthLab === "function" ? renderGrowthLab() : "",
    }[current]();
  hydrateMedia();
}
$("#connect").addEventListener("click", () => {
  if (token) {
    token = "";
    if (typeof labState !== "undefined") {
      labState = null;
      labError = "";
      labSequence++;
      labLoading = false;
      labAttemptGeneration = null;
    }
    for (const value of mediaCache.values())
      Promise.resolve(value).then((url) => URL.revokeObjectURL(url));
    mediaCache.clear();
    state = null;
    launchPreview = null;
    loadError = "";
    $("#connect").textContent = "Connect workspace";
    $("#sync-label").textContent = "Not connected";
    render();
  } else $("#auth").showModal();
});
$("#close-auth").onclick = () => $("#auth").close();
$("#auth-form").onsubmit = (e) => {
  e.preventDefault();
  if (typeof labState !== "undefined") {
    labState = null;
    labError = "";
    labSequence++;
    labLoading = false;
    labAttemptGeneration = null;
  }
  token = $("#token").value.trim();
  $("#token").value = "";
  $("#auth").close();
  refresh();
};
window.addEventListener("hashchange", () => {
  render();
  window.scrollTo(0, 0);
});
document.addEventListener("click", async (e) => {
  const choice = e.target.closest("[data-post]");
  if (choice) {
    selected = choice.dataset.post;
    if (screen() === "studio") render();
    else location.hash = "studio";
    return;
  }
  const reply = e.target.closest("[data-reply]");
  if (reply) {
    const input = [...document.querySelectorAll("[data-reply-text]")].find(
      (x) => x.dataset.replyText === reply.dataset.reply,
    );
    await mutate(
      `/api/replies/${encodeURIComponent(reply.dataset.reply)}`,
      "POST",
      {
        action: reply.dataset.replyAction,
        ...(reply.dataset.replyAction === "approve"
          ? { text: input.value }
          : {}),
      },
      "Reply updated. Approved responses are posted manually.",
    );
    return;
  }
  const action = e.target.closest("[data-action]")?.dataset.action;
  if (!action) return;
  if (action === "validate-visuals") {
    const v = state?.visualReview;
    const r = await api("/api/visual-review/validate", "POST", {
      batch_id: v.batch.id,
      digest: v.digest,
    });
    notify(
      `${r.validated} captions and ${r.assets} assets validated; no replacements activated.`,
    );
    return;
  }
  if (action === "activate-visuals") {
    const v = state?.visualReview;
    if (!v || v.conflicts.length)
      throw Error("Refresh the visual gallery; the live queue changed.");
    if (
      !confirm(
        `Activate ${v.batch.replacements.length} individually displayed visual replacements? This approves the exact gallery revisions for the current Threads account. Existing dates and daily link limits stay in place. ${v.coverage_warning || ""}`,
      )
    )
      return;
    try {
      await api("/api/visual-review/activate", "POST", {
        batch_id: v.batch.id,
        digest: v.digest,
        review_reference: "owner-gallery-review:" + v.digest,
      });
    } catch (error) {
      await refresh();
      notify(
        "Approval was not applied. Review the refreshed gallery and approve its new digest. " +
          error.message,
      );
      return;
    }
    notify("Reviewed visual replacements activated.");
    return refresh();
  }
  if (action === "refresh") return refresh();
  if (action === "load-history") return loadHistory();
  if (action === "generate") {
    location.hash = "exchange";
    return;
  }
  if (action === "export-json" || action === "export-md")
    return downloadExchange(action === "export-md" ? "md" : "json");
  if (action === "pause")
    return mutate(
      "/api/settings",
      "PUT",
      { pause: true },
      "Publishing paused.",
    );
  if (action === "confirm-account") {
    const pending = state?.pendingConnection;
    if (!pending) return notify("No pending identity to confirm.");
    return mutate(
      "/api/accounts/confirm",
      "POST",
      { account_id: pending.account_id, generation: pending.generation },
      "Account identity confirmed. Publishing remains paused.",
    );
  }
  if (action === "launch-preview") {
    try {
      const data = await api(
        "/api/launch/preview?launch_date=" +
          encodeURIComponent(launchDate) +
          "&daily_volume=" +
          launchVolume,
      );
      launchPreview = {
        key: launchDate + ":" + launchVolume + ":" + context().generation,
        data,
      };
      render();
    } catch (e) {
      notify(e.message);
    }
    return;
  }
  if (action === "tick")
    return mutate("/api/tick", "POST", {}, "Sync completed.");
  if (action === "approve" || action === "cancel") {
    const p = posts().find((x) => x.id === selected);
    if (!p) return;
    if (["published", "publishing"].includes(p.status))
      return notify("Published or publishing posts cannot be changed here.");
    if (
      action === "approve" &&
      ($("#post-text")?.value !== p.text ||
        $("#scheduled-at")?.value !== localInput(p.scheduled_at) ||
        mediaChanged(p))
    )
      return notify(
        "Save your copy, schedule, and media edits before approving.",
      );
    return mutate(
      `/api/posts/${encodeURIComponent(p.id)}`,
      "POST",
      { action, expected_revision: p.revision },
      action === "approve"
        ? "Draft approved for the exact saved content."
        : "Post cancelled.",
    );
  }
  if (action === "oauth") {
    try {
      const result = await api("/api/oauth/start", "POST", {});
      const url = new URL(result.url);
      if (url.protocol !== "https:")
        throw Error("Invalid provider authorization URL.");
      location.assign(url.href);
    } catch (e) {
      notify(e.message);
    }
  }
  if (action === "report") {
    try {
      const report = await api("/api/report");
      notify(
        report ? "Latest report loaded." : "No report has been recorded yet.",
      );
      await refresh();
    } catch (e) {
      notify(e.message);
    }
  }
});
document.addEventListener("keydown", (e) => {
  if (
    (e.key === "Enter" || e.key === " ") &&
    e.target.matches('[data-post][role="button"]')
  ) {
    e.preventDefault();
    e.target.click();
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "post-text") {
    $("#char-count").textContent = `${utf8(e.target.value)}/500 UTF-8 bytes`;
    $("#preview-text").textContent = e.target.value;
    e.target.setCustomValidity(
      utf8(e.target.value) > 500 ? "Post copy exceeds 500 UTF-8 bytes." : "",
    );
  }
  if (e.target.id === "search") {
    query = e.target.value;
    const pos = e.target.selectionStart;
    render();
    $("#search").focus();
    $("#search").setSelectionRange(pos, pos);
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "launch-date" || e.target.id === "launch-volume") {
    launchDate = $("#launch-date").value;
    launchVolume = Number($("#launch-volume").value);
    launchPreview = null;
    render();
    return;
  }

  if (e.target.id === "scheduled-at")
    $("#schedule-label").innerHTML = scheduleLabel(e.target.value);
  if (e.target.matches("[data-media-choice]")) {
    const p = posts().find((x) => x.id === selected);
    const chosen = chosenMedia(p);
    if (chosen.length > mediaLimit()) {
      e.target.checked = false;
      return notify("Choose no more than " + mediaLimit() + " images.");
    }
    $("#media-count").textContent =
      chosen.length + "/" + mediaLimit() + " images selected";
    $("#preview-media").innerHTML = media({ media_json: chosen });
    hydrateMedia();
  }
  if (e.target.id === "alternative-copy" && e.target.value !== "") {
    const p = posts().find((x) => x.id === selected),
      q = parse(p.quality_json),
      a = q.alternatives?.[Number(e.target.value)];
    if (a?.text) {
      $("#post-text").value = a.text;
      $("#post-text").dispatchEvent(new Event("input", { bubbles: true }));
      $("#alternative-details").textContent =
        [a.topic, a.hook, a.style].filter(Boolean).join(" · ") +
        " · Unsaved candidate; save before approval.";
    }
  }
  if (e.target.id === "category") {
    category = e.target.value;
    render();
  }
});
document.addEventListener("submit", async (e) => {
  if (e.target.id === "exchange-import") {
    e.preventDefault();
    const file = $("#exchange-file").files[0];
    if (!file || file.size > 65536)
      return notify("Choose a JSON file no larger than 64 KiB.");
    try {
      const input = JSON.parse(await file.text());
      await mutate(
        "/api/exchange/import",
        "POST",
        input,
        "Package accepted as unreviewed drafts.",
      );
    } catch (error) {
      notify(error.message);
    }
    return;
  }
  if (e.target.id === "switch-account") {
    e.preventDefault();
    launchPreview = null;
    return mutate(
      "/api/accounts/switch",
      "POST",
      {
        expected_generation: context().generation,
        account_id: $("#switch-target").value.trim() || null,
      },
      "Target switched. Publishing paused; connect and review the new identity.",
    );
  }
  if (e.target.id === "launch-form") {
    e.preventDefault();
    const c = context(),
      key = launchDate + ":" + launchVolume + ":" + c.generation;
    if (launchPreview?.key !== key || !c.reviewed || !c.account_id)
      return notify("Preview the plan and confirm the account first.");
    return mutate(
      "/api/launch",
      "POST",
      {
        launch_date: launchDate,
        daily_volume: launchVolume,
        expected_generation: c.generation,
      },
      "Launch schedule applied. Drafts need approval; publishing remains paused.",
    );
  }

  if (e.target.id === "editor") {
    e.preventDefault();
    const p = posts().find((x) => x.id === selected);
    const when = $("#scheduled-at").value;
    if (!when) return notify("Choose a publish time.");
    if (utf8($("#post-text").value) > 500)
      return notify("Post copy exceeds the 500 UTF-8 byte limit.");
    return mutate(
      `/api/posts/${encodeURIComponent(p.id)}`,
      "POST",
      {
        action: "edit",
        expected_revision: p.revision,
        text: $("#post-text").value,
        scheduled_at: new Date(when).toISOString(),
        media_json: chosenMedia(p),
      },
      "Draft saved. Review the updated copy before approving.",
    );
  }
  if (e.target.id === "settings-form") {
    e.preventDefault();
    return mutate(
      "/api/settings",
      "PUT",
      {
        dailyVolume: Number($("#daily-volume").value),
        pause: $("#paused").checked,
        linkTarget: Number($("#link-target").value),
        autoApprove: false,
      },
      "Preferences saved.",
    );
  }
});
render();

// Read-only refresh: elapsed targets never carry an earlier approval forward.
let visualPolling = false;
setInterval(async () => {
  if (
    document.hidden ||
    screen() !== "visuals" ||
    !state?.visualReview ||
    visualPolling
  )
    return;
  visualPolling = true;
  try {
    const next = await api("/api/visual-review");
    if (next.digest !== state.visualReview.digest) {
      state.visualReview = next;
      render();
      notify(
        "The queue changed. Review the refreshed gallery before approving.",
      );
    }
  } catch {
  } finally {
    visualPolling = false;
  }
}, 60000);
