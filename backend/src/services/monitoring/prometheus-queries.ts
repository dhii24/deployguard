import type { MetricScope } from "./monitoring.types.js";

export const METRICS = {
  requests: "deployguard_http_requests_total",
  buckets: "deployguard_http_request_duration_seconds_bucket",
  count: "deployguard_http_request_duration_seconds_count",
  up: "up",
} as const;

// The demo agent uses one scrape target per deployment and labels it with both IDs.
export function stageQuery(scope: MetricScope, windowMs: number): string {
  const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
  if (!uuid.test(scope.deploymentId) || !uuid.test(scope.targetId)) {
    throw new Error("Invalid monitoring scope");
  }
  if (!Number.isSafeInteger(windowMs) || windowMs < 1 || windowMs > 3_700_000) {
    throw new Error("Invalid monitoring window");
  }
  return `{__name__=~"${Object.values(METRICS).join("|")}",job="deployguard-applications",deployment_id="${scope.deploymentId}",target_id="${scope.targetId}"}[${windowMs}ms]`;
}