const http = require("node:http");

const PORT = 3000;
const VERSION = process.env.APP_VERSION || "v1";
const FAILURE_RATE = Number(process.env.FAILURE_RATE || 0);
const LATENCY_MS = Number(process.env.LATENCY_MS || 0);

const observe = require("./metrics")(VERSION);

const server = http.createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json");

  if (req.url === "/health") {
    res.writeHead(200);

    res.end(JSON.stringify({
      status: "healthy",
      version: VERSION,
    }));

    return;
  }

  if (req.method === "GET" && req.url.split("?")[0] === "/") {
    observe(res);
  }

  const startedAt = Date.now();

  if (LATENCY_MS > 0) {
    await new Promise((resolve) =>
      setTimeout(resolve, LATENCY_MS)
    );
  }

  const failed = Math.random() < FAILURE_RATE;

  res.writeHead(failed ? 500 : 200);

  res.end(JSON.stringify({
    application: "DeployGuard Demo",
    version: VERSION,
    status: failed ? "error" : "success",
    latencyMs: Date.now() - startedAt,
    timestamp: new Date().toISOString(),
  }));
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Demo application ${VERSION} running on port ${PORT}`);
});