"use strict";

let labState = null;
let labError = "";
let labLoading = false;
let labSequence = 0;
let labAttemptGeneration = null;

const labEsc = (value) => esc(value);
const labNum = (value) =>
  typeof value === "number" && Number.isFinite(value)
    ? value.toLocaleString("en-US", { maximumFractionDigits: 2 })
    : "—";
const labPct = (value) =>
  typeof value === "number" && Number.isFinite(value)
    ? `${(value * 100).toFixed(1)}%`
    : "Not enough evidence";
const labDate = (value) => {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime())
    ? date.toLocaleString([], {
        timeZone: "America/New_York",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
      })
    : "Date unavailable";
};
const labHttpsUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
};
const labThreadsUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      ["threads.net", "threads.com"].some(
        (host) => url.hostname === host || url.hostname.endsWith(`.${host}`),
      )
      ? url.href
      : null;
  } catch {
    return null;
  }
};
const labLink = (value, label = value) => {
  const href = labHttpsUrl(value);
  return href
    ? `<a href="${labEsc(href)}" target="_blank" rel="noopener noreferrer">${labEsc(label)}</a>`
    : labEsc(label || "");
};
const labEmpty = (message) => `<div class="lab-empty">${labEsc(message)}</div>`;
const labPanel = (title, sub, content, cls = "") =>
  `<section class="lab-panel ${cls}"><div class="lab-panel-head"><div><h2>${labEsc(title)}</h2>${sub ? `<p>${labEsc(sub)}</p>` : ""}</div></div>${content}</section>`;
const labRows = (items, empty) =>
  items?.length
    ? items.length > 10
      ? `<details class="lab-fold"><summary>Show ${labNum(items.length)} records</summary><div class="lab-list">${items.map((x) => `<article class="lab-row">${x}</article>`).join("")}</div></details>`
      : `<div class="lab-list">${items.map((x) => `<article class="lab-row">${x}</article>`).join("")}</div>`
    : labEmpty(empty);
const labContextGeneration = () => state?.accountContext?.generation;

async function loadGrowthLab() {
  if (!token || !state || screen() !== "lab") return;
  const seq = ++labSequence;
  const accountGeneration = labContextGeneration();
  labAttemptGeneration = accountGeneration;

  labLoading = true;
  render();
  try {
    const result = await api("/api/lab");
    if (seq !== labSequence || accountGeneration !== labContextGeneration())
      return;
    if (
      !Number.isInteger(result.generation) ||
      result.generation !== accountGeneration ||
      !Number.isInteger(result.version)
    )
      throw Error("Growth Lab account context changed. Refresh the workspace.");
    labState = result;
    labError = "";
  } catch (error) {
    if (seq === labSequence)
      labError = error.message || "Growth Lab could not load.";
  } finally {
    if (seq === labSequence) {
      labLoading = false;
      render();
    }
  }
}

