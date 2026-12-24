import { queryMatrix } from "./prometheus-client.js";
import { METRICS, stageQuery } from "./prometheus-queries.js";
import type {
  EvaluationDecision, EvaluationResult, MetricScope, MetricSeries, Thresholds,
} from "./monitoring.types.js";

const MIN_REQUESTS = 20;
const MIN_STAGE_MS = 30_000;
const EXTRA_STAGE_MS = 60_000;
const SCRAPE_GAP_SECONDS = 12; // Current scrape interval is 5 seconds.
const POLL_MS = 5_000;
const DISCOVERY_TIMEOUT_MS = 25_000;
const BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, Infinity];

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

function result(decision: EvaluationDecision, reason: string,
  requestCount: number | null = null, errorRate: number | null = null,
  latencyMs: number | null = null): EvaluationResult {
  return { decision, reason, requestCount, errorRate, latencyMs };
}

function unavailable(reason: string): EvaluationResult {
  return result("METRICS_UNAVAILABLE", reason);
}

// All values are actual scrape samples, sharing the timestamps of the same target.
// Do not combine different deployments, stale observations or extrapolated counts.
function readSeries(series: MetricSeries[], scope: MetricScope, startMs: number, endMs: number) {
  const expectedInstance = `dg-app-${scope.deploymentId}:9091`;
  if (!series.length) throw new Error("Monitoring target not discovered");
  for (const s of series) {
    const l = s.labels;
    if (l.job !== "deployguard-applications" || l.deployment_id !== scope.deploymentId ||
        l.target_id !== scope.targetId || l.instance !== expectedInstance) {
      throw new Error("Unexpected monitoring identity");
    }
    if (!s.samples.length || s.samples.some(([t], i) =>
      !Number.isFinite(t) || t * 1000 <= startMs || t * 1000 > endMs + 1 ||
      (i > 0 && t <= s.samples[i - 1]![0]))) {
      throw new Error("Invalid scrape timestamps");
    }
  }

  function one(name: string, predicate: (labels: Record<string, string>) => boolean) {
    const matching = series.filter(s => s.labels.__name__ === name && predicate(s.labels));
    if (matching.length !== 1) throw new Error(`Missing or duplicate metric: ${name}`);
    return matching[0]!;
  }

  const up = one(METRICS.up, () => true);
  if (up.samples.some(([, v]) => v !== 0 && v !== 1)) {
    throw new Error("Invalid up metric");
  }
  const last = up.samples.at(-1)![0];
  if (endMs / 1000 - last > SCRAPE_GAP_SECONDS) {
    throw new Error("Stale monitoring samples");
  }
  if (up.samples.some(([, v]) => v === 0)) {
    return { down: true as const };
  }
  if (up.samples[0]![0] - startMs / 1000 > SCRAPE_GAP_SECONDS ||
      up.samples.some(([t], i) => i > 0 && t - up.samples[i - 1]![0] > SCRAPE_GAP_SECONDS)) {
    throw new Error("Monitoring scrape gap");
  }

  const route = (l: Record<string, string>) => l.method === "GET" && l.route === "/";
  const requestSeries = series.filter(s => s.labels.__name__ === METRICS.requests && route(s.labels));
  if (requestSeries.length !== 2) throw new Error("Unexpected demo status-code series");
  const ok = one(METRICS.requests, l => route(l) && l.status_code === "200");
  const failed = one(METRICS.requests, l => route(l) && l.status_code === "500");
  const count = one(METRICS.count, route);
  const buckets = BUCKETS.map(bound => one(METRICS.buckets,
    l => route(l) && (bound === Infinity ? l.le === "+Inf" : Number(l.le) === bound)));
  if (series.filter(s => s.labels.__name__ === METRICS.buckets && route(s.labels)).length !== BUCKETS.length) {
    throw new Error("Unexpected histogram buckets");
  }

  const counters = [ok, failed, count, ...buckets];
  for (const s of counters) {
    if (s.samples.length !== up.samples.length || s.samples.some(([t, v], i) =>
      t !== up.samples[i]![0] || !Number.isSafeInteger(v) || v < 0 ||
      (i > 0 && v < s.samples[i - 1]![1]))) {
      throw new Error("Incomplete scrape or counter reset");
    }
  }
  // Validate the histogram at every scrape, including while traffic is zero.
  for (let i = 0; i < up.samples.length; i++) {
    const n = count.samples[i]![1];
    if (ok.samples[i]![1] + failed.samples[i]![1] !== n ||
        buckets.at(-1)!.samples[i]![1] !== n ||
        buckets.some((b, j) => j > 0 && b.samples[i]![1] < buckets[j - 1]!.samples[i]![1])) {
      throw new Error("Inconsistent request counters or histogram");
    }
  }
  return { down: false as const, up, ok, failed, count, buckets };
}

const delta = (s: MetricSeries) => s.samples.at(-1)![1] - s.samples[0]![1];

