"use strict";
// Views share a single read snapshot. Only an explicit confirmation reaches the worker.
let factoryView = "Organization",
  roomView = "Executive summary",
  department = "",
  zoom = 100,
  replayId = "",
  cursor = 0,
  timer = null,
  filterText = "",
  range = 30,
  journalStatus = "",
  journalSort = "Newest",
  thread = "",
  liveConnected = true,
  syncedAt = 0,
  refreshing = false;
const collapsed = new Set();
const registry = (name) => D.roles.find((r) => r.name === name);
const commandsList = () => D.commands?.jobs || [];
const active = (s) =>
  ["running", "reviewing", "queued", "waiting", "deferred", "blocked"].includes(
    s?.toLowerCase(),
  );
const running = (s) => ["running", "reviewing"].includes(s?.toLowerCase());
const canceled = (s) =>
  [
    "failed",
    "blocked",
    "rejected",
    "changes_requested",
    "deferred",
    "unconfirmed",
  ].includes(s?.toLowerCase());
const titleText = (v) =>
  String(v || "")
    .replace(
      /^(?:a-[a-f\d]{12}|[A-Z]+-\d+|\d{4}-\d\d-\d\d\/[\w-]+)\s*[·:•—-]?\s*/i,
      "",
    )
    .replace(/\ba-[a-f\d]{12}\b\s*[—·-]?\s*/gi, "")
    .trim() || "Рішення команди";
const groupOf = (name) => registry(name)?.department || "Executive";
const pins = (r) => D.pins[r.agent] || "Unavailable";
const profileType = (r) =>
  r.agent === "root"
    ? "Coordinator specialization"
    : {
          CTO: "cto",
          "UI/UX Designer": "designer",
          "QA Engineer": "qa",
          "Independent Code Reviewer": "reviewer",
          "Engineering Lead": "engineering_lead",
        }[r.name] === r.agent
      ? "Dedicated profile"
      : "Shared profile · " + r.agent;
const btn = (text, data, primary = false) =>
  `<button class="${primary ? "btn" : "quiet"}" ${data}>${e(text)}</button>`;
const tag = (s) =>
  pill(
    s,
    canceled(s)
      ? "warn"
      : running(s)
        ? "note"
        : [
              "completed",
              "approved",
              "measured",
              "reviewed",
              "implemented",
              "ok",
            ].includes(s?.toLowerCase())
          ? "ok"
          : "",
  );
const tabs = (labels, chosen, k) =>
  `<div class="switch" aria-label="${k}">${labels.map((v) => `<button data-${k}="${e(v)}" aria-pressed="${chosen === v}">${e(v)}</button>`).join("")}</div>`;
const opts = (a, v) =>
  a
    .map(
      ([k, t]) =>
        `<option value="${e(k)}" ${v === k ? "selected" : ""}>${e(t)}</option>`,
    )
    .join("");
const group = (key, values) => {
  let o = new Map();
  for (const x of values) {
    let k = key(x);
    if (!o.has(k)) o.set(k, []);
    o.get(k).push(x);
  }
  return [...o];
};
const uniq = (a) => [...new Set(a)];
const sum = (a, f) => a.reduce((n, x) => n + (f(x) || 0), 0);
const duration = (seconds) =>
  Number.isFinite(seconds)
    ? (seconds >= 60 ? Math.floor(seconds / 60) + "m " : "") +
      Math.floor(seconds % 60) +
      "s"
    : "—";
const elapsed = (c) =>
  c.seconds != null
    ? duration(c.seconds)
    : running(c.status)
      ? `<time data-since="${e(c.at)}">${duration((Date.now() - Date.parse(c.at)) / 1000)}</time>`
      : "—";
const byTime = (a, b) => String(b.at || "").localeCompare(a.at || "");
function portrait(name, kind = "") {
  const r = registry(name);
  if (!r && name !== "Maksym") return "";
  return `<button type="button" class="portrait ${kind}" ${r ? 'data-person="' + D.roles.indexOf(r) + '"' : "data-founder"} aria-label="Profile · ${e(name)}" title="${e(name)}">${face(name)}</button>`;
}
function face(name) {
  let r = registry(name);
  return `<img class="face" decoding="sync" alt="" src="${r ? "/avatars/" + r.portrait + ".webp" : "/founder.svg"}">`;
}
function people(names) {
  return `<div class="people">${uniq(names)
    .map((x) => portrait(x))
    .join("")}</div>`;
}
function allCalls() {
  return [
    ...D.councils.flatMap((m) =>
      m.calls.map((c, index) => ({
        ...c,
        source: m.id,
        subject: meetingName(m),
        index,
      })),
    ),
    ...commandsList().flatMap((j) =>
      j.results.map((c, index) => ({
        ...c,
        requested: c.requested || c.model,
        source: j.id,
        subject: j.text,
        index,
      })),
    ),
  ].sort(byTime);
}
function badge(name) {
  let c = allCalls().find((x) => x.role === name && running(x.status)),
    task =
      commandsList().find(
        (j) =>
          active(j.status) &&
          j.sequence.some(
            (s) =>
              s.name === name &&
              !j.results.some(
                (t) => t.role === name && t.stage === s.stage && t.answer,
              ),
          ),
      ) ||
      D.councils.find(
        (m) =>
          active(m.status) &&
          m.agenda.some(
            (s) =>
              s.role === name &&
              !m.calls.some(
                (t) => t.answer && t.role === name && t.stage === s.stage,
              ),
          ),
      );
  return !liveConnected
    ? "Offline"
    : c
      ? c.stage === "challenge"
        ? "Reviewing"
        : "Running"
      : task
        ? running(task.status)
          ? "Waiting"
          : task.status
        : "Idle";
}
const ownerButton = (
  label,
  role,
  mode = "ask",
  context = "",
  op = "run",
  aid = "",
) =>
  btn(
    label,
    `data-compose="${e(role || "")}" data-context="${e(context)}" data-intent="${op}" data-mode="${mode}" data-action-id="${e(aid)}"`,
  );
