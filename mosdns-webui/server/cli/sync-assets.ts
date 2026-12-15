import { syncAssets } from "../services/mosdns-service";

async function main(): Promise<void> {
  const result = await syncAssets();
  const failed = result.failedAssets?.length ? ` (${result.failedAssets.join(", ")})` : "";
  console.log(`${result.message}${failed}`);
  process.exit(result.success ? 0 : 1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
