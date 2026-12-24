export type Sample = readonly [timestampSeconds: number, value: number];

export interface MetricSeries {
  labels: Record<string, string>;
  samples: Sample[];
}

export interface MetricScope {
  deploymentId: string;
  targetId: string;
}

export interface Thresholds {
  maxErrorRate: number;
  maxLatencyMs: number;
  evaluationSeconds: number;
}

export type EvaluationDecision =
  | "PASS"
  | "FAIL"
  | "INSUFFICIENT_DATA"
  | "METRICS_UNAVAILABLE";

export interface EvaluationResult {
  decision: EvaluationDecision;
  reason: string;
  requestCount: number | null;
  errorRate: number | null; // Percent, 0–100
  latencyMs: number | null; // Estimated P95 in milliseconds
}
