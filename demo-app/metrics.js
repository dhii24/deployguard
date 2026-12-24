const http = require("node:http");

const {Registry, Counter, Histogram, Gauge} = require("prom-client");

module.exports = function start(version) {
  const registry = new Registry();

  const registers = [registry];

  const requests = new Counter({
    registers,
    name: "deployguard_http_requests_total",
    help: "Completed application GET requests",
    labelNames: ["method", "route", "status_code"]
  });

  const duration = new Histogram({
    registers,
    name: "deployguard_http_request_duration_seconds",
    help: "Application GET response duration",
    labelNames: ["method", "route"],
    buckets: [
      .005, .01, .025, .05, .1,
      .25, .5, .75, 1, 2.5, 5
    ]
  });
 
  new Gauge({
    registers,
    name: "deployguard_app_info",
    help: "Running version",
    labelNames: ["version"]
  }).labels(version).set(1);

  for (const code of ["200","500"]) requests.labels("GET","/",code).inc(0);

  duration.zero({method:"GET",route:"/"});

  http.createServer(async (req,res)=>{
    if(req.method!=="GET" || req.url!=="/metrics") return res.writeHead(404).end();

    try {
      const body = await registry.metrics();

      res.writeHead(200,{"Content-Type":registry.contentType}).end(body);
    } catch { res.writeHead(500).end(); }

  }).listen(9091,"0.0.0.0");

  return res=>{
    const stop = duration.startTimer({method:"GET",route:"/"});

    res.once("finish", () => {
      stop();

      requests.labels(
        "GET",
        "/",
        String(res.statusCode)
      ).inc();
    });
    
  };
};
