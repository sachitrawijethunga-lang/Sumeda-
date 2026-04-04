import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import * as PrismaModule from '@prisma/client';
import { requireDangerConfirmation } from './script-guards.ts';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL is required.');
}

const PrismaClientCtor = (PrismaModule as unknown as { PrismaClient: new (args?: unknown) => any }).PrismaClient;

const prisma = new PrismaClientCtor({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});

async function main() {
  requireDangerConfirmation('clear-stock-log');

  const result = await (prisma as any).stockTransaction.deleteMany({});
  console.log(`Deleted stock log rows: ${result.count}`);

  const inventoryReset = await (prisma as any).setting.updateMany({
    where: {
      key: {
        in: ['fhir_medication_inventory', 'fhir_medication_activity'],
      },
    },
    data: {
      value: JSON.stringify([]),
    },
  });

  console.log(`Reset medication inventory/activity settings: ${inventoryReset.count}`);
}

main()
  .catch((error) => {
    console.error('Failed to clear stock log:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