function labWindow(label, data) {
  const w = data || {};
  const peak = Math.max(0.01, ...(w.series || []).map((p) => p.score || 0));
  const ranks = (rows) =>
    rows?.length
      ? `<ol class="lab-rank">${rows
          .slice(0, 3)
          .map(
            (r) =>
              `<li><strong>${r.url ? labLink(r.url, r.text || r.url) : labEsc(r.text || "Post")}</strong><span>${labNum(r.views)} views · ${labNum(r.actions)} actions · ${labPct(r.score)}</span></li>`,
          )
          .join("")}</ol>`
      : labEmpty("No ranked posts in this window yet.");
  return `<div class="lab-window"><div class="lab-muted">${labEsc(label)} ${w.available === false ? "· Analytics unavailable" : w.unavailable_reason ? `· ${labEsc(w.unavailable_reason)}` : w.n ? `· Daily actions per view · peak ${labPct(peak)}` : "· No eligible samples"}</div><div class="lab-metrics"><div><small>Posts sampled</small><strong>${labNum(w.n)}</strong></div><div><small>Views</small><strong>${labNum(w.views)}</strong></div><div><small>Actions</small><strong>${labNum(w.actions)}</strong></div><div><small>Action rate</small><strong>${labPct(w.score)}</strong></div><div><small>Excluded</small><strong>${labNum(w.excluded)}</strong></div></div><div class="lab-series">${(w.series || []).length ? (w.series || []).map((p) => `<span title="${labEsc(p.day)}: ${labNum(p.n)} posts, ${labPct(p.score)}"><i style="height:${((p.score || 0) * 78) / peak}%"></i><small>${labEsc(p.day?.slice(5).replace("-", "/") || "")}</small></span>`).join("") : labEmpty("Trend needs eligible observations.")}</div><div class="lab-two"><div><h3>Strongest</h3>${ranks(w.best)}</div><div><h3>Needs work</h3>${ranks(w.worst)}</div></div>${(w.groups || []).length ? `<details><summary>${w.groups.length} dimension comparisons</summary><div class="lab-group-grid">${w.groups.map((g) => `<div><strong>${labEsc(g.dimension)} · ${labEsc(g.value)}</strong><span>n=${labNum(g.n)} · ${labPct(g.score)}</span><small>${labEsc(g.evidence || "")}</small></div>`).join("")}</div></details>` : labEmpty("No dimension comparisons yet.")}</div>`;
}

function labUsd(micros) {
  return typeof micros === "number" && Number.isFinite(micros)
    ? new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        minimumFractionDigits: 2,
        maximumFractionDigits: 4,
      }).format(micros / 1_000_000)
    : "Unavailable";
}

function labAiStatus(ai = {}) {
  const examples = Array.isArray(ai.examples) ? ai.examples : [];
  const reason = ai.reason || "No fail-closed reason recorded.";
  return `<div class="lab-ai-status">
    <div class="lab-ai-state"><span class="lab-ai-indicator" data-ready="${ai.state === "Operational"}" aria-hidden="true"></span><div><span class="lab-ai-label">Workers AI · ${labEsc(ai.state || "status unavailable")}</span><strong>${labEsc(ai.model || "Model not configured")}</strong><small>${labEsc(ai.provider || "Workers AI")}${ai.attemptAt ? ` · Last attempt ${labDate(ai.attemptAt)}` : " · No attempt recorded"}</small></div></div>
    <div class="lab-ai-facts"><div><small>Last successful generation</small><strong>${ai.successAt ? labDate(ai.successAt) : "None recorded"}</strong></div><div><small>Requests today · UTC</small><strong>${labNum(ai.calls)} / ${labNum(ai.maxCalls)}</strong></div><div><small>Reserved Neurons today</small><strong>${labNum(ai.used)} used · ${labNum(ai.remaining)} remaining</strong><small>Strict allowance: ${labNum(ai.limit)} reserved Neurons</small></div><div><small>Observed tokens</small><strong>${labNum(ai.promptTokens)} prompt · ${labNum(ai.completionTokens)} completion</strong></div><div><small>Authorized additional spend</small><strong>${labUsd(ai.spendMicros)}</strong><small>Spend limit ${labUsd(ai.spendLimitMicros)} · account billing is separate</small></div></div>
    <div class="lab-ai-reason"><strong>Operating status</strong><p>${labEsc(reason)}</p></div>
    ${examples.length ? `<details class="lab-fold lab-ai-examples"><summary>Model-created private concepts & hypotheses · ${labNum(examples.length)}</summary><div class="lab-card-grid">${examples.map((x) => `<article class="lab-ai-example"><span class="lab-tag">${labEsc(x.style || "model concept")}</span><small>${labDate(x.at)}${x.topic ? ` · ${labEsc(x.topic)}` : ""}</small>${x.joke ? `<h3>Joke</h3><p>${labEsc(x.joke)}</p>` : ""}${x.tip ? `<h3>Tip</h3><p>${labEsc(x.tip)}</p>` : ""}${x.brief ? `<h3>Brief</h3><p>${labEsc(x.brief)}</p>` : ""}${x.hypothesis ? `<h3>Hypothesis</h3><p>${labEsc(x.hypothesis)}</p>` : ""}</article>`).join("")}</div></details>` : `<div class="lab-ai-examples-empty">No model-created examples are available.</div>`}
  </div>`;
}

