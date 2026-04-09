import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import * as PrismaModule from '@prisma/client';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL is required.');
}

const PrismaClientCtor = (PrismaModule as unknown as { PrismaClient: new (args?: unknown) => any }).PrismaClient;
const prisma = new PrismaClientCtor({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});

async function main() {
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE emrflex_inventory."StockLedger" CASCADE;`);
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE emrflex_inventory."InventoryItem" CASCADE;`);
  console.log('Successfully wiped old inventory data to prepare for CIEL upgrade.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
