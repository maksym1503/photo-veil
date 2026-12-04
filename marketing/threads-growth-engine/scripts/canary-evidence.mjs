// A bounded acceptance check, not a claim that sampled telemetry proves every request's CPU.
export function certifyCanaryTelemetry(
  health,
  post,
  reservation,
  now = Date.now(),
) {
  const time = (value) => (typeof value === "string" ? Date.parse(value) : NaN);
  const checked = time(health?.checked_at),
    start = time(health?.window_start),
    end = time(health?.window_end),
    last = time(health?.last_sample_at),
    published = time(post?.published_at),
    dispatch = time(reservation?.reserved_at);
  let incidents;
  try {
    incidents = JSON.parse(health?.incidents_json);
  } catch {
    throw Error("Canary telemetry incidents malformed");
  }
  if (
    ![checked, start, end, last, published, dispatch].every(Number.isFinite) ||
    health.valid !== 1 ||
    !Array.isArray(incidents) ||
    incidents.length ||
    !Number.isInteger(health.sample_count) ||
    health.sample_count < 1 ||
    typeof health.max_p99_ms !== "number" ||
    !Number.isFinite(health.max_p99_ms) ||
    health.max_p99_ms < 0 ||
    health.max_p99_ms > 10 ||
    health.errors !== 0 ||
    checked < now - 20 * 60000 ||
    checked > now + 60000 ||
    start > dispatch ||
    dispatch > published + 1000 ||
    end < published + 120000 ||
    last < published ||
    last > end ||
    end > checked + 1000 ||
    reservation.post_id !== post.id ||
    reservation.account_id !== post.account_id ||
    post.status !== "published" ||
    !post.remote_id ||
    !post.permalink
  )
    throw Error(
      "Canary publication and post-dispatch telemetry coverage not verified",
    );
  return {
    checkedAt: health.checked_at,
    windowStart: health.window_start,
    windowEnd: health.window_end,
    lastSampleAt: health.last_sample_at,
    reservedAt: reservation.reserved_at,
    publishedAt: post.published_at,
    postId: post.id,
    remoteId: post.remote_id,
    permalink: post.permalink,
    sampleCount: health.sample_count,
    maxReportedP99Ms: health.max_p99_ms,
    errors: health.errors,
    evidenceKind:
      "sampled provider interval covering publication; not an absolute CPU guarantee",
  };
}
