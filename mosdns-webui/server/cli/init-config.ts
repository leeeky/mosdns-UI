import { DEFAULT_DNS_CONFIG, writeMosdnsConfig } from "../services/mosdns-service";

async function main(): Promise<void> {
  await writeMosdnsConfig(DEFAULT_DNS_CONFIG);
  console.log("mosdns default config initialized");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
