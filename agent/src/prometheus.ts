import { readFile, writeFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import { docker } from "./docker.js";

const file = path.resolve(__dirname, "../../infrastructure/prometheus/targets/applications.json");
const network = process.env.DOCKER_NETWORK || "deployguard-runtime";
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

async function reconcile() {
  const containers = await docker.listContainers({filters: {
    label: ["deployguard.managed=true","deployguard.kind=application","deployguard.metrics=true"]
  }});
  const groups = [];
  for (const c of containers) {
    const labels = c.Labels;
    const deployment_id = labels["deployguard.deployment"];
    const target_id = labels["deployguard.target"];
    const version = labels["deployguard.version"];
    const name = `dg-app-${deployment_id}`;
    if (c.State !== "running" || !c.NetworkSettings.Networks[network] ||
        !uuid.test(deployment_id) || !uuid.test(target_id) ||
        !/^v[123]$/.test(version) || !c.Names.includes("/"+name)) continue;
    groups.push({targets:[name+":9091"],labels:{deployment_id,target_id,version}});
  }
  groups.sort((a,b)=>a.labels.deployment_id.localeCompare(b.labels.deployment_id));
  const data = JSON.stringify(groups,null,2)+"\n";
  const old = await readFile(file,"utf8").catch((err: NodeJS.ErrnoException)=>{
    if (err.code !== "ENOENT") throw err;
    return "";
  });
  if (old === data) return;
  const tmp = file+"."+process.pid+".tmp";
  try {
    await writeFile(tmp,data);
    await rename(tmp,file);
    console.log("Prometheus targets:",groups.length);
  } finally { await rm(tmp,{force:true}); }
}

export function startDiscovery() {
  async function tick() {
    try { await reconcile(); }
    catch (err) { console.error("Prometheus discovery failed",err); }
    finally { setTimeout(tick,3000).unref(); }
  }
  void tick();
}
