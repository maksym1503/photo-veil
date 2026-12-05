export function sharedCoverage(
  rows: any[],
  version: string,
  finalProbe:
    | { startedAt?: string; finishedAt?: string; httpStatus?: number }
    | undefined,
  kind?: "worker" | "durable",
): {
  complete: boolean;
  finalProbeBucket: string | null;
  lastObservedAt: string | null;
  scope: string;
};
export function periodicCoverage(
  rows: any[],
  finalProbe: { startedAt?: string; finishedAt?: string } | undefined,
): boolean;