function labMix(mix = []) {
  if (!Array.isArray(mix) || !mix.length)
    return labEmpty("Editorial mix data is unavailable.");
  return `<div class="lab-mix-list">${mix
    .map((item) => {
      const target =
        typeof item.target === "number" && Number.isFinite(item.target)
          ? item.target
          : null;
      const actual =
        typeof item.actual === "number" && Number.isFinite(item.actual)
          ? item.actual
          : null;
      const width = actual === null ? 0 : Math.max(0, Math.min(100, actual));
      return `<div class="lab-mix-row"><div class="lab-mix-heading"><strong>${labEsc(item.name || "Editorial lane")}</strong><span>Target ${target === null ? "Unavailable" : `${labNum(target)}%`} · Actual ${actual === null ? "No measured share" : `${labNum(actual)}%`}</span></div><progress aria-label="${labEsc(item.name || "Editorial lane")} actual mix" max="100" value="${width}"></progress></div>`;
    })
    .join("")}</div>`;
}

function labWeekly(report = {}) {
  return `<div class="lab-weekly-meta"><span>${report.start ? labEsc(report.start) : "Period unavailable"}${report.end ? ` – ${labEsc(report.end)}` : ""}</span><span>${report.at ? `Reported ${labDate(report.at)}` : "No report timestamp"}</span></div><div class="lab-weekly-grid">${[
    ["Learned", report.learned],
    ["Changes", report.changed],
    ["Failures", report.failed],
    ["Next", report.next],
  ]
    .map(
      ([label, value]) =>
        `<section><h3>${label}</h3><p>${value ? labEsc(value) : "Not recorded"}</p></section>`,
    )
    .join("")}</div>`;
}

