
import { readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { Writable } from "node:stream";
import { docker } from "./docker.js";

const NGINX_CONTAINER =
  process.env.NGINX_CONTAINER || "deployguard-nginx";

const CONFIG_DIR = path.resolve(
  process.env.NGINX_CONFIG_DIR ||
  "../infrastructure/nginx/runtime"
);

const CONFIG_PATH = path.join(CONFIG_DIR, "default.conf");

let updating = false;

export function generateNginxConfig(
  stableName: string,
  canaryName: string,
  canaryPercentage: number
): string {
  const validName = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

  if (
    !validName.test(stableName) ||
    !validName.test(canaryName) ||
    stableName === canaryName
  ) {
    throw new Error("Invalid upstream container names");
  }

  if (
    !Number.isInteger(canaryPercentage) ||
    canaryPercentage < 0 ||
    canaryPercentage > 100
  ) {
    throw new Error("Invalid traffic percentage");
  }

  const stablePercentage = 100 - canaryPercentage;
  const upstreams: string[] = [];

  if (stablePercentage > 0) {
    upstreams.push(
      `server ${stableName}:3000 weight=${stablePercentage};`
    );
  }

  if (canaryPercentage > 0) {
    upstreams.push(
      `server ${canaryName}:3000 weight=${canaryPercentage};`
    );
  }

  return `
upstream application {
    ${upstreams.join("\n    ")}
}

server {
    listen 80;

    location / {
        proxy_pass http://application;

        proxy_http_version 1.1;

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;

        proxy_connect_timeout 5s;
        proxy_read_timeout 10s;

        proxy_next_upstream off;
    }
}
`;
}

async function executeNginxCommand(args: string[]) {
  const container = docker.getContainer(NGINX_CONTAINER);

  const exec = await container.exec({
    Cmd: ["nginx", ...args],
    AttachStdout: true,
    AttachStderr: true,
    Tty: false,
  });

  let output = "";

  const destination = new Writable({
    write(chunk, _encoding, callback) {
      output += chunk.toString();
      callback();
    },
  });

  const stream = await exec.start({
    hijack: true,
    stdin: false,
  });

  await new Promise<void>((resolve, reject) => {
    stream.once("error", reject);
    stream.once("end", resolve);

    docker.modem.demuxStream(
      stream,
      destination,
      destination
    );
  });

  const result = await exec.inspect();

  if (result.ExitCode !== 0) {
    throw new Error(output || "Nginx command failed");
  }

  return output;
}

async function replaceConfig(config: string) {
  const temporaryPath = `${CONFIG_PATH}.tmp`;

  await writeFile(temporaryPath, config, "utf8");
  await rename(temporaryPath, CONFIG_PATH);
}

export async function updateTraffic(
  stableName: string,
  canaryName: string,
  canaryPercentage: number
) {
  if (updating) {
    throw new Error("Another Nginx update is in progress");
  }

  updating = true;

  try {
    const config = generateNginxConfig(
      stableName,
      canaryName,
      canaryPercentage
    );

    const previousConfig = await readFile(
      CONFIG_PATH,
      "utf8"
    );

    try {
      await replaceConfig(config);

      await executeNginxCommand(["-t"]);
      await executeNginxCommand(["-s", "reload"]);
    } catch (error) {
      try {
        await replaceConfig(previousConfig);
        await executeNginxCommand(["-t"]);
        await executeNginxCommand(["-s", "reload"]);
      } catch (restoreError) {
        throw new Error(
          "Nginx update and restoration failed",
          { cause: restoreError }
        );
      }

      throw error;
    }

    return {
      stableName,
      canaryName,
      stablePercentage: 100 - canaryPercentage,
      canaryPercentage,
      status: "updated",
    };
  } finally {
    updating = false;
  }
}
