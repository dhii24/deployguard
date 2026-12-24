import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateSamples } from "../services/monitoring/metrics-evaluator.js";
import { parseMatrix } from "../services/monitoring/prometheus-client.js";
import { METRICS, stageQuery } from "../services/monitoring/prometheus-queries.js";
import type { MetricScope, MetricSeries } from "../services/monitoring/monitoring.types.js";

const scope: MetricScope = {
  deploymentId: "11111111-1111-4111-8111-111111111111",
  targetId: "22222222-2222-4222-8222-222222222222",
};
const start = 1_800_000_000_000;
const end = start + 30_000;
const thresholds = { maxErrorRate: 5, maxLatencyMs: 500, evaluationSeconds: 15 };
const labels = {
  job: "deployguard-applications",
  deployment_id: scope.deploymentId,
  target_id: scope.targetId,
  instance: `dg-app-${scope.deploymentId}:9091`,
};
const bounds = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, Infinity];

function fixture(ok: number, errors: number, duration: number): MetricSeries[] {
  const ts = [5, 10, 15, 20, 25, 30].map(s => start / 1000 + s);
  const mk = (name: string, extra: Record<string, string>, vals: number[]): MetricSeries => ({
    labels: { ...labels, __name__: name, ...extra },
    samples: ts.map((t, i) => [t, vals[i]!] as const),
  });
  const route = { method: "GET", route: "/" };
  // Existing historical data must not appear in the measured stage.
  const history = 100;
  const values = (n: number, base: number) => ts.map((_, i) => base + Math.floor(n * i / 5));
  const increments = ts.map((_, i) => Math.floor(ok * i / 5) + Math.floor(errors * i / 5));
  return [
    mk(METRICS.up, {}, ts.map(() => 1)),
    mk(METRICS.requests, { ...route, status_code: "200" }, values(ok, history)),
    mk(METRICS.requests, { ...route, status_code: "500" }, values(errors, 0)),
    mk(METRICS.count, route, increments.map(n => n + history)),
    ...bounds.map(b => mk(METRICS.buckets,
      { ...route, le: b === Infinity ? "+Inf" : String(b) },
      increments.map(n => (duration <= b ? n : 0) + (b >= 0.05 ? history : 0)))),
  ];
}
const evaluate = (s: MetricSeries[]) => evaluateSamples(s, scope, start, end, thresholds);
test("PASS: healthy canary with new request count, error percent and estimated P95", () => {
  const r = evaluate(fixture(49, 1, 0.08));
  assert.equal(r.decision, "PASS", r.reason);
  assert.equal(r.requestCount, 50);
  assert.equal(r.errorRate, 2);
  assert.ok(r.latencyMs !== null && r.latencyMs > 50 && r.latencyMs <= 100);
});
test("FAIL: canary error rate exceeds policy", () => {
  const r = evaluate(fixture(20, 30, 0.08));
  assert.equal(r.decision, "FAIL");
  assert.equal(r.errorRate, 60);
  assert.match(r.reason, /error rate/);
});
test("FAIL: slow but error-free canary", () => {
  const r = evaluate(fixture(50, 0, 0.8));
  assert.equal(r.decision, "FAIL");
  assert.equal(r.errorRate, 0);
  assert.ok(r.latencyMs !== null && r.latencyMs > 500);
  assert.match(r.reason, /P95 latency/);
});
test("INSUFFICIENT_DATA: fewer than 20 requests", () => {
  assert.equal(evaluate(fixture(19, 0, 0.08)).decision, "INSUFFICIENT_DATA");
});
test("INSUFFICIENT_DATA: zero requests cannot pass", () => {
  const r = evaluate(fixture(0, 0, 0.08));
  assert.equal(r.decision, "INSUFFICIENT_DATA");
  assert.equal(r.requestCount, 0);
  assert.equal(r.errorRate, null);
});
test("FAIL: canary scrape reports down", () => {
  const s = fixture(50, 0, 0.08);
  s[0]!.samples[3] = [s[0]!.samples[3]![0], 0];
  assert.equal(evaluate(s).decision, "FAIL");
});
test("METRICS_UNAVAILABLE: no target", () => {
  assert.equal(evaluate([]).decision, "METRICS_UNAVAILABLE");
});
test("METRICS_UNAVAILABLE: stale samples", () => {
  const s = fixture(50, 0, 0.08);
  for (const row of s) row.samples = row.samples.slice(0, 3);
  assert.equal(evaluate(s).decision, "METRICS_UNAVAILABLE");
});
test("METRICS_UNAVAILABLE: missing bucket", () => {
  const s = fixture(50, 0, 0.08);
  s.pop();
  assert.equal(evaluate(s).decision, "METRICS_UNAVAILABLE");
});
test("METRICS_UNAVAILABLE: wrong deployment", () => {
  const s = fixture(50, 0, 0.08);
  s[0]!.labels.deployment_id = "another-deployment";
  assert.equal(evaluate(s).decision, "METRICS_UNAVAILABLE");
});
test("METRICS_UNAVAILABLE: counter reset", () => {
  const s = fixture(50, 0, 0.08);
  s[1]!.samples[3] = [s[1]!.samples[3]![0], 0];
  assert.equal(evaluate(s).decision, "METRICS_UNAVAILABLE");
});
test("METRICS_UNAVAILABLE: duplicate series", () => {
  const s = fixture(50, 0, 0.08);
  s.push(s[0]!);
  assert.equal(evaluate(s).decision, "METRICS_UNAVAILABLE");
});
test("FAIL: P95 exceeding last finite bucket cannot pass", () => {
  const r = evaluate(fixture(50, 0, 7));
  assert.equal(r.decision, "FAIL");
  assert.equal(r.latencyMs, null);
});
test("METRICS_UNAVAILABLE: samples at or before stage boundary", () => {
  const s = fixture(50, 0, 0.08);
  s[0]!.samples[0] = [start / 1000, 1];
  assert.equal(evaluate(s).decision, "METRICS_UNAVAILABLE");
});
test("Matrix parsing: valid numeric strings and malformed samples", () => {
  const payload = { status: "success", data: { resultType: "matrix", result: [
    { metric: labels, values: [[start / 1000, "12"]] },
  ] } };
  assert.equal(parseMatrix(payload)[0]!.samples[0]![1], 12);
  assert.throws(() => parseMatrix({ status: "error" }));
  assert.throws(() => parseMatrix({ ...payload, data: { ...payload.data,
    result: [{ metric: labels, values: [[start / 1000, "NaN"]] }],
  } }));
});
test("Query uses both deployment and target IDs and rejects invalid scope", () => {
  const query = stageQuery(scope, 30_000);
  assert.ok(query.includes(`deployment_id="${scope.deploymentId}"`));
  assert.ok(query.includes(`target_id="${scope.targetId}"`));
  assert.ok(query.endsWith("[30000ms]"));
  assert.throws(() => stageQuery({ ...scope, deploymentId: '"' }, 30_000));
});