function renderGrowthLab() {
  if (!token)
    return `<div class="lab-shell"><div class="lab-hero"><span class="lab-kicker">PRIVATE · ACCOUNT SCOPED</span><h1>AI Growth Lab</h1><p>Measured learning and reviewable recommendations for your Threads workspace.</p></div>${labPanel("Connect to begin", "Lab data is private to the currently selected account.", labEmpty("Connect your workspace to view live Lab data."))}</div>`;
  if (
    (!labState || labState.generation !== labContextGeneration()) &&
    !labLoading &&
    (labAttemptGeneration !== labContextGeneration() || !labError)
  )
    queueMicrotask(loadGrowthLab);
  const d = labState;
  const c = d?.config || {};
  const inv = d?.inventory || {};
  const mode = state?.settings?.pause
    ? "Publishing paused"
    : d?.automaticPublishing ? "Autonomous · Level 3" : "Reviewed queue only";
  const fresh = d && d.generation === labContextGeneration();
  const body = !fresh
    ? labLoading
      ? `<div class="lab-loading"><span></span>Loading account-scoped evidence…</div>`
      : labEmpty(labError || "No current account-scoped Lab data.")
    : `
    <div class="lab-hero"><div><span class="lab-kicker">VEIL  /  THREADS  ·  ${["", "ADVISORY", "ASSISTED", "AUTONOMOUS"][c.level]}</span><h1>AI Growth Lab</h1><p>See what earned a response, what to try next, and what needs your review.</p></div><button class="button" data-lab-action="refresh">Refresh data</button></div>
    <nav aria-label="Growth Lab sections" class="lab-jump" style="display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 20px"><a class="button" href="#lab-ai">AI status & cost</a><a class="button" href="#lab-mix">Editorial mix</a><a class="button" href="#lab-weekly">Weekly report</a><a class="button" href="#lab-community">Community suggestions</a><a class="button" href="#lab-controls">Controls & permissions</a><a class="button" href="#lab-performance">Performance</a><a class="button" href="#lab-creative">Creative studio</a></nav>
    <div class="lab-summary"><div><span>Publishing inventory</span><strong>${labNum(inv.approved)} approved · ${labNum(inv.days)} days</strong><small>${labNum(inv.visuals)} visuals · ${labNum(inv.shortfall)} short of 14 days</small></div><div><span>Creative proposals</span><strong>${labNum(d.creative?.length || 0)}</strong><small>${d.automaticPublishing ? "Automatic selection active" : "Private until individually reviewed"}</small></div><div><span>Replies today</span><strong>${labNum(d.used)} / ${labNum(c.dailyLimit)} used</strong><small>${c.own === "auto" || c.external === "auto" ? (d.capabilities?.own || d.capabilities?.external ? "Auto where permitted" : "Waiting for Meta permissions") : "Manual review required"}</small></div><div><span>Publishing</span><strong>${labEsc(mode)}</strong><small>Lab cannot bypass existing queue safeguards</small></div></div>
    <div id="lab-ai"></div>${labPanel("Workers AI status & strict allowance", "Daily reservations protect the included allocation. Token counts are shown when reported.", labAiStatus(d.generationAI))}
    <div id="lab-performance"></div>
    <div class="lab-section-title"><span>01</span><div><h2>Activity & performance</h2><p>24h early indicators and 72h mature outcomes stay separate. Engagement is not acquisition.</p></div></div>
    <div class="lab-two">${labPanel("Early signal · 24 hours", "Early read. Rankings use a 25-view prior.", labWindow("Early", d.performance?.early))}${labPanel("Mature signal · 72 hours", "Decisions use matched posts. Group rates use a 50-view prior.", labWindow("Mature", d.performance?.mature))}</div>
    ${labPanel(
      "Fatigue & evidence gaps",
      "Signals are hypotheses, not causal findings.",
      labRows(
        [
          ...(d.performance?.fatigue || []),
          ...(d.performance?.hypotheses || []),
        ].map((x) => labEsc(x)),
        "No fatigue signal has enough evidence to show.",
      ),
    )}
    <div class="lab-section-title"><span>02</span><div><h2>Experiments</h2><p>Matched comparisons need sufficient observations; uncertainty is shown with every result.</p></div></div>
    ${(d.experiments || []).length ? `<div class="lab-card-grid">${(d.experiments || []).map((x) => `<article class="lab-panel"><span class="lab-tag">${labEsc(x.status || "proposed")}</span><h3>${labEsc(x.hypothesis || "Experiment")}</h3><p>${labEsc(x.controls || "")}</p>${(x.variants || []).length ? `<p>Variants: ${(x.variants || []).map(labEsc).join(" · ")}</p>` : ""}<div class="lab-arms">${(x.arms || []).map((a) => `<div><strong>${labEsc(a.name)}</strong><span>n=${labNum(a.n)} · ${labPct(a.score)}</span></div>`).join("")}</div><p class="lab-muted">${labEsc(x.metric || "Metric unavailable")} · ${labEsc(x.confidence || "Uncertainty unavailable")}</p><p>${labEsc(x.decision || "No decision")}${x.next ? ` · Next: ${labEsc(x.next)}` : ""}</p><small>${labDate(x.at)}</small></article>`).join("")}</div>` : labPanel("No experiments yet", "No results are invented when a comparison has not run.", labEmpty(c.experiments ? "No experiment has enough eligible matched evidence yet." : "Enable experiments in controls to collect bounded comparisons."))}
    <div id="lab-creative"></div><div class="lab-section-title"><span>03</span><div><h2>Creative studio</h2><p>Daily planning fills gaps in the next 14 days. Preview extends 14 days beyond covered inventory. ${d.automaticPublishing ? "Eligible proposals enter the queue automatically." : "Only individual approvals enter the queue."}</p></div><button class="button primary" data-lab-action="run" ${!c.content || c.level < 2 ? "disabled" : ""}>Preview next 14 days</button></div>
    <details class="lab-fold"><summary>Show ${labNum(d.creative?.length || 0)} proposals for individual review</summary><div class="lab-card-grid">${(d.creative || []).length ? d.creative.map((x) => `<article class="lab-panel"><div class="lab-creative-preview">${x.media ? media({ media_json: JSON.stringify([x.media]) }) : `<span>Text-first concept</span>`}</div><div class="lab-creative-meta"><span class="lab-tag">${labEsc(x.lane || "proposal")}</span>${x.mix ? `<span class="lab-tag">${labEsc(x.mix)}</span>` : ""}<span>Originality ${labNum(x.score)}/100</span></div><h3>${labEsc(x.topic || x.brief || "Content proposal")}</h3>${x.brief ? `<p class="lab-muted">Brief: ${labEsc(x.brief.replace("|", " / "))}</p>` : ""}<p class="lab-copy">${labEsc(x.text || "")}</p><p class="lab-muted">${labEsc(x.reason || "No explanation supplied")} · Origin: ${labEsc(x.origin || "Unavailable")}</p><p class="lab-muted">${labDate(x.at)}${x.scheduled_at ? ` · Scheduled ${labDate(x.scheduled_at)}` : ""}${x.experiment ? ` · Experiment ${labEsc(x.experiment)}` : ""}${x.variant ? ` · Variant ${labEsc(x.variant)}` : ""}</p><div class="lab-actions"><button class="button primary" data-lab-action="approve" data-id="${labEsc(x.id)}" data-revision="${labEsc(x.revision)}" ${!c.publishing || c.level < 2 || (x.experiment && !c.experiments) || (x.media && !c.visuals) ? "disabled" : ""}>Review & queue</button><button class="button" data-lab-action="reject" data-id="${labEsc(x.id)}" data-revision="${labEsc(x.revision)}">Dismiss</button></div></article>`).join("") : labPanel("No proposals yet", "The Lab does not fabricate example content.", labEmpty(c.content ? "Run a private proposal cycle to create account-specific drafts." : "Enable content proposals in controls to make private drafts."))}</div></details>
    <div id="lab-community"></div><div class="lab-section-title"><span>04</span><div><h2>Community</h2><p>Supplied links are manual only. Automatic replies require Meta permissions and an eligible question.</p></div></div>
    <div class="lab-community-tools"><label>Public Threads URL<input id="lab-discover-url" type="url" placeholder="https://www.threads.net/@…/post/…"></label><label>Context<textarea id="lab-discover-text" rows="2" placeholder="Paste the public post text. No private details."></textarea></label><button class="button" data-lab-action="discover" ${!c.discovery || c.level < 2 ? "disabled" : ""}>Suggest a reply</button></div>
    ${labRows(
      (d.community || []).map((x) => {
        const send =
          !x.manualOnly &&
          c.level >= 2 &&
          ((x.kind === "own" && c.own !== "off" && d.capabilities?.own) ||
            (x.kind !== "own" &&
              c.external !== "off" &&
              d.capabilities?.external));
        return `<div class="lab-community-row"><div><span class="lab-tag">${labEsc(x.kind)} · ${labEsc(x.status)}${x.recurring ? " · recurring" : ""}${x.manualOnly ? " · manual only" : ""}</span><p>${labEsc(x.text || "")}</p>${x.suggestion ? `<blockquote>${labEsc(x.suggestion)}</blockquote>` : ""}<small>${x.url ? `${labLink(x.url, "Open Threads conversation ↗")} · ` : ""}${labDate(x.at)}${x.metrics ? ` · ${labNum(x.metrics.likes)} likes, ${labNum(x.metrics.replies)} replies, ${labNum(x.metrics.views)} views` : " · metrics unavailable"}</small></div>${x.status === "suggested" ? `<div class="lab-actions">${x.suggestion ? `<button class="button ${send ? "primary" : ""}" data-lab-action="reply" data-send="${send}" data-id="${labEsc(x.id)}" data-revision="${labEsc(x.revision)}">${send ? "Review & send" : "Copy / open in Threads"}</button>` : ""}<button class="button" data-lab-action="dismiss" data-id="${labEsc(x.id)}" data-revision="${labEsc(x.revision)}">Dismiss</button></div>` : ""}</div>`;
      }),
      "No community suggestions. Discovery is opt-in and uses only verified, permitted sources.",
    )}
    <div class="lab-section-title"><span>05</span><div><h2>Strategy & business impact</h2><p>Directional evidence is separated from attributable acquisition.</p></div></div>
    <div class="lab-two">${labPanel("Strategy & topic signals", "Recommendations are advisory; trends are not proof of performance.", labRows([...(d.strategy || []).map((x) => `<strong>${labEsc(x.recommended || x.current || "Strategy recommendation")}</strong><p>${labEsc("Previous · " + x.previous + " · Current · " + x.current)} ${x.applied ? "· applied" : "· advisory"}</p><small>${labEsc(x.evidence || "Evidence unavailable")} · ${labDate(x.at)}</small>`), ...(d.trends || []).map((x) => `<strong>${labEsc(x.topic)}</strong><p>${labEsc(x.idea || "")}</p><small>${labEsc(x.source || "Source unavailable")} · ${labEsc(x.assessment || "Not assessed")} · ${labDate(x.at)}</small>`)], "No strategy or topic signals recorded."))}${labPanel(
      "Business impact · verified acquisition",
      "Only configured, measured acquisition sources appear here. Engagement does not imply installs or customers.",
      labRows(
        (d.acquisition || []).map(
          (x) =>
            `<strong>${labEsc(x.metric || "Metric")} · ${x.suppressed ? "suppressed" : labNum(x.value)}</strong><p>${labEsc(x.campaign || "Campaign unavailable")} · ${labEsc(x.start_date || "")} – ${labEsc(x.end_date || "")}</p><small>${labEsc(x.source || "Source unavailable")} · ${labDate(x.reported_at)}</small>`,
        ),
        "Profile visits unavailable. No Apple campaign downloads or subscriptions imported.",
      ),
    )}</div>
    <div class="lab-two"><div id="lab-mix"></div>${labPanel("Editorial mix vs target", "Actual shows private proposals. Existing approvals keep their original mix.", labMix(d.mix))}<div id="lab-weekly"></div>${labPanel("Weekly executive report", "Most recent account-scoped report.", labWeekly(d.weekly))}</div>
    <details class="lab-fold"><summary>Audience observations · ${(d.performance?.followers || []).length} follower snapshots and ${(d.performance?.clicks || []).length} click rows</summary>${labPanel(
      "Audience & tracked clicks",
      "Follower counts are observations. Click totals do not establish attribution.",
      `<div class="lab-two"><div>${labRows(
        (d.performance?.followers || []).map(
          (x) =>
            `<strong>${labNum(x.value)} followers</strong><small>${labDate(x.at)}</small>`,
        ),
        "No follower snapshots recorded.",
      )}</div><div>${labRows(
        (d.performance?.clicks || []).map(
          (x) =>
            `<strong>${labNum(x.value)} tracked clicks</strong><p>${labLink(x.url || "", x.url || "URL unavailable")}</p><small>${labDate(x.at)}</small>`,
        ),
        "No tracked link clicks recorded.",
      )}</div></div>`,
    )}</details>
    ${labPanel(
      "Decision log",
      "Recent private Lab activity and expected versus observed outcomes.",
      labRows(
        (d.activity || []).map(
          (x) =>
            `<div class="lab-activity"><span class="lab-tag">${labEsc(x.action || "activity")}</span><p>${labEsc(x.reason || "")}</p><small>${labDate(x.at)} · ${labEsc(x.evidence || "Evidence unavailable")}</small><div>Expected: ${labEsc(x.expected || "Not recorded")} · Actual: ${labEsc(x.actual || "Pending")}</div></div>`,
        ),
        "No Lab activity yet.",
      ),
    )}
    <div id="lab-controls"></div>${labPanel(
      "Controls & permissions",
      "Controls are per generation. Zero budget is enforced; enabling a feature does not grant provider access.",
      `<form id="lab-settings-form" class="lab-settings"><label>Operating level<select name="level">${[1, 2, 3].map((n) => `<option value="${n}" ${c.level === n ? "selected" : ""}>Level ${n}${n === 1 ? " · recommendations" : n === 2 ? " · reviewed work" : " · bounded automation"}</option>`).join("")}</select></label>${[
        ["content", "Content proposals"],
        ["visuals", "Visual proposals"],
        ["experiments", "Experiments"],
        ["strategy", "Strategy learning"],
        ["discovery", "Community discovery"],
        ["publishing", "Queue handoff · automatic at authorized Level 3"],
      ]
        .map(
          ([key, label]) =>
            `<label class="lab-check"><input type="checkbox" name="${key}" ${c[key] ? "checked" : ""}>${label}</label>`,
        )
        .join(
          "",
        )}<label>Own replies<select name="own"><option value="off" ${c.own === "off" ? "selected" : ""}>Off</option><option value="review" ${c.own === "review" ? "selected" : ""}>Review</option><option value="auto" ${c.own === "auto" ? "selected" : ""}>Auto after activation</option></select></label><label>External suggestions<select name="external"><option value="off" ${c.external === "off" ? "selected" : ""}>Off</option><option value="review" ${c.external === "review" ? "selected" : ""}>Review</option><option value="auto" ${c.external === "auto" ? "selected" : ""}>Auto after activation</option></select></label><label>Daily reply limit<input name="dailyLimit" type="number" min="0" max="5" value="${labEsc(c.dailyLimit ?? 0)}"></label><label>Monthly spend cap · locked at $0<input name="budgetMicros" type="number" min="0" max="0" value="0" readonly></label><div class="lab-permissions"><strong>Verified access</strong><span>Read own comments · ${d.capabilities?.readOwn ? "available" : "unverified or disabled"}</span><span>Search: ${d.capabilities?.search ? "available" : "unverified or disabled"}</span><span>Mentions: ${d.capabilities?.mentions ? "available" : "unverified or disabled"}</span><span>Own replies: ${d.capabilities?.own ? "available" : "unverified or disabled"}</span><span>External replies: ${d.capabilities?.external ? "available" : "unverified or disabled"}</span></div><p class="lab-caution">Publishing is ${state?.settings?.pause ? "paused" : "governed by existing account settings"}. Public replies can be irreversible. Saving controls does not change Meta permissions. The separate consent flow requires Meta approval and account review.</p><button class="button primary" type="submit">Save Lab controls</button></form><div class="lab-actions"><button class="button" data-lab-action="research">Verify access &amp; scan</button><button class="button" data-lab-action="consent">Request reply, search &amp; mention access</button></div>`,
    )}
  `;
  return `<div class="lab-shell">${labError ? `<div class="error-box" role="alert">${labEsc(labError)}</div>` : ""}${body}</div>`;
}

