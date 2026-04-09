import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import * as PrismaModule from '@prisma/client';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL is required.');
}

const adapter = new PrismaPg({ connectionString: databaseUrl });
const PrismaClientCtor = (PrismaModule as unknown as { PrismaClient: new (args?: unknown) => any }).PrismaClient;
const prisma = new PrismaClientCtor({ adapter });

async function main() {
  const [patients, appointments, encounters, patientUsers] = await Promise.all([
    prisma.patient.count(),
    prisma.appointment.count(),
    prisma.encounter.count(),
    prisma.userAccount.count({
      where: {
        OR: [{ role: 'PATIENT' as any }, { patientId: { not: null } }],
      },
    }),
  ]);

  console.log(JSON.stringify({ patients, appointments, encounters, patientUsers }));
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
