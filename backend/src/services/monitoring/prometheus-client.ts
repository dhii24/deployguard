import type { MetricSeries, Sample } from "./monitoring.types.js";

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Invalid Prometheus response object");
  }
  return value as Record<string, unknown>;
}

// Prometheus returns a matrix for an instant query containing a range selector.
// Numeric sample values arrive as strings, not numbers.
export function parseMatrix(payload: unknown): MetricSeries[] {
  const body = record(payload);
  if (body.status !== "success") throw new Error("Prometheus query failed");
  if (Array.isArray(body.warnings) && body.warnings.length) {
    throw new Error("Prometheus query returned warnings");
  }
  const data = record(body.data);
  if (data.resultType !== "matrix" || !Array.isArray(data.result)) {
    throw new Error("Expected a Prometheus range vector");
  }
  return data.result.map((entry: unknown) => {
    const row = record(entry);
    const labels: Record<string, string> = {};
    for (const [key, value] of Object.entries(record(row.metric))) {
      if (typeof value !== "string") throw new Error("Invalid metric label");
      labels[key] = value;
    }
    if (!Array.isArray(row.values) || row.histograms !== undefined) {
      throw new Error("Expected classic float samples");
    }
    const samples: Sample[] = row.values.map((entry: unknown) => {
      if (!Array.isArray(entry) || entry.length !== 2 ||
          typeof entry[0] !== "number" || !Number.isFinite(entry[0]) ||
          typeof entry[1] !== "string" || entry[1].trim() === "") {
        throw new Error("Invalid metric sample");
      }
      const value = Number(entry[1]);
      if (!Number.isFinite(value)) throw new Error("Non-finite metric sample");
      return [entry[0], value] as const;
    });
    return { labels, samples };
  });
}

export async function queryMatrix(query: string, endMs: number): Promise<MetricSeries[]> {
  const baseUrl = process.env.PROMETHEUS_URL ?? "http://127.0.0.1:9090";
  const url = new URL("/api/v1/query", baseUrl);
  url.searchParams.set("query", query);
  url.searchParams.set("time", String(endMs / 1000));
  const response = await fetch(url, {
    signal: AbortSignal.timeout(3000),
    headers: { Accept: "application/json" },
    redirect: "error",
  });
  if (!response.ok) throw new Error(`Prometheus HTTP ${response.status}`);
  return parseMatrix(await response.json());
}
