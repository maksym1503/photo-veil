// Synthetic experiment evidence only. Never used to authorize production publication.
export function sharedCoverage(rows, version, finalProbe, kind = "worker") {
  const start = Date.parse(finalProbe?.startedAt),
    end = Date.parse(finalProbe?.finishedAt),
    finalBucket = Number.isFinite(start)
      ? Math.floor(start / 1000) * 1000
      : NaN;
  const scoped = rows.filter(
    (r) =>
      typeof version === "string" &&
      !!version &&
      r?.dimensions?.scriptVersion === version,
  );
  const finalObserved =
    Number.isFinite(finalBucket) &&
    Number.isFinite(end) &&
    end >= start &&
    scoped.some((r) => {
      const at = Date.parse(r.dimensions.datetime);
      return (
        Number.isFinite(at) &&
        at >= finalBucket &&
        at <= Math.floor(end / 1000) * 1000 &&
        (kind !== "worker" ||
          Number(r.dimensions.httpResponseStatus) === finalProbe.httpStatus)
      );
    });
  return {
    complete: scoped.length > 0 && !!finalProbe?.finishedAt && finalObserved,
    finalProbeBucket: Number.isFinite(finalBucket)
      ? new Date(finalBucket).toISOString()
      : null,
    lastObservedAt: scoped.length
      ? scoped
          .map((r) => r.dimensions.datetime)
          .sort()
          .at(-1)
      : null,
    scope:
      "sampled shared-version interval through final probe bucket; not proof of every invocation",
  };
}
export function periodicCoverage(rows, finalProbe) {
  const start = Date.parse(finalProbe?.startedAt),
    end = Date.parse(finalProbe?.finishedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start)
    return false;
  const bucket = Math.floor(end / 60000);
  return rows.some((r) => {
    const time = Date.parse(r?.dimensions?.datetime);
    return Number.isFinite(time) && Math.floor(time / 60000) === bucket;
  });
}