function profileTile(r, large = false) {
  let status = badge(r.name);
  return `<button data-person="${D.roles.indexOf(r)}" class="member ${large ? "large" : ""}"><span class="portrait">${face(r.name)}<i class="presence ${running(status) ? "now" : canceled(status) ? "down" : ""}"></i></span><span><b>${e(r.displayName)}</b><span class="roleName">${e(r.name)}</span><small>${e(pins(r).split(" · ")[0].replace(/^gpt-/i, ""))} · ${e(status)}</small>${large ? "<small>" + e(profileType(r)) + "</small>" : ""}</span></button>`;
}
function org() {
  const departments = group((r) => r.department, D.roles),
    teams = departments.filter(([d]) => !department || department === d);
  return `<div class="toolbar"><label>Department <select id="dept">${opts([["", "All departments"], ...departments.map(([k]) => [k, k])], department)}</select></label><div class="tools">${btn("Zoom out", 'data-zoom="-10" aria-label="Zoom out"')}${btn(zoom + "%", 'data-zoom="0" aria-label="Reset zoom"')}${btn("Zoom in", 'data-zoom="10" aria-label="Zoom in"')}</div></div>
 <div class="orgpad" tabindex="0" aria-label="Organization. Drag or use arrow keys to pan"><div class="orgtree">
 <div class="orgtop"><button data-founder class="chief">${face("Maksym")}<span><b>Maksym</b><small>CEO & Founder</small></span></button><span class="stem"></span>
 ${profileTile(D.roles[0])}</div>
 <div class="branches ${teams.length === 1 ? "one" : ""}">${teams.map(([d, rs]) => `<section class="branch"><button class="branchTitle" aria-expanded="${!collapsed.has(d)}" data-dept="${e(d)}">${e(d)}<small>${rs.length} ${collapsed.has(d) ? "＋" : "−"}</small></button>${collapsed.has(d) ? "" : rs.map((r) => (r.name === "Studio Director" ? `<p>${e(r.focus)}</p>` : profileTile(r))).join("")}</section>`).join("")}</div>
 </div></div><div class="legend">${pill("Idle")} ${pill("Running", "note")} ${pill("Deferred or blocked", "warn")} Assigned profiles are defaults. Select a specialist for execution evidence.</div>`;
}
function gallery() {
  return `<div class="gallery">${D.roles.map((r) => profileTile(r, true)).join("")}</div>`;
}
function person(i) {
  const r = D.roles[i];
  if (!r) return;
  const calls = allCalls().filter((x) => x.role === r.name),
    last = calls.find((c) => c.answer),
    events = D.event.filter((x) => x.role === r.name).reverse(),
    observed = [...calls, ...events].sort(byTime).find((x) => x.observed);
  const decisions = D.actions.filter(
    (a) => a.owner === r.name && !a.duplicateOf,
  );
  const assigned = commandsList().filter(
    (j) => active(j.status) && j.sequence.some((s) => s.name === r.name),
  );
  show(
    r.name,
    `<div class="profile">${face(r.name)}<div><small>${e(r.department)} · AI</small><h2>${e(r.displayName)}</h2><b>${e(r.name)}</b> ${tag(badge(r.name))} ${pill(profileType(r))}</div></div><p>${e(r.focus)}</p>
 ${last ? row("Останній результат", plainSummary(last.answer.recommendation || last.answer.finding || last.answer.report, 135, last.role)) : ""}
 <button class="linebutton moreProfile" data-more-profile>Модель, внески й рішення ↓</button>
 <div class="tools">${[
   ["Ask", "ask"],
   ["Assessment", "assessment"],
   ["Second opinion", "opinion"],
   ["Assign", "task"],
   ["Review", "review"],
 ]
   .map(([label, mode]) => ownerButton(label, r.name, mode))
   .join("")}</div>` +
      `<div class="personStats">${[
        ["Внески", calls.filter((c) => c.answer).length],
        ["Рішення", decisions.length],
        ["Схвалення", events.filter((x) => x.outcome === "APPROVED").length],
      ]
        .map(([k, v]) => `<span><b>${v}</b>${k}</span>`)
        .join("")}</div>` +
      '<div id="profile-work" tabindex="-1"></div>' +
      expand(
        "Модель і ресурси",
        row("Assigned profile", pins(r)) +
          row(
            "Last observed model",
            observed
              ? observed.observed + " · " + observed.effort
              : "Serving model unavailable",
          ) +
          row(
            "Meeting & command tokens",
            calls.some((x) => x.usage)
              ? num(sum(calls, totalTokens))
              : "No usage reported",
          ) +
          "<p>" +
          e(routeText(last?.tier)) +
          "</p>",
      ) +
      expand(
        "Responsibilities & skills",
        row("Required inputs", r.inputs) +
          row("Acceptance", r.acceptance) +
          row("Access", r.access) +
          row("Escalation", r.escalate) +
          r.skills.map((k) => row(k, D.skills[k])).join(""),
      ) +
      (assigned.length
        ? box("Current assignments", assigned.map(jobLink).join(""))
        : "") +
      (last ? box("Latest contribution", contribution(last, false)) : "") +
      expand(
        "Рішення й результати · " + decisions.length,
        decisions.map(actionDetail).join("") || "Немає записаних рішень.",
      ) +
      expand(
        "Collaboration · " + calls.length,
        calls
          .map(
            (c) =>
              `<div class="compact">${callLink(c)}${people(
                allCalls()
                  .filter((x) => x.source === c.source && x.role !== r.name)
                  .map((x) => x.role),
              )}</div>`,
          )
          .join("") || "No contributions",
      ) +
      expand(
        "Engineering history · " + events.length,
        events
          .map((x) =>
            expand(x.stage + " · " + x.outcome, evidence(x) + images(x)),
          )
          .join("") || "No assignments",
      ),
  );
}
function images(x) {
  return (x.images || [])
    .filter((f) => D.images.includes(f))
    .map((f) => `<a class="link" href="/evidence/${e(f)}">${e(f)} ↗</a>`)
    .join(" ");
}
function callLink(c) {
  return `<button class="linebutton" data-source="${e(c.source)}" data-idx="${c.index}"><b>${e(subject(c.subject))}</b><small>${date(c.at)} · ${e(stageName[c.stage] || c.stage)} · ${e(c.status)}</small></button>`;
}
function jobLink(j) {
  return `<button class="linebutton" data-job="${e(j.id)}"><b>${e(subject(j.text))}</b><small>${date(j.created)} · ${j.results.filter((c) => c.answer).length} / ${j.sequence.length} · ${e(j.status)}</small></button>`;
}
function handoffs() {
  const finished = roomItems().find(
    (m) =>
      m.calls.some((c) => c.answer && c.stage === "resolution") &&
      m.calls.some((c) => c.answer && c.stage === "challenge"),
  );
  if (!finished) return "";
  const stages = [
    ["analysis", "Assessments"],
    ["challenge", "Challenge"],
    ["resolution", "Resolution"],
  ];
  return box(
    "Остання передача роботи",
    '<div class="handoffs">' +
      stages
        .map(([k, label]) => {
          const roles = finished.calls
            .filter((c) => c.stage === k && c.answer)
            .map((c) => c.role);
          const done = finished.calls.filter((c) => c.stage === k && c.answer);
          return `<div><small>${label} · ${done.length}</small>${people(roles)}<div class="phaseLinks">${done.map((c) => `<button data-source="${e(finished.id)}" data-idx="${finished.calls.indexOf(c)}">${e(alias(c.role))}</button>`).join(" · ")}</div></div>`;
        })
        .join(icon("arrow")) +
      "</div>",
    btn("Replay", `data-replay="${e(finished.id)}"`),
  );
}
function live() {
  let list = commandsList(),
    ongoing = list.filter((j) => active(j.status)),
    meetings = D.councils.filter((m) => active(m.status)),
    calls = allCalls().filter(
      (x) =>
        (running(x.status) || canceled(x.status)) &&
        (ongoing.some((j) => j.id === x.source) ||
          meetings.some((m) => m.id === x.source)) &&
        !allCalls().some(
          (c) =>
            c.source === x.source &&
            c.role === x.role &&
            c.stage === x.stage &&
            c.index > x.index,
        ),
    );
  return (
    `<div class="toolbar"><strong id="connection" role="status">${liveConnected ? "Connected" : "Offline"} · ${date(syncedAt)}</strong>${pill("5s refresh")}</div>` +
    (ongoing.length + meetings.length
      ? ongoing.map(jobPanel).join("") + meetings.map((m) => graph(m)).join("")
      : box(
          "Команда вільна",
          "<p>Немає активних завдань. Останні результати доступні в історії.</p>",
          btn("New assignment", "data-compose", true),
        )) +
    (calls.length
      ? box(
          "Виконання та перешкоди",
          calls.map((c) => contribution(c, false)).join(""),
        )
      : "") +
    list
      .filter((j) => j.status === "failed")
      .map((j) =>
        box(
          "Потрібна увага",
          jobLink(j) + row("Причина", failureText(j.reason)) + retryButton(j),
        ),
      )
      .join("") +
    handoffs() +
    box("Command history", list.map(jobLink).join("") || "No commands yet") +
    box(
      "Recent activity",
      allCalls()
        .slice(0, 8)
        .map(
          (c) =>
            `<div class="byline">${portrait(c.role)}<div>${e(c.role)}${callLink(c)}</div>${tag(c.status)}</div>`,
        )
        .join(""),
    )
  );
}
function jobPanel(j) {
  return box(
    subject(j.text),
    expand("Запит повністю", "<article>" + e(j.text) + "</article>") +
      retryButton(j) +
      `<div class="tagline">${tag(j.status)} ${e(j.mode)} · ${date(j.created)} · ${num(sum(j.results, totalTokens))} reported tokens</div>${j.reason ? "<p>" + e(failureText(j.reason)) + "</p>" : ""}` +
      `<div class="steps">${j.sequence
        .map((s, i) => {
          const c =
            j.results.filter((x) => x.answer)[i] ||
            j.results.findLast(
              (x) => x.role === s.name && x.stage === s.stage && !x.answer,
            );
          return `<div class="stage ${running(c?.status) ? "working" : ""}" data-step="${e(j.id)}-${i}">${portrait(s.name)}<div><b>${e(s.name)}</b><small>${e(registry(s.name)?.focus)}</small><small>${e(stageName[s.stage])} · ${e(routeText(s.tier))} · ${e(s.model)} · ${e(s.effort)}</small><small>${s.stage === "analysis" ? "Independent assignment" : s.stage === "challenge" ? "After independent findings" : "After peer challenge"}</small></div>${tag(c?.status || "waiting")} ${c ? elapsed(c) : ""}</div>`;
        })
        .join("")}</div>` +
      j.results
        .map((c, i) =>
          expand(
            (stageName[c.stage] || c.stage) + " · " + c.role,
            contribution({ ...c, source: j.id, index: i }, false),
          ),
        )
        .join("") +
      (j.status === "completed" && j.results.at(-1)?.answer
        ? `<article lang="uk"><h3>Рекомендація</h3>${report(j.results.at(-1).answer.recommendation)}</article>`
        : "") +
      (j.transitions?.length
        ? expand("Перенесення", tree(j.transitions))
        : j.priorDeferral
          ? row("Попередня затримка", j.priorDeferral)
          : "") +
      expand(
        "Execution evidence",
        tree(j.routing || {}) + tree(j.evidence || {}),
      ) +
      `<div class="tools">${ownerButton("Follow up", "", "ask", j.id)}${ownerButton("Discuss", "", "discussion", j.id, "discuss")}</div>`,
  );
}
function histories() {
  return [
    ...D.task.map((t) => ({
      id: t.id,
      title: t.title,
      description:
        t.objective + " · " + t.route.tier + " · " + t.route.requested,
      items: D.event.filter((x) => x.task === t.id),
    })),
    ...D.councils.map((m) => ({
      id: m.id,
      title: meetingName(m) + " · " + m.id.slice(0, 10),
      description: "Збір даних → незалежні оцінки → перевірка → висновок",
      items: m.calls.map((c, index) => ({ ...c, source: m.id, index })),
    })),
    ...commandsList().map((j) => ({
      id: j.id,
      title: j.text,
      description:
        "CEO · " +
        j.mode +
        " · " +
        j.sequence.map((s) => s.tier + " " + s.name).join(" → "),
      items: j.results.map((c, index) => ({ ...c, source: j.id, index })),
    })),
  ].filter((x) => x.items.length);
}
function replay() {
  const history = histories(),
    h = history.find((x) => x.id === replayId) || history.at(-1);
  if (!h) return box("Historical replay", "No recorded executions.");
  replayId = h.id;
  cursor = Math.min(cursor, h.items.length - 1);
  const item = h.items[cursor];
  return (
    `<div class="toolbar"><label>Historical replay<select id="history">${opts(
      history.map((x) => [x.id, x.title.slice(0, 86)]),
      h.id,
    )}</select></label>${pill("Recorded · " + (cursor + 1) + " / " + h.items.length, "note")}</div>` +
    box(
      h.title,
      `<p>${e(h.description)}</p><div class="tools">${btn("←", 'data-move="-1" aria-label="Previous step"')}${btn(timer ? "Pause" : "Play", "data-play")}${btn("→", 'data-move="1" aria-label="Next step"')}<input type="range" min="0" max="${h.items.length - 1}" value="${cursor}" id="scrub" aria-label="Recorded step"></div>` +
        `<div class="playtrack">${h.items.map((c, i) => `<button class="checkpoint" data-cursor="${i}" aria-pressed="${i === cursor}">${face(c.role)}<small>${i + 1} · ${e(c.stage)}</small>${tag(c.outcome || c.status)}</button>`).join("")}</div>` +
        (item.source
          ? contribution(item, false)
          : `<div class="byline">${portrait(item.role)}<strong>${e(item.role)}</strong>${tag(item.outcome)}</div>` +
            evidence(item) +
            images(item)) +
        (h.id === "VEIL-01" ? linkDemo() : "") +
        D.actions
          .filter((a) => a.slot === h.id && !a.duplicateOf)
          .map((a) => expand(titleText(a.action), actionDetail(a)))
          .join("") +
        D.decision
          .filter((d) => d.id === h.id)
          .map((d) => row("Результат", d.outcome))
          .join(""),
    )
  );
}
const linkDemo = () =>
  '<a class="link" href="/demo/">Open isolated browser exercise ↗</a>';
function factory() {
  return (
    head(
      "AI factory",
      D.roles.length +
        " specialist roles · " +
        new Set(D.roles.map((r) => r.department)).size +
        " departments",
      btn("New assignment", "data-compose", true),
    ) +
    tabs(
      ["Organization", "Live operations", "Historical workflow", "Gallery"],
      factoryView,
      "factory",
    ) +
    {
      Organization: org,
      Gallery: gallery,
      "Live operations": live,
      "Historical workflow": replay,
    }[factoryView]()
  );
}

