import "dotenv/config";
import { updateTraffic } from "./nginx.js";

async function main() {
  try {
    await updateTraffic(
      "dg-demo-stable",
      "dg-nonexistent-canary",
      50
    );
  } catch (error) {
    console.log("Invalid configuration rejected:", error);
    return;
  }

  throw new Error("Expected configuration validation to fail");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});