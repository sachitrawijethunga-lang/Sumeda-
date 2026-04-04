import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import * as PrismaModule from '@prisma/client';
import { requireDangerConfirmation } from './script-guards.ts';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL is required.');
}

const adapter = new PrismaPg({ connectionString: databaseUrl });
const PrismaClientCtor = (PrismaModule as unknown as { PrismaClient: new (args?: unknown) => any }).PrismaClient;
const prisma = new PrismaClientCtor({ adapter });
const prismaAny = prisma as any;

async function main() {
  requireDangerConfirmation('purge-patients');

  console.log('Purging all patient-linked records...');

  const counts = await prisma.$transaction(async (tx) => {
    const txAny = tx as any;

    const medicationDispense = await txAny.medicationDispense.deleteMany({});

    const medicationRequest = await txAny.medicationRequest.deleteMany({});

    const observations = await txAny.observation.deleteMany({});

    const conditions = await txAny.condition.deleteMany({});

    const appointments = await txAny.appointment.deleteMany({});

    const encounters = await txAny.encounter.deleteMany({});

    const patientUsers = await tx.userAccount.deleteMany({
      where: {
        OR: [{ role: 'PATIENT' as any }, { patientId: { not: null } }],
      },
    });

    const patients = await tx.patient.deleteMany({});

    return {
      medicationDispense: medicationDispense.count,
      medicationRequest: medicationRequest.count,
      observations: observations.count,
      conditions: conditions.count,
      appointments: appointments.count,
      encounters: encounters.count,
      patientUsers: patientUsers.count,
      patients: patients.count,
    };
  });

  console.log('Purge complete. Deleted counts:');
  console.table(counts);
}

main()
  .catch((error) => {
    console.error('Patient purge failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
