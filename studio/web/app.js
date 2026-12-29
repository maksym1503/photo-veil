"use strict";
const $ = (id) => document.getElementById(id);
const pages = {
  overview: "CEO overview",
  factory: "AI factory",
  engineering: "Engineering",
  models: "AI & resources",
  meetings: "Meeting room",
  analytics: "Product analytics",
  growth: "Growth Lab",
  decisions: "Decision journal",
  skills: "Skills library",
  inbox: "CEO inbox",
};
const paths = {
  overview: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  factory: "M12 2l9 5-9 5-9-5z M3 12l9 5 9-5M3 17l9 5 9-5",
  engineering: "M8 6l-6 6 6 6M16 6l6 6-6 6M14 3l-4 18",
  models: "M2 13h5l3-10 4 18 3-10h5",
  meetings:
    "M4 5h16a1 1 0 0 1 1 1v14H3V6a1 1 0 0 1 1-1zM7 3v4M17 3v4M3 10h18M7 14h4M7 17h7",
  analytics: "M4 20V4M4 20h17M9 16v-4M14 16V6M19 16V9",
  growth: "M3 18l7-7 4 4 7-9 M14 6h7v7",
  decisions: "M5 3h14v18H5z M9 3v18M12 8h4M12 12h3",
  skills: "M4 4v16M9 4v16M14 5l5 14",
  inbox: "M3 13l3-9h12l3 9v7H3zM3 13h5l2 3h4l2-3h5",
  search: "M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5",
  theme: "M19 15A8 8 0 0 1 9 4 9 9 0 1 0 19 15z",
  refresh: "M20 6v6h-6M4 18v-6h6M4.6 8a8 8 0 0 1 15 3M4.4 13a8 8 0 0 0 15 3",
  arrow: "M4 12h16M14 6l6 6-6 6",
  check: "M4 12l5 5L20 6",
  people: "M15 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0M5 20a7 7 0 0 1 14 0",
  box: "M12 2l9 5v10l-9 5-9-5V7z M3 7l9 5 9-5M12 12v10",
};
const icon = (name, size = 17) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
const e = (v) =>
  String(v ?? "Unavailable")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const num = (n) => (n == null ? "—" : Number(n).toLocaleString("en-US"));