function contribution(c, actions = true) {
  const a = c.answer || {},
    m = D.councils.find((x) => x.id === c.source);
  const peers = allCalls().filter(
    (x) =>
      x.source === c.source &&
      x.index < c.index &&
      x.answer &&
      x.stage === "analysis",
  );
  const chip =
    c.stage === "challenge"
      ? "Критична перевірка"
      : c.stage === "resolution"
        ? "Рішення директора"
        : "Незалежна оцінка";
  const support = Object.entries(a.challenges || {})
    .filter(([id]) => !thread || id === thread)
    .map(
      ([id, line]) =>
        `<blockquote><b>${e(m?.backlog.find((x) => x.id === id)?.title || id)}</b><p>${e(line)}</p></blockquote>`,
    )
    .join("");
  const proposal = (a.proposals || [])
    .filter(
      (p) =>
        !thread || m?.backlog.find((x) => x.id === thread)?.title === p.title,
    )
    .map((p) => expand(p.title, tree(p)))
    .join("");
  return `<section class="message ${c.stage === "challenge" ? "challenge" : c.stage === "resolution" ? "resolution" : ""}">
 <div class="byline">${portrait(c.role)}<div><strong>${e(nameOf(c))}</strong><small>${date(c.at)} · ${e(c.requested || c.model || "Unreported")}</small></div>${pill(chip, c.stage === "resolution" ? "ok" : "note")}</div>
 <div class="messageBody" lang="uk">${a.finding ? "<article>" + report(a.finding) + "</article>" : ""}${a.report ? "<article>" + briefReport(a.report) + "</article>" : ""}${support}${proposal}
 ${c.stage === "challenge" && peers.length ? expand("Попередні оцінки", peers.map((p) => `<div class="byline">${portrait(p.role)}<div><b>${e(p.role)}</b>${callLink(p)}</div></div>`).join("")) : ""}
 ${a.recommendation ? '<article class="recommend"><strong>Рекомендація</strong> ' + report(a.recommendation) + "</article>" : ""}
 ${a.uncertainty ? '<article class="limit"><strong>Межі висновку</strong> ' + report(a.uncertainty) + "</article>" : ""}
 ${a.dissent ? row("Розбіжності", a.dissent) : ""}${c.reason ? row("Стан виконання", failureText(c.reason)) : ""}
 ${a.marketing ? expand("Гіпотези", tree(a.marketing)) : ""}${a.briefs ? expand("Підготовлені матеріали", tree(a.briefs)) : ""}
 ${a.followups?.length ? expand("Пропозиції для CEO", tree(a.followups)) : ""}
 ${expand("Докази й виконання", row("Джерела", a.evidence || (c.source?.startsWith("cmd-") ? "Див. знімок даних" : c.fields?.join(" · ")) || "Не вказано") + row("Завдання", c.task) + row("Роль", registry(c.role)?.authority) + row("Routing", c.tier || "Not recorded") + row("Observed model", c.observed || "CLI did not attest a serving model") + row("Skills", c.skills?.join(", ") || "No invocation recorded") + row("Receipt", c.session || "Pending") + tree(c.usage || {}))}
 <div class="tools">${tag(c.status)} ${elapsed(c)} · ${num(totalTokens(c))} tokens ${actions ? ownerButton("Ask follow-up", c.role, "ask", c.source) + ownerButton("Challenge", c.role, "challenge", c.source) : ""}</div></div></section>`;
}
const roomItems = () =>
  [
    ...commandsList()
      .filter(
        (j) => ["meeting", "discussion"].includes(j.mode) || j.op === "discuss",
      )
      .map((j) => ({
        id: j.id,
        title: j.text,
        kind: "extra",
        status: j.status,
        started: j.created,
        ended: j.status === "completed" ? j.updated : null,
        backlog: [],
        calls: j.results.map((c) => ({ ...c, requested: c.model })),
        evidence: j.evidence || {},
        reason: j.reason,
      })),
    ...D.councils,
  ].sort((a, b) =>
    String(b.started || b.queued).localeCompare(a.started || a.queued),
  );
