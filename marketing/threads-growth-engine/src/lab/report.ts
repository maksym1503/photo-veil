import { Lab, commit, record, unpaused } from "./store";
import { nowISO, one } from "../types";
import { intelligence, Sample } from "./learning";
import { evaluate } from "./experiments";
import { eligibleIdeas } from "./inference";
import type { Post } from "../types";

export async function weeklyReport(
  l: Lab,
  d: {
    samples: Sample[];
    recent: Post[];
    experiments: ReturnType<typeof evaluate>;
    stock: { shortfall: number };
  },
) {
  const at = nowISO(),
    start = new Date(Date.parse(at) - 7 * 86400000).toISOString();
  const monday = new Date(at);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const week = monday.toISOString().slice(0, 10);
  const { mature, fatigue } = intelligence(
    d.samples.filter((s) => s.observed_at >= start && s.observed_at <= at),
    d.recent,
    [],
  );
  const counts = await one<{
    ranking: number;
    warnings: number;
    blocked: number;
    approved: number;
    automatic: number;
    rotated: number;
    issues: number;
    ai: number;
  }>(
    l.env,
    `SELECT count(*) FILTER(WHERE action='Applied strategy') ranking,
    count(*) FILTER(WHERE action='Inventory warning') warnings,
    count(*) FILTER(WHERE action='Lab task stopped') blocked,
    count(*) FILTER(WHERE action='Owner approved proposal') approved,
    count(*) FILTER(WHERE action='Autonomously queued proposal') automatic,
    count(*) FILTER(WHERE action='Replaced upcoming demonstration') rotated,
    (SELECT count(*) FROM posts WHERE account_id=? AND scheduled_at>=? AND scheduled_at<=? AND status IN('missed','failed','ambiguous')) issues,
    (SELECT count(*) FROM lab_inference WHERE scope=? AND at>=? AND status!='accepted') ai
    FROM lab_activity WHERE scope=? AND at>=?`,
    l.account,
    start,
    at,
    l.scope,
    start,
    l.scope,
    start,
  );
  const idea = (await eligibleIdeas(l))[0];
  const winner = d.experiments.find((t) => t.winner);
  const upcoming = d.experiments.find((t) =>
    ["active", "proposed"].includes(t.status),
  );
  const report = {
    at,
    start: start.slice(0, 10),
    end: at.slice(0, 10),
    learned:
      (mature.n
        ? mature.n +
          " eligible 72-hour observations this week. " +
          mature.actions +
          " actions on " +
          mature.views +
          " views. "
        : "No eligible mature observations this week. ") +
      (winner?.decision ?? "No supported experiment winner.") +
      " " +
      (fatigue[0] ?? ""),
    changed:
      counts!.ranking +
      " ranking passes, " +
      counts!.automatic +
      " automatic admissions including " +
      counts!.rotated +
      " replacements, and " +
      counts!.approved +
      " individual approvals over seven days. " +
      d.stock.shortfall +
      " publishing slots still open in the coming two weeks.",
    failed:
      counts!.issues +
      " publishing incidents, " +
      counts!.blocked +
      " stopped Lab jobs, " +
      counts!.warnings +
      " supply warnings, " +
      counts!.ai +
      " unsuccessful or unconfirmed model runs. " +
      mature.excluded +
      " excluded 72-hour observations.",
    next:
      (upcoming
        ? "Test this hypothesis — " + upcoming.hypothesis
        : "Review completed trials before the next comparison.") +
      (idea ? " Proposed by Workers AI — " + idea.hypothesis : ""),
  };
  await commit(
    l,
    [
      l.env.DB.prepare(
        "INSERT INTO lab_weekly VALUES(?,?,?,?) ON CONFLICT(scope,week) DO UPDATE SET at=excluded.at, report=excluded.report WHERE excluded.at>=lab_weekly.at",
      ).bind(l.scope, week, at, JSON.stringify(report)),
      record(
        l,
        "Weekly executive report",
        "Trailing seven days",
        "Measured by observation date, UTC",
        "Review before changing direction",
        report.learned,
      ),
    ],
    unpaused,
  );
  return report;
}