async function labMutation(action, payload = {}) {
  if (!labState || labState.generation !== labContextGeneration())
    return notify("Refresh the workspace before making a Lab change.");
  const d = labState;
  if (
    ["run", "approve", "reply", "settings"].includes(action) &&
    (state?.settings?.pause || (action === "run" && !d.config.content))
  ) {
    if (action !== "settings")
      return notify("Check account pause and Lab controls before continuing.");
  }
  if (
    action === "settings" &&
    (payload.config.own === "auto" ||
      payload.config.external === "auto" ||
      payload.config.publishing) &&
    !confirm(
      "Enable the selected automation or publishing controls? Public actions remain subject to account permissions and safeguards.",
    )
  )
    return;
  if (
    action === "approve" &&
    !confirm(
      "Queue this exact proposal as an approved post for the current account? It will not publish immediately.",
    )
  )
    return;
  if (
    action === "reply" &&
    !confirm(
      payload.send
        ? "Send this exact reply publicly now? Verify the target and text. This action may be irreversible."
        : "Copy this exact suggestion and open its public Threads conversation for you to review and post manually?",
    )
  )
    return;
  try {
    let result = await api(`/api/lab/${action}`, "POST", {
      generation: d.generation,
      version: d.version,
      ...payload,
    });
    for (
      let page = 1;
      action === "run" && result.more && page < 6 && labState === d;
      page++
    )
      result = await api("/api/lab/run", "POST", {
        generation: d.generation,
        version: d.version,
        preview: true,
      });
    if (result.generation !== undefined && result.generation !== d.generation)
      throw Error("Account context changed. Refresh the workspace.");
    const manualReply =
      action === "reply" &&
      (!payload.send || result.workflow === "manual_response");
    if (manualReply) {
      const suggestion = (d.community || []).find(
        (x) => x.id === payload.id && x.revision === payload.revision,
      );
      if (suggestion?.suggestion && navigator.clipboard?.writeText)
        await navigator.clipboard
          .writeText(suggestion.suggestion)
          .catch(() => {});
      const target = suggestion?.url && labThreadsUrl(suggestion.url);
      if (target) window.open(target, "_blank", "noopener,noreferrer");
    }
    if (action === "approve") await refresh();
    await loadGrowthLab();
    notify(
      action === "approve"
        ? "Exact proposal queued for the existing publishing safeguards."
        : action === "reply"
          ? manualReply
            ? "Suggestion copied when permitted; review and post it manually in Threads."
            : "Reply dispatch completed. Check its current status before any further action."
          : "Growth Lab updated.",
    );
  } catch (error) {
    notify(error.message || "Growth Lab action failed.");
  }
}