function meetings() {
  const all = roomItems(),
    m = all.find((x) => x.id === councilId) || all[0];
  const heading = head(
    "Meeting room",
    "Warsaw · Daily 08:00 · Monday 09:00 · First of month 10:00",
    btn("New meeting", 'data-compose data-mode="meeting"', true),
  );
  if (!m) return heading + box("Meeting history", "Ще немає записів нарад.");
  const calls = m.calls.map((c, index) => ({ ...c, source: m.id, index })),
    done = calls.filter((c) => c.answer),
    resolution = done.find((c) => c.stage === "resolution")?.answer,
    extra = m.kind === "extra",
    name = (x) => (x.kind === "extra" ? "Special meeting" : meetingName(x));
  const chosen = thread && m.backlog.find((x) => x.id === thread);
  const panel =
    roomView === "Executive summary"
      ? box(
          "Висновок",
          resolution
            ? `<article lang="uk">${resolution.report ? briefReport(resolution.report) : report(resolution.finding) + expand("План і рекомендації", report(resolution.recommendation)) + expand("Докази й аналіз", report(resolution.evidence)) + expand("Межі висновків", report(resolution.uncertainty))}</article>` +
                (resolution.plan30
                  ? expand(
                      m.changes ? "Наступна перевірка" : "План на 30 днів",
                      "<article>" + report(resolution.plan30) + "</article>",
                    )
                  : "") +
                (resolution.priorOutcomes
                  ? expand(
                      "Виконання попередніх рішень",
                      row("Результати", resolution.priorOutcomes) +
                        row("Розбіжності", resolution.dissent),
                    )
                  : "") +
                expand("Повний висновок із посиланнями", tree(resolution))
            : `<p>${e(failureText(m.reason) || "Нарада триває. Висновок директора ще не отримано.")}</p>`,
          tag(m.status),
        )
      : roomView === "Full discussion"
        ? `<div class="discussion">${m.backlog.length ? `<label class="topic">Topic <select id="topic">${opts([["", "All contributions"], ...m.backlog.map((p) => [p.id, p.title])], thread)}</select></label>` : ""}${chosen ? box(chosen.title, tree(chosen)) : ""}
 ${
   calls
     .filter(
       (c) =>
         !chosen ||
         c.answer?.challenges?.[thread] ||
         c.answer?.proposals?.some((p) => p.title === chosen.title) ||
         JSON.stringify(c.answer || {}).includes(thread),
     )
     .map((c) => contribution(c))
     .join("") || "No recorded contributions"
 }</div>`
        : box(
            "Дії та відповідальні",
            actionList(
              D.actions.filter(
                (a) => a.slot === m.id || m.relatedActions?.includes(a.id),
              ),
            ) +
              (resolution?.followups?.length
                ? tree(resolution.followups)
                : "") +
              (resolution?.decisions
                ? expand("Початкові рішення", tree(resolution.decisions))
                : "") +
              (resolution?.plan30
                ? expand(
                    m.changes ? "Наступна перевірка" : "30 днів",
                    report(resolution.plan30),
                  )
                : ""),
          );
  return (
    heading +
    `<div class="toolbar"><select id="session" aria-label="Meeting history">${opts(
      all.map((x) => [
        x.id,
        date(x.started || x.queued) +
          " · " +
          name(x) +
          (x.title ? " · " + x.title.slice(0, 40) : ""),
      ]),
      m.id,
    )}</select>${btn("Show replay", `data-replay="${e(m.id)}"`)}</div>
 ${extra ? '<p class="meetingSubject">' + e(subject(m.title)) + "</p>" : ""}
 <div class="meetinghead">${people(done.map((x) => x.role))}<div><b>${e(name(m))}</b><small>${uniq(done.map((x) => x.role)).length} participants · ${done.length} contributions · ${m.ended ? duration((Date.parse(m.ended) - Date.parse(m.started || m.queued)) / 1000) + " elapsed · " + duration(sum(calls, (c) => c.seconds)) + " active" : e(m.status)} · ${num(sum(calls, totalTokens))} tokens</small></div></div>
 ${extra ? expand("Початковий запит", "<article>" + e(m.title) + "</article>") + retryButton(commandsList().find((j) => j.id === m.id)) : ""}` +
    tabs(
      ["Executive summary", "Full discussion", "Decisions and follow-up"],
      roomView,
      "room",
    ) +
    `<div class="reader"><div>${panel}</div><div>${box("Participation", `<div class="tools">${ownerButton("Invite specialist", "", "assessment", m.id)}${ownerButton("Discuss", "", "discussion", m.id, "discuss")}${ownerButton("Request analysis", "", "opinion", m.id)}${ownerButton("Reconsider", "", "reconsider", m.id)}</div>`)}
 ${box("Timeline", calls.map((c) => `<div class="byline">${portrait(c.role)}<button class="linebutton" data-source="${e(m.id)}" data-idx="${c.index}"><strong>${e(nameOf(c))}</strong><small>${e(c.answer ? stageName[c.stage] : c.status)} · ${date(c.at)}</small></button></div>`).join(""))}
 ${box("Sources", (m.changes ? expand("Зміни від попередньої наради", tree(m.changes)) : "") + expand("Знімок доказів", tree(m.evidence || {})) + expand("Історія збору даних", D.meeting.map((x) => row(x.title, x.date + " · " + x.source)).join("")))}</div></div>` +
    (m.backlog.length ? box("Продуктові можливості", backlog(m)) : "") +
    (resolution?.opportunities?.length
      ? box(
          "Пріоритети продукту",
          opportunities(commandsList().find((j) => j.id === m.id)),
        )
      : "") +
    box(
      "Продовження розмови",
      commandsList()
        .filter((j) => j.context === m.id)
        .map(jobLink)
        .join("") || "Немає додаткових запитів.",
    )
  );
}
function currentLinks(a) {
  const text = [a.action, a.decision, a.reason, a.outcome].join(" ");
  return (
    (gh.merged || [])
      .filter((p) =>
        new RegExp("(?:PR|№|#)\\s*#?№?\\s*" + p.number + "\\b", "i").test(text),
      )
      .map((p) => row("PR #" + p.number + " · об’єднано", date(p.mergedAt)))
      .join("") +
    (a.ownerRequest === "apple-analytics-access" &&
    signal("appleAnalytics")?.count
      ? row(
          "Поточний стан",
          "Доступ перевірено. Запитів Apple — " +
            signal("appleAnalytics").count,
        )
      : "")
  );
}
function actionDetail(a) {
  const fullTitle =
    titleText(a.action)
      .replace(/^#{1,6} .+\n+/, "")
      .trim() || titleText(a.action);
  const title =
    fullTitle.length > 160
      ? fullTitle.slice(0, 158).replace(/ [^ ]*$/, "") + "…"
      : fullTitle;
  return (
    `<div class="ledger"><div class="byline">${portrait(a.owner)}<div><b>${e(title)}</b><small>${e(a.owner)} · ${e(groupOf(a.owner))} · ${e(a.created)} → ${e(a.due)}</small></div>${tag(a.status)}</div>` +
    (a.reason ? "<p>" + e(excerpt(a.reason, 220)) + "</p>" : "") +
    (commandsList().some(
      (j) => j.id === a.slot && j.results.at(-1)?.stage === "resolution",
    )
      ? meetingLink(a.slot, "Повний висновок")
      : "") +
    currentLinks(a) +
    expand(
      "Перебіг та докази",
      (fullTitle !== title ? row("Повний текст", fullTitle) : "") +
        row("Пріоритет", priority(a)) +
        row("Очікуваний результат", a.measure) +
        row("Результат", a.outcome) +
        row("Повторна перевірка", a.review) +
        (a.history || [])
          .map((h) => row(h.status, h.detail, pill(date(h.at))))
          .join("") +
        (a.observations?.length
          ? expand("Спостереження", tree(a.observations))
          : "") +
        expand("Technical details", row(a.id, a.slot)),
    ) +
    "</div>"
  );
}
function priority(a) {
  return a.status === "Evaluated" && a.disposition === "propose to CEO"
    ? "Потрібне рішення"
    : a.due < D.date && ["Assigned", "In progress"].includes(a.status)
      ? "Прострочено"
      : "Планово";
}
function actionList(items) {
  return (
    items
      .filter((a) => !a.duplicateOf)
      .map(actionDetail)
      .join("") || "<p>За цими умовами дій немає.</p>"
  );
}
function ledger() {
  const q = filterText.toLocaleLowerCase();
  const rows = D.actions.filter(
    (a) =>
      (!journalStatus || a.status === journalStatus) &&
      [a.action, a.owner, a.reason, a.id, a.outcome]
        .join(" ")
        .toLocaleLowerCase()
        .includes(q),
  );
  if (journalSort === "Deadline")
    rows.sort((a, b) => a.due.localeCompare(b.due));
  else if (journalSort === "Newest") rows.reverse();
  const notes = rows.filter((a) => a.kind === "brief");
  return (
    actionList(rows.filter((a) => a.kind !== "brief")) +
    (notes.length
      ? expand("Архів службових звітів · " + notes.length, actionList(notes))
      : "")
  );
}
function decisions() {
  return (
    head(
      "Decision journal",
      "Історія рішень, нові докази та перевірені результати",
    ) +
    `<div class="toolbar"><input id="findDecision" aria-label="Search decisions" placeholder="Find decision or specialist" value="${e(filterText)}"><select id="statusFilter" aria-label="Status">${opts([["", "All states"], ...uniq(D.actions.map((a) => a.status)).map((s) => [s, s])], journalStatus)}</select><select id="sort" aria-label="Sort decisions">${opts(
      ["Newest", "Oldest", "Deadline"].map((k) => [k, k]),
      journalSort,
    )}</select></div>` +
    box("Завдання й рішення", `<div id="ledger">${ledger()}</div>`) +
    box(
      "Підстави та альтернативи",
      D.decision
        .slice()
        .reverse()
        .map(
          (d) =>
            `<div class="byline">${portrait(d.role)}<div>${expand(titleText(d.decision).slice(0, 100), row("Рішення", d.decision) + currentLinks(d) + row("Альтернативи", d.alternatives) + row("Вплив", d.impact) + row("Результати", d.outcome) + expand("Technical details", tree(d)))}</div></div>`,
        )
        .join(""),
    ) +
    box(
      "Executive audit",
      expand("Запити та підтвердження", tree(D.commands.audit)),
    ) +
    box(
      "Lessons",
      D.issue
        .map((i) =>
          row(i.problem, i.lesson + " " + i.action, verdict(i.status)),
        )
        .join(""),
    )
  );
}
const isPostponed = (a) =>
  a?.observations?.some((o) => o.note?.includes("postponed") && a.due > D.date);
const inboxRows = () =>
  open("inbox")
    .map((r) => D.actions.find((a) => a.id === r.id))
    .filter(Boolean);
function inbox() {
  let actions = inboxRows();
  return (
    head(
      "CEO inbox",
      "Рішення в межах визначеного запиту. Зовнішні дії й витрати потребують окремої авторизації.",
    ) +
    (actions.length
      ? actions
          .map((a) =>
            box(
              titleText(a.action),
              `<div class="byline">${portrait(a.owner)}<div>${e(a.owner)} · ${e(groupOf(a.owner))}<small>${e(priority(a))} · ${e(a.due)}</small></div>${tag(isPostponed(a) ? "Postponed" : a.status)}</div>` +
                row("Обґрунтування", a.reason) +
                row("Очікувана користь і критерій", a.measure) +
                row("Альтернатива", a.alternative) +
                row(
                  "Ризики та наслідки затримки",
                  a.risk || "Оцінки немає. Запросіть уточнення перед рішенням.",
                ) +
                row(
                  "Фінанси",
                  "Додаткових витрат не дозволено. Вартість зовнішніх змін не визначено.",
                ) +
                expand(
                  "Думки та джерела",
                  allCalls()
                    .filter((x) => x.source === a.slot && x.answer)
                    .map(
                      (c) =>
                        `<div class="byline">${portrait(c.role)}${callLink(c)}</div>`,
                    )
                    .join("") + tree(a.observations || []),
                ) +
                `<div class="tools">${[
                  ["Approve", "approve"],
                  ["Reject", "reject"],
                  ["Discuss", "discuss"],
                  ["Request changes", "changes"],
                  ["Postpone", "postpone"],
                  ["Delegate", "delegate"],
                ]
                  .map(([label, op]) =>
                    ownerButton(
                      label,
                      ["delegate", "discuss"].includes(op) ? "" : a.owner,
                      op === "discuss" ? "discussion" : "task",
                      "",
                      op,
                      a.id,
                    ),
                  )
                  .join("")}</div>` +
                expand("Technical details", row(a.id, a.slot)),
            ),
          )
          .join("")
      : box(
          "Усі рішення опрацьовано",
          "<p>Зараз від вас нічого не потрібно.</p>",
          link("decisions", "Decision history"),
        )) +
    box(
      "Опрацьовані рішення",
      actionList(
        D.actions.filter(
          (a) => a.disposition === "propose to CEO" && a.status !== "Evaluated",
        ),
      ),
    ) +
    box("Командні запити", commandsList().slice(0, 8).map(jobLink).join(""))
  );
}

const daysAgo = (n) =>
  new Date(Date.parse(D.date) - n * 86400000).toISOString().slice(0, 10);
const metricNames = {
  impressions: "Покази",
  productPageViews: "Перегляди сторінки",
  firstTimeDownloads: "Перші завантаження",
  redownloads: "Повторні завантаження",
  downloads: "Завантаження",
  appUnits: "Перші придбання · App Units",
  conversionRate: "Конверсія App Store",
  sales: "Продажі",
  proceeds: "Надходження розробника",
  activeSubscriptions: "Платні підписки",
  trialStarts: "Початок пробного періоду",
  trialConversions: "Переходи на оплату",
  renewals: "Поновлення",
  cancellations: "Скасування",
  retention: "Утримання",
  MRR: "Регулярний місячний дохід",
  purchases: "Покупки",
  sessions: "Сеанси",
  crashes: "Аварійні завершення",
};
const rawPoints = () => D.business?.points || [];
const periodRows = (n = range, offset = 0) =>
  rawPoints().filter(
    (p) =>
      !n ||
      (p.date >= daysAgo(n * (1 + offset)) && p.date < daysAgo(n * offset)),
  );
const timestampDay = (c) =>
  new Date(c.at).toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" });
const monday = (c) => {
  const d = new Date(timestampDay(c));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};
const dailyPoints = (list) =>
  list.filter((p) => !/(Weekly|Monthly|Finance)$/.test(p.source));
const sameDay = (points) =>
  group((x) => x.date, points)
    .map(([day, vals]) => [
      day,
      vals.some((x) => x.value == null) ? null : sum(vals, (x) => x.value),
    ])
    .sort((a, b) => a[0].localeCompare(b[0]));
const currencyValue = (n, unit) =>
  n == null
    ? "—"
    : unit === "percent"
      ? num(n) + "%"
      : unit === "count"
        ? num(n)
        : num(n) + " " + unit;
function trend(series, step = 1) {
  if (series.length < 2) return "";
  let max = Math.max(1, ...series.map((p) => p[1] || 0)),
    min = Math.min(0, ...series.map((p) => p[1] || 0));
  const points = series.map(([d, v], i) => [
    (i * 120) / (series.length - 1),
    32 - (28 * (v - min)) / (max - min),
    d,
    v,
  ]);
  return `<svg class="spark" aria-label="${e(series.map((a) => a.join(" ")).join(", "))}" viewBox="0 0 124 36" role="img"><path fill="none" stroke="currentColor" stroke-width="2" d="${points.map(([x, y, d, v], i) => (v == null ? "" : (i && points[i - 1][3] != null && (Date.parse(d) - Date.parse(points[i - 1][2])) / 86400000 <= step ? "L" : "M") + (x + 2) + "," + y)).join(" ")}"/>${points
    .filter((x) => x[3] != null)
    .map(
      ([x, y, d, v]) =>
        `<circle cx="${x + 2}" cy="${y}" r="2" fill="currentColor"><title>${e(d)} · ${v}</title></circle>`,
    )
    .join("")}</svg>`;
}
function missing(k) {
  if (["MRR", "retention"].includes(k))
    return "Джерела не дозволяють обчислити показник";
  const want = ["sales", "proceeds", "appUnits"].includes(k)
    ? "Sales"
    : /trial|subscription|renew|cancel/i.test(k)
      ? "Subscription"
      : k === "sessions"
        ? "Sessions"
        : k === "crashes"
          ? "Crashes"
          : /ownload/.test(k)
            ? "Downloads"
            : "Discovery";
  const row = D.business?.sources.find((s) => s.name.includes(want));
  if (!row) return "Немає даних";
  if (/denied/i.test(row.detail)) return "Доступ обмежено";
  if (/vendor/i.test(row.detail)) return "Apple відхилила дані постачальника";
  return (
    {
      pending: "Звіт готується",
      denied: "Доступ обмежено",
      unavailable: "Недоступно",
      invalid: "Перевірте джерело",
      suppressed: "Поріг конфіденційності",
      failed: "Не вдалося оновити",
    }[row.status] || "Немає даних за період"
  );
}
function kpi(k, n = range) {
  const points = periodRows(n).filter((p) => p.metric === k);
  let candidates = dailyPoints(points),
    daily = candidates.length > 0;
  if (!daily) candidates = points.filter((p) => p.source.endsWith("Weekly"));
  if (!candidates.length)
    candidates = points.filter((p) => p.source.endsWith("Monthly"));
  const last = candidates.sort((a, b) => a.date.localeCompare(b.date)).at(-1),
    source = last?.source,
    rows = candidates.filter((p) => p.source === source),
    unit = last?.unit;
  const series = sameDay(rows.filter((p) => p.unit === unit)),
    snapshot = [
      "MRR",
      "activeSubscriptions",
      "conversionRate",
      "retention",
    ].includes(k),
    covered = series.filter((x) => x[1] != null).length;
  let value = "—",
    note = missing(k),
    diff = "";
  if (last) {
    const exact = group(
      (x) => x.unit,
      rows.filter((p) => p.date === last.date),
    );
    const complete =
      daily &&
      n > 0 &&
      covered === n &&
      !snapshot &&
      uniq(rows.map((r) => r.unit)).length === 1;
    const total = sum(series, (p) => p[1]);
    value = complete
      ? currencyValue(total, unit)
      : exact
          .map(([u, values]) =>
            currencyValue(
              values.some((p) => p.value == null)
                ? null
                : sum(values, (p) => p.value),
              u,
            ),
          )
          .join(" · ");
    note = exact.some(([, rows]) => rows.some((p) => p.value == null))
      ? "Дані приховано або їх бракує"
      : complete
        ? n + " повних днів"
        : (daily
            ? "Останній день · "
            : source.endsWith("Weekly")
              ? "Тиждень до "
              : "Місяць · ") + last.date;
    const before = n
      ? sameDay(
          periodRows(n, 1).filter(
            (p) => p.metric === k && p.source === source && p.unit === unit,
          ),
        )
      : [];
    if (complete && before.length === n && before.every((p) => p[1] != null)) {
      let delta = total - sum(before, (p) => p[1]);
      diff =
        (delta > 0 ? "+" : "") +
        currencyValue(delta, unit) +
        " проти попередніх " +
        n +
        " дн.";
    }
  }
  return `<div class="kpi"><small>${e(metricNames[k])}</small><strong>${e(value)}</strong><small>${e(note)}</small>${diff ? "<span>" + e(diff) + "</span>" : ""}${trend(series, daily ? 1 : source?.endsWith("Weekly") ? 7 : 31)}</div>`;
}
function kpis(keys, n = range) {
  const points = periodRows(n),
    available = keys.filter((k) =>
      points.some((p) => p.metric === k && p.value != null),
    ),
    unavailable = keys.filter((k) => !available.includes(k));
  return (
    (available.length
      ? `<div class="metrics">${available.map((k) => kpi(k, n)).join("")}</div>`
      : "") +
    (unavailable.length
      ? expand(
          "Без повних даних · " + unavailable.length,
          unavailable
            .map((k) =>
              row(
                metricNames[k],
                points.some((p) => p.metric === k)
                  ? "Приховано або неповні дані"
                  : missing(k),
              ),
            )
            .join(""),
        )
      : "")
  );
}
function bars(entries) {
  const max = Math.max(1, ...entries.map((x) => Math.abs(x[1] || 0)));
  return (
    entries
      .map(
        ([name, n]) =>
          `<div class="barrow"><span>${e(name)}</span><svg viewBox="0 0 120 8" aria-hidden="true" preserveAspectRatio="none"><rect x="0" y="0" width="120" height="8" rx="4" fill="var(--soft)"/><rect x="0" y="0" width="${(120 * Math.abs(n || 0)) / max}" height="8" rx="4" fill="var(--plot)"/></svg><strong>${num(n)}</strong></div>`,
      )
      .join("") || "<p>За цей період немає зіставних даних.</p>"
  );
}
function funnel(keys) {
  const points = dailyPoints(periodRows()).filter((x) =>
    keys.includes(x.metric),
  );
  return (
    bars(
      keys.map((k) => {
        const series = sameDay(points.filter((p) => p.metric === k));
        return [
          metricNames[k] + " · " + series.length + "d",
          series.length && series.every((p) => p[1] != null)
            ? sum(series, (p) => p[1])
            : null,
        ];
      }),
    ) + "<small>Окремі події за наявні дні. Це не когорта користувачів.</small>"
  );
}
function dimension(name) {
  const values = periodRows().filter((p) =>
    p.dimension?.split(";").some((k) => k.startsWith(name + "=")),
  );
  let found = dailyPoints(values);
  if (!found.length) {
    const latest =
      values.filter((p) => p.metric === "appUnits").at(-1) || values.at(-1);
    found = values.filter(
      (p) => p.source === latest?.source && p.date === latest?.date,
    );
  }
  if (!found.length)
    return "<p>Розподіл недоступний. Чекаємо деталізації Apple.</p>";
  const metric = found.some((p) => p.metric === "firstTimeDownloads")
    ? "firstTimeDownloads"
    : found.some((p) => p.metric === "appUnits")
      ? "appUnits"
      : found[0].metric;
  const first = found.find((x) => x.metric === metric);
  if (found.some((x) => x.metric === metric && x.value == null))
    return "<p>Частину значень приховано або пропущено. Повний розподіл невідомий.</p>";
  const subset = found.filter(
    (p) =>
      p.metric === metric && p.unit === first.unit && p.source === first.source,
  );
  return (
    row(
      metricNames[metric] || metric,
      first.source +
        " · " +
        first.unit +
        " · " +
        first.date +
        (first.date !== subset.at(-1).date ? " – " + subset.at(-1).date : ""),
    ) +
    bars(
      group(
        (p) =>
          p.dimension
            .split(";")
            .find((s) => s.startsWith(name + "="))
            ?.slice(name.length + 1),
        subset,
      )
        .map(([k, a]) => [k, sum(a, (p) => p.value)])
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15),
    )
  );
}
function aggregateTable(points) {
  return `<div class="scroll" tabindex="0" role="region" aria-label="Aggregate report table"><table class="aggregates"><thead><tr>${["Period", "Source", "Metric", "Value", "Breakdown"].map((x) => "<th>" + x + "</th>").join("")}</tr></thead><tbody>${points
    .slice(-150)
    .reverse()
    .map(
      (p) =>
        `<tr><td data-field="Period">${e(p.date)}</td><td data-field="Source">${e(p.source)}</td><td data-field="Metric">${e(metricNames[p.metric] || p.metric)}</td><td data-field="Value">${e(currencyValue(p.value, p.unit))}</td><td data-field="Breakdown">${e(p.dimension || "all")}</td></tr>`,
    )
    .join("")}</tbody></table></div>`;
}
function freshness(data) {
  const attempt = D.signals.reportSync,
    permission = D.signals.appleAnalytics;
  const stale =
    !data.refreshedAt ||
    Date.now() - Date.parse(data.refreshedAt) > 12 * 3600 * 1000;
  const problem = permission?.error
    ? "Не вдалося перевірити доступ до звітів."
    : attempt?.error
      ? "Синхронізація не вдалася."
      : stale
        ? "Зведення застаріло або ще не отримане."
        : "";
  return problem
    ? `<div role="status" class="report-warning" lang="uk">${e(problem)} Показано збережені спостереження. Планувальник перевірить джерело автоматично. ${btn("Reload local records", "data-read")}</div>`
    : "";
}
function analytics() {
  const data = D.business || { sources: [] },
    points = periodRows();
  return (
    head(
      "Product analytics",
      "App Store Connect · Last refresh " + date(data.refreshedAt),
      btn("Download CSV", "data-export"),
    ) +
    tabs(
      ["7 days", "30 days", "90 days", "Lifetime"],
      range ? range + " days" : "Lifetime",
      "range",
    ) +
    '<p class="hint">Показано останній доступний період або повний вибраний інтервал. Тижневі й місячні звіти не додаються до денних. Крапки показують наявні спостереження.</p>' +
    freshness(data) +
    kpis(Object.keys(metricNames)) +
    pair(
      box(
        "Acquisition",
        funnel(["impressions", "productPageViews", "firstTimeDownloads"]),
      ),
      box(
        "Subscriptions",
        funnel([
          "trialStarts",
          "trialConversions",
          "renewals",
          "cancellations",
        ]),
      ),
      true,
    ) +
    pair(
      box("Countries & regions", dimension("territory")),
      box("Acquisition & search", dimension("sourceType")),
      true,
    ) +
    pair(
      box("Devices", dimension("device")),
      box("Subscription products", dimension("product")),
      true,
    ) +
    box(
      "Sales & proceeds",
      group(
        (p) => [p.metric, p.unit, p.source].join(" · "),
        points.filter((p) => ["sales", "proceeds"].includes(p.metric)),
      )
        .map(([k, a]) => expand(k, trend(sameDay(a)) + aggregateTable(a)))
        .join("") || "Зведених грошових показників немає.",
    ) +
    box(
      "Quality",
      stats([
        ["Review average", rating(), "Written reviews"],
        ["Reviews", num(signal("reviews")?.count), "All retrieved"],
        ["TestFlight feedback", num(signal("feedback")?.count), "Submissions"],
        [
          "TestFlight crashes",
          num(signal("betaCrashes")?.count),
          "Not device crash rate",
        ],
      ]) +
        row(
          "Current App Store rating",
          D.apple.listing?.ratingCount
            ? num(D.apple.listing.averageRating)
            : "No ratings reported",
          pill("US"),
        ) +
        dimension("appVersion"),
    ) +
    box(
      "Report availability",
      row(
        "Last successful collection",
        date(D.signals.reportSync?.at),
        tag(
          D.signals.reportSync?.error
            ? "Sync failed"
            : D.signals.reportSync?.at
              ? "Collected"
              : "Missing",
        ),
      ) +
        row(
          "Analytics requests",
          signal("appleAnalytics")?.active?.join(" · "),
          tag(D.apple.analyticsReports.status),
        ) +
        data.sources
          .map((s) => row(s.name, s.detail + " · " + date(s.at), tag(s.status)))
          .join("") +
        expand(
          "Metric definitions",
          "<p>App units — звіт продажів для застосунку. Downloads — окремий звіт аналітики. Sales — ціна для покупця × кількість. Proceeds — надходження розробника за валютою, до остаточного фінансового звіту орієнтовні. Конверсію показуємо лише за наявності даних Apple. MRR і утримання не розраховуємо без відповідної бази. Ризики причинних висновків зростають через різні періоди, сезонність і пороги приватності.</p>",
        ),
    ) +
    box(
      "Reported observations",
      aggregateTable(points) +
        expand(
          "Manual fallback",
          aggregateTable(
            D.apple.importedMetrics.map((x) => ({ ...x, unit: "count" })),
          ),
        ),
    ) +
    box(
      "Release impact",
      D.apple.releaseComparisons
        .map((r) =>
          expand(
            r.id + " · " + r.date,
            row("Гіпотеза", r.hypothesis) +
              row("Джерело", r.coverageSource || r.source) +
              r.windows
                .map((w) =>
                  row(
                    w.days + " days · " + w.assessment,
                    "Coverage " +
                      w.beforeCoverage +
                      " / " +
                      w.afterCoverage +
                      " · " +
                      num(w.before) +
                      " → " +
                      num(w.after),
                  ),
                )
                .join("") +
              row("Limits", r.limitations),
          ),
        )
        .join("") || "No recorded releases",
    ) +
    discover()
  );
}
function exportCSV() {
  const cols = [
    "date",
    "source",
    "metric",
    "value",
    "unit",
    "dimension",
    "state",
  ];
  const csv = [
    cols.join(","),
    ...periodRows().map((p) =>
      cols
        .map((k) => {
          let v = String(p[k] ?? "");
          if (typeof p[k] === "string" && /^\s*[=+@-]/.test(v)) v = "'" + v;
          return '"' + v.replaceAll('"', '""') + '"';
        })
        .join(","),
    ),
  ].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  a.download = "Veil-aggregates-" + D.date + ".csv";
  a.click();
  URL.revokeObjectURL(a.href);
}
function consumption() {
  const a = allCalls(),
    windows = signal("windows") || {},
    used = a.filter((c) => c.usage),
    calls = used.filter(
      (c) =>
        new Date(c.at).toLocaleDateString("sv-SE", {
          timeZone: "Europe/Warsaw",
        }) === D.date,
    );
  const breakdown = (f, people = false) =>
    group(f, a)
      .map(
        ([key, v]) =>
          `<div class="byline">${people ? portrait(key) : ""}<div><b>${e(key)}</b><small>${v.length} calls · ${v.filter((c) => c.usage).length} metered · ${v.filter((c) => canceled(c.status)).length} failed or deferred</small></div>${pill(v.some((c) => c.usage) ? num(sum(v, totalTokens)) + " tokens" : "No receipt")}</div>`,
      )
      .join("");
  return box(
    "Background work",
    row(
      "Today · Warsaw",
      calls.length +
        " metered calls · " +
        num(sum(calls, totalTokens)) +
        " tokens",
      pill(
        "Internal caps " +
          D.limits.callsPerDay +
          " / " +
          num(D.limits.tokensPerDay),
      ),
    ) +
      Object.entries(windows)
        .map(([name, w]) =>
          row(
            name + " subscription window",
            w.usedPercent +
              "% used · internal dispatch cap " +
              D.limits[name] +
              "% · resets " +
              date(w.resetsAt * 1000),
            pill(100 - w.usedPercent + "% available"),
          ),
        )
        .join("") +
      row(
        "Last 7 days",
        num(
          sum(
            used.filter((c) => timestampDay(c) >= daysAgo(6)),
            totalTokens,
          ),
        ) + " reported tokens",
        pill("Veil"),
      ) +
      row(
        "Completed calls",
        used.filter((c) => c.status.toLowerCase() === "completed").length +
          " of " +
          a.length +
          " attempts",
        pill("Metered · " + used.length),
      ) +
      expand(
        "By specialist",
        breakdown((c) => c.role, true),
      ) +
      expand(
        "By department",
        breakdown((c) => groupOf(c.role)),
      ) +
      expand(
        "By requested model",
        breakdown((c) => c.requested),
      ) +
      expand(
        "Meetings & assignments",
        breakdown((c) => c.subject),
      ) +
      expand("Daily · Warsaw", breakdown(timestampDay)) +
      expand("Weeks starting Monday", breakdown(monday)) +
      expand(
        "Failures, deferrals and escalations",
        a
          .filter((c) => c.reason || c.escalation)
          .map((c) =>
            row(c.role, c.reason || "Escalation " + c.escalation, callLink(c)),
          )
          .join("") || "None recorded",
      ) +
      "<small>Reported input includes cached tokens. Subscription percentages are shared across sessions. A missing receipt is excluded from metered totals.</small>",
  );
}
function upcoming() {
  const list = [];
  for (let n = 0; n < 34; n++) {
    const d = daysAgo(-n),
      day = new Date(d + "T12:00Z");
    for (const [title, when, enabled] of [
      ["Операційний огляд", 8, true],
      ["Виконавча нарада", 9, day.getUTCDay() === 1],
      ["Бізнес-огляд", 10, day.getUTCDate() === 1],
    ])
      if (
        enabled &&
        !list.some((x) => x[0] === title) &&
        (n ||
          Number(
            new Date().toLocaleString("en-GB", {
              timeZone: "Europe/Warsaw",
              hour: "2-digit",
            }),
          ) < when)
      )
        list.push([title, d + " · " + String(when).padStart(2, "0") + ":00"]);
  }
  return list.map((x) => row(...x)).join("");
}
const alias = (name) => registry(name)?.displayName || name;
const cleanText = (text) =>
  String(text || "")
    .replace(/^#{1,6}\s+.+$/gm, "")
    .replace(/\*\*/g, "")
    .replace(/\[[a-zA-Z]+\.[^\]]+\]/g, "")
    .replace(/\ba-[0-9a-f]{12}\b|#?\b\d{10,}\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
const excerpt = (text, n = 135) => {
  const t = cleanText(text);
  if (t.length <= n) return t;
  const part = t.slice(0, n);
  const stop = part.lastIndexOf(". ");
  return stop > n * 0.45
    ? part.slice(0, stop + 1)
    : part.replace(/\s+\S*$/, "") + "…";
};
const subject = (text) => excerpt(String(text || "").split("\n")[0], 104);
const shortDay = (d) =>
  new Date(d + "T12:00Z").toLocaleDateString("uk-UA", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
const nameOf = (c) => alias(c.role) + " · " + c.role;
const planJobs = () =>
  commandsList().filter(
    (j) =>
      j.status === "completed" &&
      j.results.at(-1)?.answer?.opportunities?.length,
  );
function opportunities(j, limit = 10) {
  if (!j) return "";
  return (
    '<ol class="opportunities">' +
    j.results
      .at(-1)
      .answer.opportunities.slice(0, limit)
      .map(
        (p, i) =>
          `<li><span>${String(i + 1).padStart(2, "0")}</span><div><b>${e(p.title.replace(/^\d+[.)]\s*/, ""))}</b><small>${e(p.owner)} · ${e(p.review)}</small>${limit === 10 ? expand("Критерій успіху", "<p>" + e(p.metric) + "</p>") : ""}</div>${portrait(p.owner)}</li>`,
      )
      .join("") +
    "</ol>"
  );
}
const meetingLink = (id, label = "Відкрити звіт") =>
  btn(label, `data-meeting-link="${e(id)}"`);
function strategyPlans() {
  return planJobs()
    .map((j) =>
      box(
        "Пріоритети зі стратегічної наради",
        expand(subject(j.text), opportunities(j)),
        meetingLink(j.id),
      ),
    )
    .join("");
}
function routeText(tier) {
  return (
    {
      L0: "Обчислення без виклику моделі",
      L1: "Швидка перевірка вузького запиту",
      L2: "Економна модель для фахової оцінки",
      L3: "Поглиблений аналіз кількох залежностей",
      L4: "Найвищий рівень перевірки для важливих рішень",
    }[tier] || "Профіль обрано за відповідальністю фахівця"
  );
}
function businessTrend() {
  const [cur, prev] = D.cohorts.filter((c) => c.h === 72);
  if (!cur?.valid || cur.views == null) return "";
  const complete = (c) =>
    c?.valid > 0 && c.valid === c.posts && c.views != null;
  const diff =
    complete(cur) && complete(prev) && prev.views > 0
      ? Math.round(100 * (cur.views / prev.views - 1))
      : null;
  const series = Array.from({ length: 14 }, (_, i) => {
    const day = new Date(Date.parse(cur.end) - (13 - i) * 86400000)
        .toISOString()
        .slice(0, 10),
      s = lab.samples?.find((x) => x.h === 72 && x.day === day);
    return [day, s?.n > 0 ? s.views : null];
  });
  return `<section class="reach"><div class="overline">Threads · 72h</div><div class="reachValue"><b>${num(cur.views)}</b>${diff == null ? "" : pill((diff > 0 ? "+" : "") + diff + "% за тиждень", diff > 0 ? "ok" : "")}</div><p>Перегляди за перші 72 години · ${num(cur.valid)} з ${num(cur.posts)} дописів</p>${trend(series)}<div class="axis"><span>${shortDay(series[0][0])}</span><span>${shortDay(cur.start)}</span><span>${shortDay(cur.end)}</span></div><small>${shortDay(cur.start)} – ${shortDay(cur.end)}${diff == null ? " · недостатнє покриття для порівняння" : " · попередній тиждень " + num(prev.views)} · ${num(cur.actions)} взаємодій</small></section>`;
}
function plainSummary(text, n, author) {
  const sentence = excerpt(text, n);
  return sentence.replace(
    /^Схвалити на рівні стратегії /i,
    () => author + " пропонує закріпити в стратегії ",
  );
}
function overview() {
  const latest = roomItems().find(
      (m) =>
        m.status.toLowerCase() === "completed" &&
        m.calls.some((c) => c.stage === "resolution" && c.answer),
    ),
    resolution = latest?.calls.find(
      (c) => c.stage === "resolution" && c.answer,
    ),
    res = resolution?.answer,
    j = planJobs()[0],
    pending = inboxRows().filter((a) => !isPostponed(a)).length,
    all = allCalls(),
    activity = all.filter((c) => c.answer).slice(0, 4),
    activeJobs = commandsList().filter((j) => active(j.status)),
    failed = commandsList().filter((j) => j.status === "failed"),
    display = activeJobs.length ? activeJobs : failed,
    available = signal("windows")?.primary,
    issues = uniq(
      D.business.sources
        .filter((s) => ["failed", "unavailable", "denied"].includes(s.status))
        .map((s) => s.name),
    ),
    statsReady = [
      "appUnits",
      "downloads",
      "sales",
      "proceeds",
      "activeSubscriptions",
      "trialConversions",
      "conversionRate",
      "redownloads",
    ].filter((k) =>
      periodRows(30).some((p) => p.metric === k && p.value != null),
    ),
    brief = res?.recommendation || res?.report || res?.finding,
    message =
      brief
        ?.split(/\n\n+/)
        .find((t) => !/^#|^\*\*/.test(t.trim()) && cleanText(t).length > 55) ||
      brief,
    heading = pending
      ? "Потрібне ваше рішення"
      : failed.length
        ? "Команді потрібна допомога"
        : j && j.id === latest?.id
          ? "Стратегія розвитку Veil"
          : "Підсумок для засновника",
    narrative = failed.length
      ? "Незавершені завдання (" +
        failed.length +
        "). Перегляньте причину та доступні дії."
      : plainSummary(message, 240, resolution?.role) ||
        "Після першої наради тут з’явиться короткий висновок команди.";
  const missingMetrics = [
    "downloads",
    "trialConversions",
    "activeSubscriptions",
    "conversionRate",
  ].filter((k) => !statsReady.includes(k));
  return (
    head(
      "CEO overview",
      new Date(D.date + "T12:00Z").toLocaleDateString("uk-UA", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }),
      btn("Ask the team", "data-compose", true),
    ) +
    `<div class="executive"><section><div class="overline">Veil · ${latest ? date(latest.started || latest.queued) : "Studio"}</div><h2>${e(heading)}</h2><p lang="uk">${e(narrative)}</p><div class="tools">${latest ? meetingLink(latest.id) : ""} ${link("inbox", "CEO inbox · " + pending)}</div></section>${businessTrend()}</div>` +
    (statsReady.length ? kpis(statsReady, 30) : "") +
    (missingMetrics.length
      ? expand(
          "Дані, яких поки бракує",
          missingMetrics.map((k) => row(metricNames[k], missing(k))).join(""),
        )
      : "") +
    `<button data-compose class="commandbar">${icon("search")}<span>Доручіть команді аналіз, перевірку чи обговорення…</span>${icon("arrow")}</button>` +
    pair(
      box(
        "Що робимо далі",
        (j ? opportunities(j, 3) : "") +
          expand(
            "Інші відкриті пріоритети",
            D.priority
              .filter((p) => p.status === "open")
              .map((p) => row(p.title, p.role, portrait(p.role)))
              .join("") || "Немає записів",
          ),
        link("analytics", "Product backlog"),
      ),
      box(
        "Робота команди",
        display.map(jobLink).join("") +
          activity
            .map(
              (c) =>
                `<div class="byline">${portrait(c.role)}<div><b>${e(nameOf(c))}</b><button class="linebutton" data-source="${e(c.source)}" data-idx="${c.index}">${e(excerpt(c.answer.finding || c.answer.report || c.task, 108))}<small>${date(c.at)}</small></button></div></div>`,
            )
            .join(""),
        link("factory", "AI factory"),
      ),
      true,
    ) +
    pair(
      box(
        "Стан продукту",
        row(
          "App Store · " + (D.apple.listing?.version || "Версія невідома"),
          "Письмові відгуки · " + num(signal("reviews")?.count),
          pill(rating() || "—"),
        ) +
          row(
            "Threads",
            num(health.published) +
              " опубліковано · " +
              num(health.upcoming) +
              " заплановано",
            link("growth", "Growth Lab"),
          ) +
          row(
            "Доступна частка ліміту Codex",
            available && available.resetsAt * 1000 > Date.now()
              ? 100 - available.usedPercent + "% у короткому вікні"
              : "Потрібне оновлення",
            link("models", "Resources"),
          ) +
          row(
            "Перевірка змін",
            engineeringState().title,
            link("engineering", "Engineering"),
          ) +
          (issues.length
            ? row(
                "Неповні дані Apple",
                "Не оцінюйте продажі за відсутніми звітами. Перевірте доступність джерел.",
                link("analytics", "Звіти"),
              )
            : ""),
      ),
      box(
        "Наступні наради · Варшава",
        upcoming() + row("Оновлення даних Apple", date(D.business.refreshedAt)),
      ),
      true,
    )
  );
}
function resourceDashboard() {
  const calls = allCalls(),
    paid = calls.filter((c) => c.usage),
    spans = signal("windows") || {},
    recent = paid.filter(
      (c) => timestampDay(c) >= daysAgo(6) && timestampDay(c) <= D.date,
    ),
    days = Array.from({ length: 7 }, (_, i) => daysAgo(6 - i)).map((d) => {
      const list = recent.filter((c) => timestampDay(c) === d);
      return [d, list.length ? sum(list, totalTokens) : null];
    });
  const specialist = group((c) => c.role, recent)
    .map(([role, items]) => [role, sum(items, totalTokens), items.length])
    .sort((a, b) => b[1] - a[1]);
  const total = sum(recent, totalTokens);
  const maxDay = Math.max(1, ...days.map(([, v]) => v ?? 0));
  const compactDays = `<div class="compactDays">${days.map(([day, n]) => `<div><span>${e(shortDay(day))}</span><svg width="100%" height="6" aria-hidden="true"><rect width="100%" height="6" rx="3"/><rect width="${(100 * (n ?? 0)) / maxDay}%" height="6" rx="3"/></svg><b>${num(n)}</b></div>`).join("")}</div>`;
  const meter = (key, label) => {
    const w = spans[key],
      valid = Number.isFinite(w?.usedPercent) && w.resetsAt * 1000 > Date.now(),
      left = valid ? 100 - w.usedPercent : null;
    if (!valid) return row(label, "Свіжого вимірювання немає");
    const desc = left + "% доступно · " + label;
    return `<div class="capacity"><svg role="img" aria-label="${e(desc)}" viewBox="0 0 100 100"><circle cx="50" cy="50" r="44"/><circle class="actual" stroke-dasharray="${left} 100" transform="rotate(-90 50 50)" pathLength="100" cx="50" cy="50" r="44"/><text x="50" y="56" text-anchor="middle">${left}%</text></svg><div><b>${label}</b><small>Ліміт оновиться · ${date(w.resetsAt * 1000)}</small><small>${w.usedPercent >= D.limits[key] ? "Фонові запуски на паузі" : "Фонова пауза після " + D.limits[key] + "%"}</small></div></div>`;
  };
  return (
    `<div class="resourceLead"><section><div class="overline">Наради й доручення · 7 днів</div><div class="reachValue"><b>${recent.length ? num(total) : "—"}</b> токенів</div>${plot(days, "токенів")}${compactDays}<small>Час Варшави. Пропуски означають відсутність даних.</small></section>
 <section><div class="overline">Залишок підписки Codex</div>${meter("primary", "Коротке вікно")}${meter("secondary", "Тижневе вікно")}<small>Пауза — внутрішній резерв для вашої роботи. Частки ліміту спільні для всіх сеансів. ${date(D.signals.windows?.at)}</small></section></div>` +
    box(
      "Витрати токенів за фахівцями",
      `<div class="roleBars">${specialist.map(([role, t, n]) => `<button data-person="${D.roles.indexOf(registry(role))}" class="roleUsage">${face(role)}<span><b>${e(alias(role))}</b><small>${e(role)} · ${n} викл.</small><svg aria-hidden="true" width="100%" height="6"><rect width="100%" height="6" rx="3"/><rect width="${(100 * t) / Math.max(1, specialist[0][1])}%" height="6" rx="3"/></svg></span><b>${num(t)}<small>${total ? ((100 * t) / total).toLocaleString("uk-UA", { maximumFractionDigits: 1 }) + "%" : "—"}</small></b></button>`).join("")}</div>`,
      pill("7 днів"),
    ) +
    expand(
      "Як обираються моделі",
      ["L0", "L1", "L2", "L3", "L4"]
        .map((t) => row(routeText(t), "", pill(t)))
        .join("") +
        "<p>Профіль визначається за складністю й ризиками. Запитана модель може відрізнятися від фактичної. Дані показуємо лише за наявності підтвердження.</p>",
    )
  );
}

function failureText(reason) {
  return (
    {
      "Invalid contribution":
        "Попередню відповідь відхилено. Стара версія не зберегла назву поля.",
      "Malformed contribution": "Не вдалося прочитати відповідь моделі.",
      "Resource limit": "Виконання відкладено до оновлення ліміту.",
      "Interrupted invocation requires reconciliation":
        "Виконання перерване. Спершу потрібно перевірити, чи модель завершила роботу.",
      "Unknown invocation outcome; no automatic replay":
        "Результат невідомий. Повторний запуск заблоковано до перевірки.",
      "Failed invocation":
        "Виклик моделі не завершився успішно. Потрібна перевірка виконання.",
    }[reason] || reason
  );
}
function retryButton(j) {
  return j?.canRetry ? btn("Retry step", `data-retry="${e(j.id)}"`, true) : "";
}
async function retryStep(id) {
  const job = commandsList().find((j) => j.id === id && j.canRetry);
  if (!job) return;
  const payload = {
    requestId: crypto.randomUUID(),
    op: "preview",
    intent: "retry",
    context: id,
  };
  const title = "Retry step";
  show(
    title,
    '<p role="status" id="commandStatus">Перевіряю останню невдалу спробу…</p>',
  );
  const sentinel = $("commandStatus");
  try {
    const r = await send(payload);
    if (!sentinel.isConnected || !$("detail").open) return;
    draft = { ...payload, op: "retry", revision: r.revision, confirm: true };
    show(
      title,
      `<p>${e(subject(job.text))}</p><p>${e(failureText(job.reason))}</p><p>${r.preview.replan ? "Оновлений склад учасників. Попередній план збережено." : "Завершені етапи збережено. Продовжимо з невдалого кроку."} Виклики використовують ліміт підписки. Зовнішні дії не дозволено.</p>${r.preview.sequence.map((s) => row(s.name, stageName[s.stage] + " · " + s.model + " · " + s.effort)).join("")}<div class="tools">${btn("Cancel", "data-cancel")}${btn("Confirm retry", 'id="confirm"', true)}</div><p role="status" id="commandStatus"></p>`,
    );
    $("confirm").onclick = confirmDraft;
    $("confirm").focus();
  } catch (err) {
    sentinel.textContent = err.message;
  }
}

let draft = null;
function compose(d) {
  const action = D.actions.find((a) => a.id === d.actionId),
    op = d.intent || "run";
  const lossless = ["reject", "postpone"].includes(op);
  const choices = [
    ["ask", "Question"],
    ["assessment", "Assessment"],
    ["opinion", "Second opinion"],
    ["task", "Assignment"],
    ["review", "Review"],
    ["discussion", "Discussion"],
    ["meeting", "Special meeting"],
    ["challenge", "Challenge"],
    ["reconsider", "Reconsider with new evidence"],
  ];
  const roles = registry(d.compose)
    ? [d.compose]
    : op === "discuss"
      ? [
          action?.owner || "Product Manager",
          action?.owner === "Product Data Analyst"
            ? "CTO"
            : "Product Data Analyst",
        ]
      : [];
  show(
    action ? titleText(action.action) : "Command center",
    `<div class="compose">
 ${action ? row("Межі рішення", action.action, tag(op)) : ""}
 <label>Request <textarea id="instructions" maxlength="2400" rows="4" placeholder="Ask the team a question…" required></textarea></label>
 ${op === "postpone" ? '<label>New date <input id="deadline" type="date" min="' + daysAgo(-1) + '" max="' + daysAgo(-90) + '"></label>' : ""}
 ${op === "run" ? `<label>Work type <select id="mode">${opts(choices, d.mode || "ask")}</select></label>` : ""}
 ${lossless ? "" : `<details ${roles.length || op === "delegate" ? "open" : ""}><summary>Specialists · ${roles.length ? roles.map(e).join(", ") : "Auto-select"}</summary><div class="pickers">${D.roles.map((r) => `<label><input type="checkbox" name="specialist" value="${e(r.name)}" ${roles.includes(r.name) ? "checked" : ""}>${face(r.name)} ${e(r.name)}</label>`).join("")}</div></details>`}
 <small>Лише приватна робота з перевіреними зведеннями. Не додавайте паролі, ключі чи персональні дані. Запит буде збережено на Mac і передано моделі після підтвердження.</small>
 <p role="status" id="commandStatus"></p>${btn("Preview workflow", 'id="plan"', true)}</div>`,
  );
  $("instructions").focus();
  $("plan").onclick = async () => {
    const b = $("plan"),
      text = $("instructions").value.trim(),
      selected = [
        ...document.querySelectorAll("input[name=specialist]:checked"),
      ].map((x) => x.value),
      mode = $("mode")?.value || d.mode || "ask";
    if (
      text.length < 3 ||
      selected.length >
        (op === "discuss" || ["meeting", "discussion"].includes(mode)
          ? 10
          : 4) ||
      (op === "delegate" && selected.length !== 1) ||
      (action && op !== "discuss" && selected.length > 1) ||
      (op === "postpone" && !$("deadline").value)
    ) {
      $("commandStatus").textContent =
        "Додайте пояснення. Для делегування виберіть одного учасника, для наради — до десяти, для звичайного завдання — до чотирьох.";
      return;
    }
    b.disabled = true;
    const payload = {
      requestId: crypto.randomUUID(),
      op: "preview",
      intent: op,
      mode,
      text: op === "postpone" ? $("deadline").value + " | " + text : text,
      roles: selected,
      context: d.context || "",
      actionId: d.actionId || "",
    };
    try {
      const r = await send(payload);
      if (!b.isConnected || !$("detail").open) return;
      draft = { ...payload, op, revision: r.revision, confirm: true };
      show(
        "Confirm workflow",
        `<article>${e(payload.text)}</article>${lossless ? "" : row("Заплановано викликів", r.preview.sequence.length + " · кожен використовує ліміт підписки")}${action ? row("Рішення", action.action, tag(op)) : ""}<p>${lossless ? "Запис у приватному журналі." : "Завдання обмежене аналізом і письмовою відповіддю. Не надає дозволу на витрати, реліз, публікації чи зміну облікового запису."}</p>` +
          (lossless
            ? ""
            : r.preview.sequence
                .map(
                  (s) =>
                    `<div class="byline">${face(s.name)}<div><b>${e(s.name)}</b><small>${e(registry(s.name)?.focus)}</small><small>${e(stageName[s.stage])} · ${e(routeText(s.tier))} · ${e(s.model)} · ${e(s.effort)}</small></div>${tag(s.status)}</div>`,
                )
                .join("")) +
          `<div class="tools">${btn("Cancel", "data-cancel")}${btn("Confirm · " + op, 'id="confirm"', true)}</div><p role="status" id="commandStatus"></p>`,
      );
      $("confirm").focus();
      $("confirm").onclick = confirmDraft;
    } catch (err) {
      if (b.isConnected) {
        $("commandStatus").textContent = err.message;
        b.disabled = false;
      }
    }
  };
}
async function send(payload) {
  let res;
  try {
    res = await fetch("/command", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Studio-Token": D.token,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw Error(
      "Зв’язок втрачено. Перевірте стан на сторінці Live operations.",
    );
  }
  if (!res.ok)
    throw Error(
      {
        409: "Запис змінився. Оновіть сторінку та перевірте план.",
        403: "Сесію оновлено. Перезавантажте сторінку.",
        503: "Сервіс зайнятий. Повторіть підтвердження цього запиту.",
      }[res.status] ||
        "Не вдалося перевірити запит. Перевірте текст, дату й учасників.",
    );
  return await res.json();
}
async function confirmDraft() {
  const b = $("confirm");
  b.disabled = true;
  try {
    const result = await send(draft);
    draft = null;
    $("detail").close();
    if (result.status === "queued") {
      factoryView = "Live operations";
      location.hash = "factory";
    }
    await load();
  } catch (err) {
    if (b.isConnected) {
      $("commandStatus").textContent = err.message;
      b.disabled = false;
    }
  }
}
function stopPlay() {
  clearInterval(timer);
  timer = null;
}
function replayFrame() {
  render();
  document
    .querySelector(".checkpoint[aria-pressed=true]")
    ?.scrollIntoView({ block: "nearest", inline: "center" });
}
function workspaceClick(b) {
  const d = b.dataset;
  if (d.moreProfile !== undefined) {
    const target =
      $("profile-work")?.nextElementSibling?.querySelector("summary");
    if (target) {
      target.focus();
      target.scrollIntoView({ block: "start" });
    }
    return true;
  }
  if (d.retry) {
    retryStep(d.retry);
    return true;
  }
  if (d.meetingLink) {
    councilId = d.meetingLink;
    thread = "";
    roomView = "Executive summary";
    $("detail").close();
    location.hash = "meetings";
    render();
    return true;
  }
  if (d.founder != null) {
    show(
      "Founder",
      `<div class="profile">${face("Maksym")}<div><h2>Maksym</h2><p>CEO · Founder · Product Owner</p></div></div><p>Стратегія, фінансування, зміни доступу та рішення про релізи належать засновнику.</p>${btn("Custom portrait", "data-photo")}<input type="file" id="localphoto" accept="image/png,image/webp,image/jpeg" hidden><p><small>Локальне фото зберігається лише в цьому браузері. Зображення не надсилається до сервісу чи моделей.</small></p>${btn("Restore emblem", "data-reset-photo")}`,
    );
    return true;
  }
  if (d.photo != null) {
    $("localphoto").click();
    return true;
  }
  if (d.resetPhoto != null) {
    localStorage.removeItem("founder");
    location.reload();
    return true;
  }
  if (d.compose != null) {
    compose(d);
    return true;
  }
  if (d.cancel != null) {
    draft = null;
    $("detail").close();
    return true;
  }
  if (d.read != null) {
    load();
    return true;
  }
  if (d.export != null) {
    exportCSV();
    return true;
  }
  if (d.source) {
    const c = allCalls().find(
      (x) => x.source === d.source && x.index === +d.idx,
    );
    if (c) show(c.role, contribution(c));
    return true;
  }
  if (d.job) {
    const j = commandsList().find((x) => x.id === d.job);
    if (j) show("Command history", jobPanel(j));
    return true;
  }
  if (d.replay) {
    stopPlay();
    replayId = d.replay;
    cursor = 0;
    factoryView = "Historical workflow";
    location.hash = "factory";
    render();
    return true;
  }
  if (d.play != null) {
    if (timer) stopPlay();
    else {
      const h = histories().find((x) => x.id === replayId);
      if (cursor === h.items.length - 1) cursor = 0;
      timer = setInterval(() => {
        if (++cursor >= h.items.length - 1) {
          cursor = h.items.length - 1;
          stopPlay();
        }
        replayFrame();
      }, 1800);
    }
    replayFrame();
    $("main").querySelector("[data-play]")?.focus({ preventScroll: true });
    return true;
  }
  if (d.factory) {
    stopPlay();
    factoryView = d.factory;
  } else if (d.room) roomView = d.room;
  else if (d.range) range = parseInt(d.range) || 0;
  else if (d.dept) {
    collapsed.has(d.dept) ? collapsed.delete(d.dept) : collapsed.add(d.dept);
  } else if (d.zoom != null) {
    zoom = +d.zoom ? Math.max(70, Math.min(170, zoom + Number(d.zoom))) : 100;
  } else if (d.move || d.cursor != null) {
    stopPlay();
    cursor = Math.max(0, d.move ? cursor + +d.move : Number(d.cursor));
    replayFrame();
    return true;
  } else return false;
  const k = Object.keys(d)[0];
  render();
  [...document.querySelectorAll("[data-" + k + "]")]
    .find((x) => x.dataset[k] === d[k])
    ?.focus({ preventScroll: true });
  return true;
}
function bindWorkspace() {
  const bind = (id, change) => {
    if ($(id))
      $(id).onchange = (ev) => {
        change(ev.target.value);
        render();
        $(id)?.focus({ preventScroll: true });
      };
  };
  bind("dept", (v) => (department = v));
  bind("history", (v) => {
    stopPlay();
    replayId = v;
    cursor = 0;
  });
  bind("session", (v) => {
    councilId = v;
    thread = "";
  });
  bind("topic", (v) => (thread = v));
  bind("sort", (v) => (journalSort = v));
  bind("statusFilter", (v) => (journalStatus = v));
  if ($("scrub"))
    $("scrub").oninput = (ev) => {
      stopPlay();
      cursor = +ev.target.value;
      replayFrame();
      $("scrub").focus({ preventScroll: true });
    };
  if ($("findDecision"))
    $("findDecision").oninput = (ev) => {
      filterText = ev.target.value;
      $("ledger").innerHTML = ledger();
    };
  const pad = document.querySelector(".orgpad");
  if (pad) {
    pad.firstElementChild.style.zoom = zoom + "%";
    pad.onpointerdown = (ev) => {
      if (ev.target.closest("button") || ev.pointerType === "touch") return;
      const [x, y, left, top] = [
        ev.clientX,
        ev.clientY,
        pad.scrollLeft,
        pad.scrollTop,
      ];
      pad.setPointerCapture(ev.pointerId);
      pad.onpointermove = (q) => {
        pad.scrollTo(left + x - q.clientX, top + y - q.clientY);
      };
      pad.onlostpointercapture = () => (pad.onpointermove = null);
    };
  }
  applyFounder();
}
function applyFounder() {
  if (/^data:image\/webp;base64,/.test(localStorage.founder || ""))
    document
      .querySelectorAll('img[src="/founder.svg"]')
      .forEach((img) => (img.src = localStorage.founder));
}
document.addEventListener("change", async (ev) => {
  if (ev.target.id !== "localphoto") return;
  const f = ev.target.files[0];
  if (
    !f ||
    !["image/png", "image/jpeg", "image/webp"].includes(f.type) ||
    f.size > 5000000
  )
    return;
  const bmp = await createImageBitmap(f),
    a = document.createElement("canvas"),
    dim = Math.min(bmp.width, bmp.height);
  a.width = a.height = 256;
  a.getContext("2d").drawImage(
    bmp,
    (bmp.width - dim) / 2,
    (bmp.height - dim) / 2,
    dim,
    dim,
    0,
    0,
    256,
    256,
  );
  bmp.close();
  localStorage.founder = a.toDataURL("image/webp", 0.9);
  applyFounder();
});
window.addEventListener("hashchange", stopPlay);
async function refreshWorkspace() {
  if (!D || document.hidden || refreshing) return;
  document
    .querySelectorAll("[data-since]")
    .forEach(
      (t) =>
        (t.textContent = duration(
          (Date.now() - Date.parse(t.dataset.since)) / 1000,
        )),
    );
  const focused = document.activeElement,
    live = view === "factory" && factoryView === "Live operations";
  if (
    $("detail").open ||
    timer ||
    focused.matches("select,textarea,input") ||
    document.querySelector("main details[open]") ||
    (!live && Date.now() - syncedAt < 29000)
  )
    return;
  refreshing = true;
  try {
    const res = await fetch("/data", { cache: "no-store" });
    if (!res.ok) throw Error();
    const next = await res.json(),
      old = JSON.stringify([
        D.councils,
        D.commands,
        D.actions,
        D.business?.refreshedAt,
      ]);
    const changed =
      old !==
        JSON.stringify([
          next.councils,
          next.commands,
          next.actions,
          next.business?.refreshedAt,
        ]) || !liveConnected;
    const before = allCalls();
    D = next;
    gh = signal("github") || {};
    runs = gh.runs || [];
    lab = signal("growth") || {};
    health = lab.health || {};
    syncedAt = Date.now();
    liveConnected = true;
    if (changed) {
      const saved = focused.closest("main button")?.outerHTML;
      render();
      if (saved)
        [...document.querySelectorAll("main button")]
          .find((b) => b.outerHTML === saved)
          ?.focus({ preventScroll: true });
      if (live)
        for (const c of allCalls()) {
          if (
            !running(c.status) ||
            c.stage === "analysis" ||
            before.some((o) => o.source === c.source && o.index === c.index)
          )
            continue;
          const job = commandsList().find((j) => j.id === c.source),
            index = job?.sequence.findIndex(
              (x) => x.name === c.role && x.stage === c.stage,
            );
          if (index > 0 && job.results.some((r) => r.answer))
            document
              .querySelector(
                '[data-step="' + CSS.escape(c.source + "-" + index) + '"]',
              )
              ?.classList.add("handoff");
        }
    }
  } catch {
    liveConnected = false;
  } finally {
    refreshing = false;
  }
  if ($("connection"))
    $("connection").textContent =
      (liveConnected ? "Connected" : "Offline · last seen") +
      " · " +
      date(syncedAt);
}
