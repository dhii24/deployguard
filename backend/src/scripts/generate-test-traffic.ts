// Local demo only. Concurrency produces enough requests for the 5% canary stage.
const url = "http://127.0.0.1:8082/";
let stopping = false;
let ok = 0, failed = 0, disconnected = 0;

process.once("SIGINT", () => { stopping = true; });
process.once("SIGTERM", () => { stopping = true; });

async function worker() {
  while (!stopping) {
    try {
      const response = await fetch(url, {
        headers: { Connection: "close" },
        signal: AbortSignal.timeout(3000),
      });
      await response.arrayBuffer();
      if (response.ok) ok++;
      else failed++;
    } catch {
      disconnected++;
    }
    await new Promise<void>(resolve => setTimeout(resolve, 200));
  }
}

const report = () => console.log(
  `GET / (cumulative) HTTP 2xx: ${ok} | HTTP non-2xx: ${failed} | Connection errors: ${disconnected}`,
);
async function main() {
  console.log("Generating HTTP GET traffic to local Nginx; Ctrl+C to stop.");
  const timer = setInterval(report, 5000);
  try {
    await Promise.all(Array.from({ length: 8 }, () => worker()));
  } finally {
    clearInterval(timer);
    report();
  }
}
void main();
export {};