const date = (v) =>
  v
    ? new Date(v).toLocaleString("en-GB", {
        timeZone: "Europe/Warsaw",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Unavailable";
const today = (v) =>
  new Date(v + "T12:00Z").toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
const pill = (v, t = "") => `<span class="pill ${t}">${e(v)}</span>`;
const verdict = (v) =>
  pill(
    v?.replaceAll("_", " ").toLowerCase(),
    ["success", "APPROVED", "COMPLETED", "resolved"].includes(v)
      ? "ok"
      : ["FAILED", "failure", "BLOCKED", "CHANGES_REQUESTED", "open"].includes(
            v,
          )
        ? "warn"
        : "",
  );
const link = (id, text) => `<a class="link" href="#${id}">${e(text)} ↗</a>`;
const action = (id, text) =>
  `<a class="btn" href="#${id}">${e(text)}${icon("arrow", 15)}</a>`;
const head = (title, sub = "", cta = "") =>
  `<div class="heading"><div><h1>${e(title)}</h1><p>${e(sub)}</p></div>${cta}</div>`;
const box = (title, body, more = "") =>
  `<section class="panel"><div class="title"><h2>${e(title)}</h2>${more}</div>${body || "<p>No records yet.</p>"}</section>`;
const row = (label, note = "", end = "") =>
  `<div class="row"><div><strong>${e(label)}</strong>${note ? `<small>${e(note)}</small>` : ""}</div>${end}</div>`;
const pair = (a, b, equal = false) =>
  `<div class="grid ${equal ? "equal" : ""}">${a}${b}</div>`;
const stats = (items) =>
  `<div class="stats">${items.map(([label, value, sub, key]) => `<div class="stat"><div class="muted">${icon(key || "analytics", 16)}${e(label)}</div><strong>${e(value ?? "—")}</strong><small>${e(sub)}</small></div>`).join("")}</div>`;
const expand = (title, text) =>
  `<details><summary>${e(title)}</summary>${text}</details>`;
const avatar = (r) =>
  `<span class="avatar a${["Executive", "Engineering", "Design", "Growth", "Business"].indexOf(D.roles.find((x) => x.name === r)?.department)}">${e(
    r
      .split(" ")
      .map((w) => w[0])
      .join("")
      .slice(0, 2),
  )}</span>`;
const activity = (x) =>
  `<div class="row"><div class="pair">${avatar(x.role)}<div><strong>${e(x.role)}</strong><small>${e(x.task)} · ${e(x.stage)}</small></div></div>${verdict(x.outcome)}</div>`;
let D,
  gh,
  lab,
  health,
  runs,
  view,
  taskId,
  eventIndex,
  meetingId,
  windowHours = 72;
const signal = (k) => D.signals[k]?.data;
const stamp = (k) =>
  `<small>${e(k)} · ${date(D.signals[k]?.at)}${D.signals[k]?.error ? " · Refresh failed" : ""}</small>`;
const open = (k) => D[k].filter((x) => x.status === "open");
function plot(values, label) {
  if (!values.length) return "<p>No observations available.</p>";
  const max = Math.max(2, ...values.map((x) => x[1] || 0)),
    step = Number((max / 2).toPrecision(2));
  const top = Math.max(max, Math.ceil(step) * 2);
  const x = (i) => 36 + (i * 470) / Math.max(1, values.length - 1),
    y = (n) => 154 - (136 * n) / top;
  let art = "";
  for (const n of [0, top / 2, top])
    art += `<line x1="36" x2="506" y1="${y(n)}" y2="${y(n)}"/><text x="0" y="${y(n) + 4}">${Intl.NumberFormat("en", { notation: "compact" }).format(n)}</text>`;
  let points = "";
  values.forEach(([day, n], i) => {
    if (n != null)
      points += `${i && values[i - 1][1] != null ? "L" : "M"}${x(i)} ${y(n)} `;
    if (
      (i % Math.ceil(values.length / 5) === 0 && i < values.length - 2) ||
      i === values.length - 1
    )
      art += `<text x="${x(i)}" y="181" text-anchor="middle">${e(day.slice(5).replace("-", "/"))}</text>`;
  });
  if (values.every((r) => r[1] != null))
    art += `<path class="fill" d="${points}L506 154H36Z"/>`;
  art += `<path d="${points}"/>`;
  values.forEach(([day, n], i) => {
    if (n != null)
      art += `<circle cx="${x(i)}" cy="${y(n)}" r="4"><title>${e(day)} · ${num(n)} ${e(label)}</title></circle>`;
  });
  return `<svg class="chart" role="img" aria-label="${e(label)} · ${e(values.map((x) => x.join(" ")).join(", "))}" viewBox="0 0 530 188">${art}</svg>`;
}
function chart() {
  const c = D.cohorts.find((x) => x.h === windowHours);
  const values = Array.from({ length: 14 }, (_, i) => {
    const day = new Date(Date.parse(c.end) - (13 - i) * 86400000)
      .toISOString()
      .slice(0, 10);
    return [
      day,
      lab.samples?.find((x) => x.day === day && x.h === windowHours)?.views,
    ];
  });
  return box(
    "Threads views",
    `<div><span class="figure">${num(c.views)}</span><span class="muted">views · latest 7 mature days</span></div>${plot(values, "views")}<div class="chartfoot"><i class="dot"></i>By publication day · UTC · ${num(c.valid)}/${num(c.posts)} valid posts</div>`,
    `<div class="seg">${[24, 72].map((n) => `<button data-hours="${n}" aria-pressed="${n === windowHours}">${n}h</button>`).join("")}</div>`,
  );
}
const rating = () => signal("reviews")?.mean?.toFixed(1);
const ci = () => runs[0]?.conclusion || runs[0]?.status;
function overview() {
  const latest = signal("versions")?.[0];
  return (
    head(
      "Studio overview",
      today(D.date) + "   ·   Europe/Warsaw",
      action("meetings", "Read briefing"),
    ) +
    stats([
      [
        "Latest version",
        latest?.version,
        latest?.state?.replaceAll("_", " ") || "Store unavailable",
        "box",
      ],
      [
        "Review average",
        rating(),
        num(signal("reviews")?.count) + " written reviews",
        "analytics",
      ],
      [
        "Published posts",
        num(health.published),
        num(health.upcoming) + " scheduled ahead",
        "growth",
      ],
      [
        "Open pull requests",
        num(gh.pr?.length),
        "Latest CI · " + (ci() || "unknown"),
        "engineering",
      ],
    ]) +
    (D.councils.length
      ? box(
          "Executive desk",
          row(
            meetingName(D.councils[0]),
            D.councils[0].reason || D.councils[0].id,
            stateTag(D.councils[0].status),
          ) +
            D.actions
              .filter((a) => a.status === "Assigned")
              .slice(-3)
              .map((a) => row(a.action, a.owner + " · " + a.due))
              .join(""),
          link("meetings", "Review"),
        )
      : "") +
    pair(
      chart(),
      box(
        "Current priorities",
        open("priority")
          .map(
            (p, i) =>
              `<div class="row"><div class="pair"><span class="avatar a${i % 4}">0${i + 1}</span><div><strong>${e(p.title)}</strong><small>${e(p.role)}</small></div></div></div>`,
          )
          .join(""),
        link("factory", "Team"),
      ),
    ) +
    pair(
      box(
        "Recent activity",
        D.event.slice(-4).reverse().map(activity).join(""),
        link("factory", "Workflow"),
      ),
      box(
        "Attention",
        row(
          "CEO inbox",
          open("inbox").length ? "Owner decision needed" : "No open decisions",
          link("inbox", "Open"),
        ) +
          open("issue")
            .map((r) => row(r.problem, r.action, pill("Gap", "warn")))
            .join("") +
          row(
            "Downloads & revenue",
            D.apple.importedMetrics.length
              ? "Local aggregate imports available"
              : "No verified commercial feed",
            link("analytics", "Analytics"),
          ),
      ),
    ) +
    box(
      "Latest decisions",
      D.decision
        .slice(-3)
        .reverse()
        .map((x) =>
          row(
            x.decision.slice(0, 200),
            x.role + " · " + x.date,
            link("decisions", "Inspect"),
          ),
        )
        .join(""),
    )
  );
}
function evidence(x) {
  return `<div class="hint"><h3>${e(x.role)} · ${e(x.stage)}</h3><p>${e(x.evidence)}</p>${x.dependencies?.length ? `<small>Depends on ${e(x.dependencies.join(" · "))}</small>` : ""}<p>${e(x.kind)} · ${e(x.actor)} · ${e(x.observed)} / ${e(x.effort)} · ${num(x.seconds)}s session</p><small>${e(x.rationale)} · Requested ${e(x.requested)} · ${date(x.at)}</small>${x.digest ? `<small>Revision ${e(x.digest)}</small>` : ""}${x.finding ? `<p>${e(x.finding)}</p>` : ""}</div>`;
}
const current = () => D.task.find((x) => x.id === taskId) || D.task.at(-1);
function factory() {
  const task = current(),
    events = D.event.filter((x) => x.task === task?.id),
    idx = eventIndex ?? events.length - 1;
  const workflow = task
    ? box(
        task.title,
        `<p>${e(task.objective)}</p><small>${e(task.criteria)}</small><div class="flow">${events.map((x, i) => `${i ? icon("arrow", 13) : ""}<button class="${i === idx ? "selected" : ""}" data-step="${i}"><small>${String(i + 1).padStart(2, "0")} · ${e(x.stage)}</small><b>${e(x.role)}</b>${verdict(x.outcome)}</button>`).join("")}</div>${events[idx] ? evidence(events[idx]) : ""}<div class="foot">Required gates · ${e(task.route.gates.join(" · ") || "Advisory only")} ${task.id === "VEIL-01" ? ' · <a class="link" href="/demo/">Open prototype ↗</a>' : ""}</div>`,
        pill(
          task.route.tier + " · " + (task.route.requested || "Script"),
          "note",
        ),
      )
    : "";
  return (
    head(
      "AI factory",
      "Recorded handoffs · " +
        D.roles.length +
        " roles · local records, no persistent agents",
      `<select aria-label="Task" id="task">${D.task.map((x) => `<option value="${e(x.id)}" ${x === task ? "selected" : ""}>${e(x.id + " · " + x.title)}</option>`).join("")}</select>`,
    ) +
    graph(selectedCouncil()) +
    workflow +
    [...new Set(D.roles.map((x) => x.department))]
      .map(
        (d) =>
          `<h2 class="dept">${e(d)}</h2><div class="team">${D.roles
            .map((r, i) => {
              const recent = D.councils
                  .flatMap((m) => m.calls.filter((c) => c.role === r.name))
                  .sort((a, b) => b.at.localeCompare(a.at))[0],
                old = D.event.filter((x) => x.role === r.name).at(-1);
              const last =
                recent && (!old || recent.at > old.at)
                  ? { task: stageName[recent.stage], outcome: recent.status }
                  : old;
              return r.department === d
                ? `<button class="person" data-person="${i}">${avatar(r.name)}<div>${e(r.name)}<small>${last ? e(last.task + " · " + last.outcome.toLowerCase()) : "Offline · no assignment"}</small></div></button>`
                : "";
            })
            .join("")}</div>`,
      )
      .join("")
  );
}
function engineering() {
  return (
    head(
      "Engineering",
      "No release or merge authority is inferred from these checks.",
      action("factory", "View workflow"),
    ) +
    pair(
      box(
        "Pull requests",
        (gh.pr || [])
          .map((x) =>
            row(
              "#" + x.number + " " + x.title,
              date(x.updatedAt),
              `<a class="link" href="https://github.com/maksym1503/photo-veil/pull/${Number(x.number)}">GitHub ↗</a>`,
            ),
          )
          .join(""),
      ),
      box(
        "CI history",
        runs
          .slice(0, 5)
          .map((x) =>
            row(
              x.workflowName,
              x.headSha.slice(0, 8) + " · " + date(x.createdAt),
              verdict(x.conclusion || x.status),
            ),
          )
          .join(""),
      ),
      true,
    ) +
    box(
      "Features & acceptance",
      D.task.map((x) => row(x.title, x.criteria, pill(x.route.tier))).join("") +
        D.event
          .filter((x) =>
            ["design", "review", "qa", "privacy", "language", "cto"].includes(
              x.stage,
            ),
          )
          .map((x) =>
            expand(x.role + " · " + x.task + " · " + x.outcome, evidence(x)),
          )
          .join(""),
    ) +
    box(
      "Local render evidence",
      `<div class="shots">${D.images.map((f) => `<a href="/evidence/${e(f)}"><img loading="lazy" alt="${e(f)}" src="/evidence/${e(f)}"></a>`).join("")}</div>`,
    ) +
    box(
      "Architecture decisions",
      D.adrs
        .map((a) =>
          row(
            a.title,
            "",
            `<a class="link" href="https://github.com/maksym1503/photo-veil/blob/${encodeURIComponent(D.revision)}/Documentation/Engineering/Decisions/${encodeURIComponent(a.name)}.md">Git ↗</a>`,
          ),
        )
        .join(""),
    )
  );
}
function models() {
  const usage = signal("usage") || [],
    total = (k) =>
      usage.length ? usage.reduce((a, b) => a + (b[k] || 0), 0) : null;
  const history = lab.usage || [],
    daily = history.filter(
      (x) => x.day === new Date().toISOString().slice(0, 10),
    );
  const reserved =
    lab.usage &&
    D.signals.growth.at?.slice(0, 10) === new Date().toISOString().slice(0, 10)
      ? daily.reduce((a, b) => a + b.reserved, 0)
      : null;
  const dayMap = {};
  usage.forEach((x) => {
    const day = x.start.slice(0, 10);
    dayMap[day] = (dayMap[day] || 0) + x.input_tokens + x.output_tokens;
  });
  const days = Object.entries(dayMap).sort(),
    week = (end) =>
      days
        .filter(([d]) => {
          const age = (Date.parse(D.date) - Date.parse(d)) / 86400000;
          return age >= end && age < end + 7;
        })
        .reduce((a, b) => a + b[1], 0);
  return (
    head(
      "AI & resources",
      "Local sessions by start date · 30-day scan · cached input is included in input",
    ) +
    stats([
      [
        "Input tokens",
        num(total("input_tokens")),
        "Observed sessions",
        "models",
      ],
      [
        "Cached input",
        num(total("cached_input_tokens")),
        "Subset of input",
        "box",
      ],
      [
        "Output tokens",
        num(total("output_tokens")),
        "Includes reasoning",
        "engineering",
      ],
      ["Lab reservations", num(reserved), "of 950 Neurons · UTC", "growth"],
    ]) +
    resources() +
    pair(
      box(
        "Codex subscription",
        Object.values(signal("windows") || {})
          .map((w) =>
            row(
              w.windowDurationMins / 60 + " hour window",
              "Resets " + date(w.resetsAt * 1000),
              pill(w.usedPercent + "% used", "note"),
            ),
          )
          .join("") +
          stamp("windows") +
          "<p>Remaining tokens, spend and exhaustion time unavailable.</p>",
      ),
      box(
        "Separate budgets",
        row("API consumption", "No API billing feed", pill("Unavailable")) +
          row(
            "Workers AI",
            "Reserved units, actual usage unavailable",
            pill(
              reserved == null
                ? "Unknown"
                : Math.round((100 * reserved) / 950) + "% reserved",
            ),
          ) +
          row(
            "Additional recurring spend",
            "No new paid services",
            pill("$0", "ok"),
          ),
      ),
      true,
    ) +
    box(
      "Session totals by start day",
      plot(days, "tokens") +
        row(
          "Seven days · " + num(week(0)),
          "Previous seven · " + num(week(7)) + " · observed sessions only",
        ) +
        row(
          "Escalations / failed assignments",
          "Recorded events only. Provider call failures unavailable.",
          pill(
            D.event.filter((x) => x.outcome === "ESCALATED").length +
              " / " +
              D.event.filter((x) => x.outcome === "FAILED").length,
          ),
        ),
    ) +
    box(
      "Usage by assignment",
      usage
        .map((u) => {
          const ev = D.event.filter((x) => x.session === u.session);
          return row(
            (ev[0]?.role || u.role) + " · " + u.model + " / " + u.effort,
            [...new Set(ev.map((x) => x.task))].join(", ") +
              " · " +
              date(u.start) +
              " · " +
              u.session +
              " · " +
              num(u.cached_input_tokens) +
              " cached",
            pill(
              num(u.input_tokens) + " in · " + num(u.output_tokens) + " out",
            ),
          );
        })
        .join("") +
        "<small>Shared sessions are counted once. Task splits unavailable for shared work.</small>",
    ) +
    box(
      "Visible catalog",
      Object.entries(signal("catalog") || {})
        .map(([m, levels]) => row(m, levels.join(" · ")))
        .join(""),
      stamp("catalog"),
    ) +
    box(
      "Configured assignments",
      Object.entries(D.pins)
        .map(([k, v]) => row(k, v))
        .join(""),
    ) +
    box(
      "Lab ledger",
      history
        .slice(0, 14)
        .map((r) =>
          row(
            r.day + " · " + r.model,
            num(r.accepted) +
              " accepted · " +
              num(r.declined) +
              " declined · " +
              num(r.input) +
              " in / " +
              num(r.output) +
              " out",
            pill(r.reserved + " reserved"),
          ),
        )
        .join(""),
    )
  );
}
// Escape all untrusted text first. Only two inline report conventions are supported.
function report(text) {
  return e(text)
    .replace(/^# (.+)$/gm, "<h3>$1</h3>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
}
let councilId = null;
const selectedCouncil = () =>
  D.councils.find((m) => m.id === councilId) || D.councils[0];
const finishedCouncil = () => D.councils.find((m) => m.status === "Completed");
const stageName = {
  analysis: "Independent analysis",
  challenge: "Peer challenge",
  resolution: "Resolution",
};
const meetingName = (m) =>
  ({
    daily: "Operations",
    weekly: "Executive meeting",
    monthly: "Business strategy",
  })[m.kind];
const stateTag = (s) =>
  pill(
    s,
    s === "Completed" || s === "Implemented" || s === "Reviewed"
      ? "ok"
      : ["Deferred", "Failed", "Blocked", "Unconfirmed", "Rejected"].includes(s)
        ? "warn"
        : "note",
  );
const totalTokens = (c) =>
  c.usage ? c.usage.input_tokens + c.usage.output_tokens : null;
function receipt(m, c) {
  const detail = Object.entries(c.answer || {})
    .filter(([k]) => k !== "proposals")
    .map(([k, v]) =>
      row(
        k,
        typeof v === "object"
          ? Object.entries(v)
              .map(
                ([id, line]) =>
                  id + " · " + (typeof line === "string" ? line : line.action),
              )
              .join("\n")
          : v,
      ),
    )
    .join("");
  return (
    '<div class="receipt">' +
    row(
      c.role + " · " + stageName[c.stage],
      date(c.at) +
        " · " +
        (c.seconds == null ? "Duration unavailable" : c.seconds + "s"),
      stateTag(c.status),
    ) +
    expand("Assignment", "<p>" + e(c.task) + "</p>") +
    row(
      c.tier + " · Requested " + c.requested + " / " + c.effort,
      "Observed model · " +
        (c.observed || "CLI did not report") +
        "\nRouting · " +
        Object.entries(c.rationale)
          .map(([k, v]) => k + " " + v)
          .join(" · ") +
        " · Escalations " +
        c.escalation,
    ) +
    row(
      "Execution",
      (c.session || "No session reported") +
        " · " +
        num(c.usage?.input_tokens) +
        " in · " +
        num(c.usage?.cached_input_tokens) +
        " cached · " +
        num(c.usage?.output_tokens) +
        " out\n" +
        (c.skills.length
          ? c.skills.join(", ")
          : "No Codex skill invocation recorded"),
    ) +
    (c.reason ? row("Issue", c.reason) : "") +
    detail +
    (c.stage !== "analysis"
      ? expand(
          "Dependencies supplied",
          m.calls
            .filter(
              (p) =>
                p.answer &&
                (p.stage === "analysis" ||
                  (c.stage === "resolution" && p.stage === "challenge")),
            )
            .map((p) => callButton(m, p, m.calls.indexOf(p)))
            .join(""),
        )
      : "") +
    (c.answer?.proposals ? backlog(m) : "") +
    expand(
      "Evidence supplied",
      c.fields.map((k) => expand(k, tree(m.evidence[k]))).join(""),
    ) +
    "</div>"
  );
}
function tree(value) {
  if (value == null || typeof value !== "object")
    return "<span>" + e(value) + "</span>";
  return (
    Object.entries(value)
      .map(([k, v]) =>
        v && typeof v === "object"
          ? expand(k, tree(v))
          : row(k, v ?? "Unavailable"),
      )
      .join("") || "<p>No observations</p>"
  );
}
function backlog(m) {
  if (!m?.backlog.length) return "";
  return (
    "<p>Estimated impact × confidence ÷ effort on 1–5 scales. Reach is unknown. Scores prioritize investigation.</p>" +
    m.backlog
      .map((p) =>
        expand(
          p.id + " · " + p.title + "  /  " + p.score,
          tree(p) +
            m.calls
              .filter((c) => c.answer?.challenges?.[p.id])
              .map((c) => row(c.role, c.answer.challenges[p.id]))
              .join(""),
        ),
      )
      .join("")
  );
}
function tasks(m = null) {
  const items = D.actions.filter((a) => !m || a.slot === m.id);
  return items.length
    ? box(
        "Decisions & follow-up",
        items
          .slice()
          .reverse()
          .map((a) =>
            expand(
              a.status + " · " + a.action,
              row(a.owner, "Due " + a.due + " · Follow-up " + a.review) +
                row("Reason", a.reason) +
                row("Alternative", a.alternative) +
                row("Measure", a.measure) +
                row("Reference", a.id) +
                (a.observations
                  ? expand("Observed follow-up", tree(a.observations))
                  : "") +
                a.history
                  .map((h) => row(h.status, h.detail, pill(date(h.at))))
                  .join(""),
            ),
          )
          .join(""),
      )
    : "";
}
function callButton(m, c, i) {
  return (
    '<button class="call" data-conference="' +
    D.councils.indexOf(m) +
    '" data-log="' +
    i +
    '">' +
    avatar(c.role) +
    "<span><b>" +
    e(c.role) +
    "</b><small>" +
    e(stageName[c.stage]) +
    " · " +
    date(c.at) +
    "</small></span>" +
    stateTag(c.status) +
    "</button>"
  );
}
function graph(m) {
  if (!m) return "";
  const columns = Object.entries(stageName)
    .map(([key, title], i) => {
      const stage = m.agenda.filter((x) => x.stage === key),
        prior = i
          ? m.agenda.filter((x) => x.stage === Object.keys(stageName)[i - 1])
          : [];
      const completed = stage.filter((x) =>
        m.calls.some((c) => c.stage === key && c.role === x.role && c.answer),
      ).length;
      return (
        '<div class="round"><small>0' +
        (i + 1) +
        " · " +
        completed +
        "/" +
        stage.length +
        "</small><h3>" +
        title +
        "</h3><small>" +
        (i
          ? "Requires all " + prior.length + " previous assessments"
          : "No peer input") +
        "</small>" +
        stage
          .map((x) => {
            const c = m.calls.findLast(
              (c) => c.stage === key && c.role === x.role,
            );
            return c
              ? '<button class="node" data-conference="' +
                  D.councils.indexOf(m) +
                  '" data-log="' +
                  m.calls.indexOf(c) +
                  '"><b>' +
                  e(x.role) +
                  "</b>" +
                  stateTag(c.status) +
                  "</button>"
              : '<div class="node"><span>' +
                  e(x.role) +
                  "</span>" +
                  pill("Waiting") +
                  "</div>";
          })
          .join("") +
        "</div>"
      );
    })
    .join('<div class="turn">' + icon("arrow") + "</div>");
  return box(
    "Meeting dependencies",
    '<div class="rounds">' +
      columns +
      "</div>" +
      expand(
        "Chronological execution log · " + m.calls.length,
        m.calls.map((c, i) => callButton(m, c, i)).join(""),
      ),
    stateTag(m.status) +
      link("meetings", meetingName(m) + " · " + m.id.slice(0, 10)),
  );
}
function briefReport(text) {
  // Show the exact cited version next to the short reading view.
  return text
    .replace(/\s*\[(?:[a-zA-Z]+[.])[^[\]]*(?:\[\d+\][^\]]*)?\]/g, "")
    .split(/\n\n+/)
    .map((part) => {
      const lines = part.split("\n");
      const heading =
        lines.length > 1 && lines[0].length < 72
          ? "<h3>" + e(lines.shift()) + "</h3>"
          : "";
      return heading + "<p>" + report(lines.join("\n")) + "</p>";
    })
    .join("");
}
function conference(m) {
  if (!m) return "";
  const done = m.calls.filter((x) => x.answer),
    final = done.find((x) => x.stage === "resolution")?.answer;
  const elapsed = m.ended
    ? Math.round((Date.parse(m.ended) - Date.parse(m.started)) / 60000) +
      " min elapsed"
    : "No closing record";
  const consumption = m.calls
    .filter((x) => x.usage)
    .reduce((n, c) => n + totalTokens(c), 0);
  return (
    pair(
      box(
        meetingName(m),
        "<small>" +
          date(m.started || m.queued) +
          " · " +
          elapsed +
          "</small>" +
          '<div class="meetingstat">' +
          [
            [new Set(done.map((c) => c.role)).size, "Participants"],
            [done.length + " / " + m.agenda.length, "Contributions"],
            [consumption ? num(consumption) : "—", "Reported tokens"],
          ]
            .map(
              ([n, k]) =>
                "<div><b>" + e(n) + "</b><small>" + k + "</small></div>",
            )
            .join("") +
          "</div>" +
          (m.status === "Completed" && final
            ? '<article lang="uk">' +
              briefReport(final.report) +
              "</article>" +
              expand(
                "Звіт із посиланнями на докази",
                '<article lang="uk">' + report(final.report) + "</article>",
              ) +
              expand(
                "30 днів · план дій",
                '<article lang="uk">' + report(final.plan30) + "</article>",
              ) +
              expand(
                "Розбіжності та попередні рішення",
                row("Розбіжності", final.dissent) +
                  row("Результати", final.priorOutcomes),
              )
            : '<p class="hint">' +
              e(m.reason || "No final report. Refresh to see saved progress.") +
              "</p>"),
        stateTag(m.status),
      ),
      box(
        "Meeting history",
        D.councils
          .map(
            (x, i) =>
              '<button class="navbutton ' +
              (x === m ? "active" : "") +
              '" data-council="' +
              i +
              '"><div>' +
              meetingName(x) +
              "<small>" +
              e(x.id) +
              "</small></div>" +
              stateTag(x.status) +
              "</button>",
          )
          .join("") +
          row(
            "Automation",
            "Warsaw time · Mac login required. Missed slots resume after wake.",
          ) +
          link("factory", "Inspect handoffs") +
          (done.length
            ? expand(
                "Requested models",
                [...new Set(done.map((c) => c.requested))]
                  .map((k) =>
                    row(
                      k,
                      "Ephemeral CLI · effective model unreported",
                      pill(
                        done.filter((c) => c.requested === k).length + " calls",
                      ),
                    ),
                  )
                  .join(""),
              )
            : "") +
          (final
            ? expand(
                "CEO decisions",
                D.actions
                  .filter(
                    (a) =>
                      a.slot === m.id && a.disposition === "propose to CEO",
                  )
                  .map((a) => row(a.action, a.reason, stateTag(a.status)))
                  .join("") || "<p>No owner requests</p>",
              )
            : ""),
      ),
    ) +
    box(
      "Participants & discussion",
      expand(
        "Agenda",
        m.agenda.map((x) => row(stageName[x.stage], x.role)).join(""),
      ) +
        m.calls.map((c, i) => callButton(m, c, i)).join("") +
        (m.evidence ? expand("Frozen evidence", tree(m.evidence)) : ""),
      pill(m.calls.length + " attempts"),
    ) +
    (m.backlog.length ? box("Product opportunities", backlog(m)) : "") +
    tasks(m)
  );
}
function discover() {
  const d = signal("inventory");
  if (!d) return "";
  const m = D.councils.find((m) => m.backlog.length);
  return (
    (m ? box("Prioritized product backlog", backlog(m), pill(m.id)) : "") +
    box(
      "Product inventory",
      "<p>Source and documentation checks · " +
        date(d.checked) +
        "</p>" +
        d.features
          .map((f) =>
            expand(
              f.label + " · " + f.coverage,
              f.evidence.map((v) => row("Matched", v)).join("") +
                f.gap.map((v) => row("Unconfirmed", v)).join(""),
            ),
          )
          .join("") +
        expand("Known gaps", tree(d.gaps)) +
        expand("Earlier decisions", tree(d.prior_rejections)),
    ) +
    box(
      "AI search & discovery",
      "<p>Public observations · no inferred ranking, referrals or customer demand</p>" +
        expand("Live checks", tree(d.live)) +
        expand("Intent queries", tree(d.search_queries)) +
        expand("Competitor listing claims", tree(d.competitors)) +
        expand("Opportunity hypotheses", tree(d.opportunities)) +
        expand(
          "Dated sources · " + d.as_of,
          d.sources
            .filter((x) => /^https:\/\//.test(x.url))
            .map(
              (x) =>
                '<p><a rel="noreferrer" class="link" href="' +
                e(x.url) +
                '">' +
                e(x.title) +
                " ↗</a></p>",
            )
            .join(""),
        ),
    )
  );
}
function strategy() {
  const m = D.councils.find(
    (m) => m.lab || m.calls.some((c) => c.answer?.marketing),
  );
  if (!m) return "";
  const output = m.followupPlan || m.lab;
  const recommendations =
    m.calls.find((c) => c.answer?.marketing)?.answer.marketing || {};
  return box(
    "Studio strategy",
    Object.values(recommendations)
      .map((v, i) => row("Experiment " + (i + 1), v))
      .join("") +
      row(
        "Director",
        m.calls.find((c) => c.answer?.experimentReason)?.answer
          .experimentReason || "Awaiting resolution",
      ) +
      (output
        ? expand(
            "Private Lab exchange · " + output.plan.package_id,
            row(
              "Format order",
              output.initial.join(", ") + " → " + output.selected.join(", "),
            ) +
              output.plan.drafts
                .map((d) => row(d.hook_type, d.text, pill(d.approval_state)))
                .join("") +
              "<p>Local planning only. No live queue changes.</p>",
          )
        : ""),
    link("meetings", "Discussion"),
  );
}
function resources() {
  const calls = D.councils.flatMap((m) =>
    m.calls.map((c) => ({ ...c, meeting: m.id, day: c.at.slice(0, 10) })),
  );
  const by = (key) =>
    [...new Set(calls.map((x) => x[key]))]
      .map((k) => {
        const list = calls.filter((c) => c[key] === k),
          reported = list.filter((c) => c.usage);
        return row(
          k,
          list.length +
            " attempts · " +
            reported.length +
            " receipts · " +
            list.filter((c) => c.status === "Failed").length +
            " failed",
          pill(
            reported.length
              ? num(reported.reduce((n, c) => n + totalTokens(c), 0)) +
                  " tokens"
              : "Unknown",
          ),
        );
      })
      .join("");
  return box(
    "Veil · meeting budget",
    row(
      "Reserved for interactive work",
      "At least " +
        (100 - D.limits.primary) +
        "% of the short window and " +
        (100 - D.limits.secondary) +
        "% of the long window at dispatch. In-flight usage may overlap.",
    ) +
      row(
        "Daily thresholds",
        D.limits.callsPerDay +
          " attempts · " +
          num(D.limits.tokensPerDay) +
          " observed tokens",
        pill(
          D.councils.filter((m) => m.status === "Deferred").length +
            " deferred",
          "warn",
        ),
      ) +
      expand("Meeting usage", by("meeting")) +
      expand("UTC daily trend", by("day")) +
      row(
        "Escalated calls",
        calls.filter((c) => c.escalation).length +
          " of " +
          calls.length +
          " attempts in displayed history",
      ) +
      expand("By participant", by("role")) +
      expand("By requested model", by("requested")) +
      "<p>Ephemeral CLI usage is separate from local session logs. Effective models are shown only when reported.</p>",
  );
}

function meetings() {
  const active = D.meeting.find((x) => x.id === meetingId) || D.meeting[0];
  return (
    head(
      "Meeting room",
      "Warsaw · Daily 08:00 · Monday 09:00 · First of month 10:00",
    ) +
    conference(selectedCouncil()) +
    `<h2 class="dept">Evidence archive · collection and prior reports</h2><p class="hint">Local calendar · ${D.due.length} pending · Late runs use the actual observation date. ${e(D.due.join(", "))}</p><div class="section"></div>` +
    pair(
      box(
        active?.title || "Briefing",
        active
          ? `<small>${e(active.source)} · ${date(active.at)}${active.delayed ? " · delayed" : ""}</small><article lang="uk">${report(active.report)}</article>`
          : "",
      ),
      box(
        "History",
        D.meeting
          .map(
            (m, i) =>
              `<button class="navbutton ${m === active ? "active" : ""}" data-meeting="${i}"><div>${e(m.title)}<small>${e(m.date)}</small></div>${icon("arrow")}</button>`,
          )
          .join(""),
      ),
    )
  );
}
function analytics() {
  return (
    head(
      "Product analytics",
      "App Store Connect · observed values only. TestFlight submissions do not measure production reliability.",
    ) +
    stats([
      ["Review average", rating(), "From written reviews"],
      ["Reviews", num(signal("reviews")?.count), "App Store"],
      ["Beta feedback", num(signal("feedback")?.count), "TestFlight"],
      [
        "Crash submissions",
        num(signal("betaCrashes")?.count),
        "TestFlight only",
      ],
    ]) +
    pair(
      box(
        "Commercial signals",
        Object.entries({
          downloads: "Downloads",
          impressions: "Impressions",
          productPageViews: "Product page views",
          conversionRate: "Conversion rate",
          trialStarts: "Trial starts",
          trialConversions: "Trial conversions",
          renewals: "Renewals",
          cancellations: "Cancellations",
          proceedsUSD: "Proceeds · USD",
          conversions: "Conversions",
          subscriptions: "Subscriptions",
          subscriptionStarts: "Subscription starts",
          purchases: "Purchases",
          installations: "Installations",
          appUnits: "App units",
          refundsUSD: "Refunds · USD",
          revenueUSD: "Revenue · USD",
          crashes: "Production crashes",
        })
          .map(([k, label]) => {
            const v = D.metric
              .filter((x) => x.metric === k)
              .sort((a, b) => a.date.localeCompare(b.date))
              .at(-1);
            return row(
              label,
              v ? v.date + " · " + v.source : "",
              pill(v ? num(v.value) : "Unavailable"),
            );
          })
          .join("") + stamp("analyticsRequests"),
      ),
      box(
        "Store versions",
        (signal("versions") || [])
          .map((v) =>
            row("Version " + v.version, "", pill(v.state.replaceAll("_", " "))),
          )
          .join("") + stamp("versions"),
      ),
      true,
    ) +
    box(
      "Apple reports",
      row(
        "Sales & Trends",
        D.signals.appleSales?.error ||
          (signal("appleSales")
            ? "Aggregate summary delivered"
            : "Unavailable"),
      ) +
        row(
          "Performance metrics",
          signal("applePerformance")?.series
            ? signal("applePerformance").series + " series"
            : "No product series available",
        ) +
        row(
          "Analytics Reports API",
          D.apple.analyticsReports.error || "Status of the latest request",
          stateTag(D.apple.analyticsReports.status),
        ) +
        expand(
          "Release coverage and limitations",
          tree(D.apple.releaseComparisons) + tree(D.apple.limitations),
        ),
    ) +
    box(
      "Release impact",
      D.impact
        .map((r) =>
          row(
            r.id + " · " + r.days + " days · " + r.metric,
            r.hypothesis +
              " · " +
              num(r.before) +
              " → " +
              num(r.after) +
              " · review " +
              r.followup,
            pill(r.assessment),
          ),
        )
        .join("") ||
        "<p>Awaiting a confirmed release date, hypothesis and comparable 7, 14 and 30-day windows.</p>",
    ) +
    discover() +
    box(
      "Country & territory",
      D.apple.importedMetrics
        .filter((m) => m.source.includes("/"))
        .slice(-40)
        .map((m) =>
          row(m.source, m.date + " · " + m.metric, pill(num(m.value))),
        )
        .join("") || "<p>Awaiting an aggregate territory export.</p>",
    ) +
    box(
      "Imported daily totals",
      D.metric
        .slice(-20)
        .reverse()
        .map((m) =>
          row(m.metric, m.date + " · " + m.source, pill(num(m.value))),
        )
        .join(""),
    )
  );
}
function growth() {
  return (
    head(
      "Growth Lab",
      "Read-only observations · existing publication controls stay in the protected Lab",
      `<a class="btn" href="https://vail-threads-growth-review.veil-38f.workers.dev/">Open Growth Lab ↗</a>`,
    ) +
    stats([
      ["Published", num(health.published), "All recorded posts"],
      ["Upcoming", num(health.upcoming), "Approved schedule"],
      ["Proposals", num(health.proposed), "Private inventory"],
      ["Exceptions", num(health.exceptions), "Failed or ambiguous"],
    ]) +
    strategy() +
    box(
      "Format and audience evidence",
      expand("Mature posts · 72 hours", tree(lab.formats)) +
        expand("Follower snapshots and store link clicks", tree(lab.audience)) +
        expand("Community observations", tree(lab.community)),
    ) +
    pair(
      chart(),
      box(
        "Operations",
        row(
          "Dispatch pause",
          date(health.checked),
          pill(
            health.paused == null ? "Unknown" : health.paused ? "On" : "Off",
          ),
        ) +
          row("Last post", date(health.lastPost)) +
          row("Worker deployment", date(signal("worker")?.latest)) +
          row("Last Lab analysis", date(health.lastRun)) +
          stamp("growth"),
      ),
    ) +
    box(
      "Matched experiments",
      (lab.trials || [])
        .map((t, i) =>
          row(
            "Experiment " + (i + 1),
            t.status,
            pill(num(t.pairs) + " / 12 pairs"),
          ),
        )
        .join(""),
    ) +
    box(
      "Mature cohorts",
      D.cohorts
        .map((c) =>
          row(
            c.h + "h · " + c.start + " – " + c.end,
            num(c.valid) + " valid / " + num(c.posts) + " published · UTC",
            pill(num(c.views) + " views · " + num(c.actions) + " actions"),
          ),
        )
        .join("") +
        "<p>Publication cohorts are observational. Actions do not measure acquisition.</p>",
    )
  );
}
function decisions() {
  return (
    head(
      "Decision journal",
      "Reopen a settled decision when new evidence changes the tradeoff.",
    ) +
    tasks() +
    box(
      "Decision history",
      D.decision
        .slice()
        .reverse()
        .map((d) =>
          expand(
            d.decision.slice(0, 145),
            row("Decision", d.decision) +
              `<small>${e(d.role)} · ${e(d.date)} · ${e(d.id)}</small>` +
              [
                "evidence",
                "alternatives",
                "recommendation",
                "impact",
                "review",
                "outcome",
              ]
                .map((k) => row(k.toUpperCase(), d[k]))
                .join(""),
          ),
        )
        .join(""),
    ) +
    box(
      "Lessons & follow-up",
      D.issue
        .map((i) =>
          row(i.problem, i.lesson + " " + i.action, verdict(i.status)),
        )
        .join(""),
    )
  );
}
function skills() {
  return (
    head(
      "Skills library",
      "Repository skills · invocation and catalog presence are tracked separately",
    ) +
    box(
      "Installed workflows",
      Object.entries(D.skills)
        .map(([name, desc]) => {
          const usage = D.skill.filter((s) => s.name === name).at(-1);
          return expand(
            name,
            `<p>${e(desc)}</p><small>${e(
              D.roles
                .filter((r) => r.skills.includes(name))
                .map((r) => r.name)
                .join(" · "),
            )}</small>` +
              row(
                "Last verified use",
                usage
                  ? date(usage.at) + " · " + usage.evidence
                  : "No recorded invocation",
                pill(usage ? "Observed" : "Installed", usage ? "ok" : ""),
              ),
          );
        })
        .join(""),
      pill(Object.keys(D.skills).length + " installed"),
    )
  );
}
function inbox() {
  return (
    head("CEO inbox", "Only decisions that require the owner") +
    box(
      "Open decisions",
      open("inbox")
        .map((i) => row(i.decision, i.role + " · " + i.reason + " · " + i.id))
        .join("") || "<p>No decisions awaiting your approval.</p>",
    )
  );
}
function render() {
  if (!D) return;
  const key = location.hash.slice(1);
  view = Object.hasOwn(pages, key) ? key : "overview";
  const main = $("main");
  $("where").textContent = pages[view];
  document.title = pages[view] + " · Studio OS";
  $("nav").innerHTML = Object.entries(pages)
    .map(
      ([k, v], i) =>
        ([
          "Workspace",
          null,
          null,
          null,
          null,
          "Business",
          null,
          null,
          "Library",
          null,
        ][i]
          ? `<h2>${i === 0 ? "Workspace" : i === 5 ? "Business" : "Library"}</h2>`
          : "") +
        `<a href="#${k}" ${k === view ? 'aria-current="page"' : ""}>${icon(k)}${v}</a>`,
    )
    .join("");
  main.dataset.view = view;
  const observed = D.signals.growth?.at;
  const issues = Object.entries(D.signals)
    .filter(([, v]) => v.error || Date.now() - Date.parse(v.at) > 86400000)
    .map(([k]) => k);
  main.innerHTML =
    {
      overview,
      factory,
      engineering,
      models,
      meetings,
      analytics,
      growth,
      decisions,
      skills,
      inbox,
    }[view]() +
    `<div class="foot">Local workspace · Growth snapshot ${date(observed)} · Read-only<br>${issues.length ? "Unavailable or older than 24h · " + e(issues.join(", ")) : ""}</div>`;
  if (
    issues.some(
      (k) => !["analyticsRequests", "appleAnalytics", "appleSales"].includes(k),
    )
  )
    main.insertAdjacentHTML(
      "afterbegin",
      `<p class="hint">Last saved observations · check freshness for ${e(issues.join(", "))}</p>`,
    );
  if ($("task"))
    $("task").onchange = (ev) => {
      taskId = ev.target.value;
      eventIndex = null;
      render();
      $("task").focus();
    };
}
function show(title, body) {
  $("detailtitle").textContent = title;
  $("body").innerHTML = body;
  if (!$("detail").open) $("detail").showModal();
}
function person(i) {
  const r = D.roles[i],
    events = D.event.filter((x) => x.role === r.name);
  show(
    r.name,
    `<p>${e(r.authority)}</p><div class="tags">${r.skills.map((s) => pill(s, "note")).join("")}</div>` +
      row("Configured role", r.agent + " · " + D.pins[r.agent]) +
      row("Inputs", r.inputs) +
      row("Acceptance", r.acceptance) +
      row("Access", r.access) +
      row("Escalate", r.escalate) +
      D.decision
        .filter((x) => x.role === r.name)
        .map((d) => row("Decision", d.decision))
        .join("") +
      D.councils
        .map((m) =>
          m.calls
            .map((c, i) => (c.role === r.name ? callButton(m, c, i) : ""))
            .join(""),
        )
        .join("") +
      `<h2>Execution history</h2>${
        events
          .reverse()
          .map((x) =>
            expand(x.task + " · " + x.stage + " · " + x.outcome, evidence(x)),
          )
          .join("") || "<p>Idle · no recorded assignments.</p>"
      }`,
  );
}
function search() {
  if (!D) return;
  show(
    "Search",
    '<input id="query" aria-label="Find a section or specialist" placeholder="Find a section or specialist"><div id="results"></div>',
  );
  const q = $("query");
  q.focus();
  q.oninput = () => {
    const hit = (v) => v.toLowerCase().includes(q.value.toLowerCase());
    $("results").innerHTML =
      Object.entries(pages)
        .filter(([, v]) => hit(v))
        .map(([k, v]) => `<a class="navbutton" href="#${k}">${v}${icon(k)}</a>`)
        .join("") +
        D.roles
          .map((r, i) =>
            hit(r.name)
              ? `<button class="navbutton" data-person="${i}">${e(r.name)}</button>`
              : "",
          )
          .join("") || "<p>No matches</p>";
  };
  q.oninput();
}
function menu(open) {
  $("rail").classList.toggle("open", open);
  $("menu").setAttribute("aria-expanded", String(open));
}
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("button,a");
  if (!ev.target.closest("aside") && b !== $("menu")) menu(false);
  if (!b) return;
  if (b.tagName === "A") {
    menu(false);
    $("detail").close();
  }
  const d = b.dataset;
  if (d.council != null) {
    councilId = D.councils[Number(d.council)].id;
    render();
    $("main").focus();
  }
  if (d.log != null) {
    const m = D.councils[Number(d.conference)],
      c = m.calls[Number(d.log)];
    show(stageName[c.stage], receipt(m, c));
  }
  if (d.person != null) person(Number(d.person));
  if (d.step != null) {
    eventIndex = Number(d.step);
    render();
    document.querySelector('[data-step="' + eventIndex + '"]').focus();
  }
  if (d.hours) {
    windowHours = Number(d.hours);
    render();
    document.querySelector('[data-hours="' + windowHours + '"]').focus();
  }
  if (d.meeting != null) {
    meetingId = D.meeting[Number(d.meeting)].id;
    render();
    $("main").focus();
  }
});
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") menu(false);
  if ((ev.ctrlKey || ev.metaKey) && ev.key === "k") {
    ev.preventDefault();
    search();
  }
});
$("close").onclick = () => $("detail").close();
$("menu").onclick = () => menu(!$("rail").classList.contains("open"));
$("search").insertAdjacentHTML("afterbegin", icon("search", 15));
$("search").onclick = search;
$("refresh").innerHTML = icon("refresh");
$("theme").innerHTML = icon("theme");
const root = document.documentElement;
root.dataset.tone =
  localStorage.tone ||
  (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
$("theme").onclick = () => {
  localStorage.tone = root.dataset.tone =
    root.dataset.tone === "dark" ? "light" : "dark";
};
async function load() {
  try {
    const res = await fetch("/data", { cache: "no-store" });
    if (!res.ok) throw Error();
    D = await res.json();
    gh = signal("github") || {};
    runs = gh.runs || [];
    lab = signal("growth") || {};
    health = lab.health || {};
    render();
  } catch {
    $("main").innerHTML =
      '<section class="panel"><h2 role="alert">Local records unavailable</h2><p>Check that Studio OS is running on this Mac.</p><button class="btn" id="retry">Reload records</button></section>';
    $("retry").onclick = load;
  }
}
$("refresh").onclick = load;
window.addEventListener("hashchange", () => {
  if (location.hash === "#main") return;
  render();
  $("main").focus({ preventScroll: true });
  scrollTo(0, 0);
});
load();

// Refresh active records without interrupting keyboard navigation or an open receipt.
setInterval(() => {
  if (
    !D ||
    document.hidden ||
    $("detail").open ||
    document.querySelector("main details[open]") ||
    $("main").contains(document.activeElement)
  )
    return;
  if (
    D.councils.some((m) =>
      ["Waiting", "Running", "Reviewing", "Deferred"].includes(m.status),
    )
  )
    load();
}, 30000);