document.addEventListener("submit", (event) => {
  if (event.target.id !== "lab-settings-form") return;
  event.preventDefault();
  const form = event.target;
  const field = (name) => form.elements.namedItem(name);
  const config = {
    level: Number(field("level").value),
    content: field("content").checked,
    visuals: field("visuals").checked,
    experiments: field("experiments").checked,
    strategy: field("strategy").checked,
    discovery: field("discovery").checked,
    publishing: field("publishing").checked,
    own: field("own").value,
    external: field("external").value,
    dailyLimit: Number(field("dailyLimit").value),
    budgetMicros: 0,
  };
  return labMutation("settings", { config });
});

document.addEventListener("click", async (event) => {
  const section = event.target.closest(".lab-jump a");
  if (section) {
    event.preventDefault();
    document.querySelector(section.hash)?.scrollIntoView();
    return;
  }
  const button = event.target.closest("[data-lab-action]");
  if (!button) return;
  const action = button.dataset.labAction;
  if (action === "refresh") return loadGrowthLab();
  if (action === "research") return labMutation("research");
  if (
    action === "consent" &&
    labState &&
    labState.generation === labContextGeneration()
  ) {
    if (
      !confirm(
        "Request reply creation, keyword search and mentions from Meta? Continue only after app review. Confirming the new connection will pause publishing until resumed.",
      )
    )
      return;
    try {
      const u = new URL(
        (
          await api("/api/oauth/community", "POST", {
            generation: labState.generation,
            confirm: true,
          })
        ).url,
      );
      if (
        u.origin !== "https://threads.com" ||
        u.pathname !== "/oauth/authorize"
      )
        throw Error("Invalid Meta destination.");
      location.assign(u.href);
    } catch (error) {
      notify(error.message);
    }
    return;
  }
  if (action === "run") return labMutation("run", { preview: true });
  if (["approve", "reject", "dismiss", "reply"].includes(action))
    return labMutation(action, {
      id: button.dataset.id,
      revision: button.dataset.revision,
      ...(action === "reply" ? { send: button.dataset.send === "true" } : {}),
    });
  if (action === "discover") {
    const url = document.querySelector("#lab-discover-url")?.value.trim();
    const text = document.querySelector("#lab-discover-text")?.value.trim();
    if (!url || !text)
      return notify(
        "Enter a public Threads URL and context for this research request.",
      );
    if (!labThreadsUrl(url)) return notify("Use a public HTTPS Threads URL.");
    return labMutation("discover", { url, text });
  }
});

if (screen() === "lab") render();
