
import Docker from "dockerode";

export const docker = new Docker({
  socketPath:
    process.platform === "win32"
      ? "//./pipe/docker_engine"
      : "/var/run/docker.sock",
});

export async function getDockerHealth() {
  await docker.ping();

  const version = await docker.version();

  return {
    status: "healthy",
    version: version.Version,
    apiVersion: version.ApiVersion,
    os: version.Os,
    architecture: version.Arch,
  };
}

export async function getContainers() {
  const containers = await docker.listContainers({
    all: true,
    filters: {
      label: ["deployguard.managed=true"],
    },
  });

  return containers.map((container) => ({
    id: container.Id,
    names: container.Names,
    image: container.Image,
    state: container.State,
    status: container.Status,
  }));
}


const NETWORK =
  process.env.DOCKER_NETWORK || "deployguard-runtime";

const MANAGED_LABEL = "deployguard.managed";

export async function ensureImage(imageTag: string) {
  try {
    const image = await docker.getImage(imageTag).inspect();

    return {
      imageTag,
      imageId: image.Id,
      source: "local",
    };
  } catch (error) {
    if ((error as { statusCode?: number }).statusCode !== 404) {
      throw error;
    }
  }

  const stream = await docker.pull(imageTag);

  await new Promise<void>((resolve, reject) => {
    docker.modem.followProgress(stream, (error) => {
      if (error) reject(error);
      else resolve();
    });
  });

  const image = await docker.getImage(imageTag).inspect();

  return {
    imageTag,
    imageId: image.Id,
    source: "registry",
  };
}

export async function createAppContainer(
  name: string,
  imageTag: string,
  targetId: string,
  deploymentId: string
) {
  const image = await ensureImage(imageTag);

  const container = await docker.createContainer({
    name,
    Image: image.imageId,

    Labels: {
      [MANAGED_LABEL]: "true",
      "deployguard.target": targetId,
      "deployguard.deployment": deploymentId,
      "deployguard.kind": "application",
    },

    ExposedPorts: {
      "3000/tcp": {},
    },

    HostConfig: {
      NetworkMode: NETWORK,
      RestartPolicy: {
        Name: "unless-stopped",
      },
      Memory: 256 * 1024 * 1024,
      NanoCpus: 500_000_000,
      CapDrop: ["ALL"],
      SecurityOpt: ["no-new-privileges:true"],
    },
  });

  try {
    await container.start();
  } catch (error) {
    await container.remove({ force: true }).catch(() => {});
    throw error;
  }

  return {
    containerId: container.id,
    name,
    imageTag,
    imageId: image.imageId,
    status: "running",
  };
}

async function getManagedContainer(
  containerId: string,
  targetId: string
) {
  const container = docker.getContainer(containerId);
  const info = await container.inspect();

  const labels = info.Config.Labels || {};

  if (
    labels[MANAGED_LABEL] !== "true" ||
    labels["deployguard.kind"] !== "application" ||
    labels["deployguard.target"] !== targetId
  ) {
    throw new Error("Container is not managed by this target");
  }

  return container;
}

export async function inspectAppContainer(
  containerId: string,
  targetId: string
) {
  const container = await getManagedContainer(
    containerId,
    targetId
  );

  const info = await container.inspect();

  return {
    containerId: info.Id,
    name: info.Name.replace(/^\//, ""),
    running: info.State.Running,
    status: info.State.Status,
    health: info.State.Health?.Status ?? "unknown",
  };
}

export async function waitForHealthy(
  containerId: string,
  targetId: string,
  timeoutMs = 60000
) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const info = await inspectAppContainer(
      containerId,
      targetId
    );

    if (!info.running) {
      throw new Error("Application container stopped");
    }

    if (info.health === "healthy") {
      return info;
    }

    await new Promise<void>((resolve) =>
      setTimeout(resolve, 2000)
    );
  }

  throw new Error("Container health check timed out");
}

export async function stopAppContainer(
  containerId: string,
  targetId: string
) {
  const container = await getManagedContainer(
    containerId,
    targetId
  );

  const info = await container.inspect();

  if (info.State.Running) {
    await container.stop({ t: 10 });
  }

  return { containerId, status: "stopped" };
}

export async function removeAppContainer(
  containerId: string,
  targetId: string
) {
  const container = await getManagedContainer(
    containerId,
    targetId
  );

  await container.remove();

  return { containerId, status: "removed" };
}
