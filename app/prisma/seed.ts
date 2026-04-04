import "dotenv/config";

async function main() {
  console.log("Prisma seed: no-op (inventory schema bootstrap only).");
}

main().catch((error) => {
  console.error("Prisma seed failed", error);
  process.exit(1);
});
