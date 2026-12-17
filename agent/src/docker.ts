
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