// Same linear interpolation idea as histogram_quantile for classic histograms.
// For the unbounded bucket, return null instead of pretending we know its upper limit.
function estimateP95(counts: number[], total: number): number | null {
  const rank = 0.95 * total;
  let previousCount = 0;
  let previousBound = 0;
  for (let i = 0; i < BUCKETS.length; i++) {
    const bound = BUCKETS[i]!;
    const cumulative = counts[i]!;
    if (cumulative >= rank && cumulative > previousCount) {
      if (!Number.isFinite(bound)) return null;
      return (previousBound + (bound - previousBound) *
        ((rank - previousCount) / (cumulative - previousCount))) * 1000;
    }
    previousCount = cumulative;
    previousBound = bound;
  }
  return null;
}

// Pure decision function: it does not change traffic or the database.
export function evaluateSamples(
  series: MetricSeries[], scope: MetricScope, startMs: number, endMs: number,
  thresholds: Thresholds,
): EvaluationResult {
  try {
    const s = readSeries(series, scope, startMs, endMs);
    if (s.down) return result("FAIL", "Canary metrics endpoint is down (up=0)");
    if (s.up.samples.length < 3) return result("INSUFFICIENT_DATA", "Need at least three scrapes");

    const total = delta(s.count);
    const errors = delta(s.failed);
    const counts = s.buckets.map(delta);
    if (delta(s.ok) + errors !== total || counts.at(-1) !== total ||
        counts.some((v, i) => i > 0 && v < counts[i - 1]!)) {
      return unavailable("Invalid histogram deltas");
    }
    if (total === 0) return result("INSUFFICIENT_DATA", "No application requests observed", 0);
    const errorRate = 100 * errors / total;
    const latencyMs = estimateP95(counts, total);
    if (total < MIN_REQUESTS) {
      return result("INSUFFICIENT_DATA", `Observed ${total}/${MIN_REQUESTS} requests`, total, errorRate, latencyMs);
    }
    if (errorRate > thresholds.maxErrorRate) {
      return result("FAIL", `Canary error rate ${errorRate.toFixed(2)}% exceeds ${thresholds.maxErrorRate}%`, total, errorRate, latencyMs);
    }
    if (latencyMs === null) {
      return result("FAIL", "P95 latency is in the unbounded histogram bucket", total, errorRate, null);
    }
    if (latencyMs > thresholds.maxLatencyMs) {
      return result("FAIL", `Canary P95 latency ${latencyMs.toFixed(2)} ms exceeds ${thresholds.maxLatencyMs} ms`, total, errorRate, latencyMs);
    }
    return result("PASS", "Canary thresholds satisfied", total, errorRate, latencyMs);
  } catch (error) {
    return unavailable(error instanceof Error ? error.message : "Invalid monitoring data");
  }
}

async function readWindow(scope: MetricScope, startMs: number, endMs: number) {
  return queryMatrix(stageQuery(scope, endMs - startMs), endMs);
}

// Require fresh monitoring labels and metric series before exposing the new container.
export async function waitForMonitoring(scope: MetricScope): Promise<void> {
  const deadline = Date.now() + DISCOVERY_TIMEOUT_MS;
  let reason = "No monitoring data";
  while (Date.now() < deadline) {
    const end = Date.now();
    try {
      const start = end - 15_000;
      const series = await readWindow(scope, start, end);
      const s = readSeries(series, scope, start, end);
      if (!s.down) return;
      reason = "Metrics endpoint is down";
    } catch (error) {
      reason = error instanceof Error ? error.message : "Metrics unavailable";
    }
    await sleep(3000);
  }
  throw new Error(`Monitoring not ready before traffic shift: ${reason}`);
}

export async function evaluateStage(
  scope: MetricScope, startMs: number, thresholds: Thresholds,
): Promise<EvaluationResult> {
  const minimum = Math.max(MIN_STAGE_MS, thresholds.evaluationSeconds * 1000);
  const deadline = startMs + minimum + EXTRA_STAGE_MS;
  let latest = unavailable("Waiting for first scrape");
  while (Date.now() < deadline) {
    const end = Date.now();
    if (end > startMs) {
      try {
        latest = evaluateSamples(await readWindow(scope, startMs, end), scope, startMs, end, thresholds);
      } catch (error) {
        latest = unavailable(error instanceof Error ? error.message : "Prometheus unavailable");
      }
      console.log(`[Monitoring ${scope.deploymentId}] ${latest.decision}: ${latest.reason} (requests=${latest.requestCount ?? "?"})`);
      if (latest.decision === "FAIL") return latest;
      // Fail can be immediate once evidence is sufficient; passing requires the full window.
      if (latest.decision === "PASS" && end - startMs >= minimum) return latest;
    }
    await sleep(Math.max(0, Math.min(POLL_MS, deadline - Date.now())));
  }
  return { ...latest, decision: "FAIL", reason: `Stage evaluation timed out: ${latest.reason}` };
}
