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

const hasFlag = (flag: string) => process.argv.includes(flag);

async function truncateTables(tableNames: string[]) {
  if (tableNames.length === 0) return;
  const quoted = tableNames.map((name) => `"${name}"`).join(', ');
  const sql = `TRUNCATE TABLE ${quoted} RESTART IDENTITY CASCADE;`;
  await prisma.$executeRawUnsafe(sql);
}

async function main() {
  requireDangerConfirmation('reset-clean-slate');

  const fullWipe = hasFlag('--full');

  console.log('Starting clean-slate reset...');
  console.log(fullWipe ? 'Mode: FULL WIPE (all users/config included)' : 'Mode: SAFE RESET (keeps admin accounts, wipes doctor and nurse staff profiles)');

  if (fullWipe) {
    await truncateTables([
      'MedicationDispense',
      'MedicationRequest',
      'Observation',
      'Condition',
      'Appointment',
      'Encounter',
      'MedicationInventory',
      'Patient',
      'DoctorSchedule',
      'SystemConfig',
      'StaffCode',
      'UserAccount',
    ]);

    console.log('Full reset complete. All data removed and identities reset.');
    return;
  }

  await prisma.$transaction(async (tx) => {
    const txAny = tx as any;

    await txAny.medicationDispense.deleteMany({});
    await txAny.medicationRequest.deleteMany({});
    await txAny.observation.deleteMany({});
    await txAny.condition.deleteMany({});
    await txAny.appointment.deleteMany({});
    await txAny.encounter.deleteMany({});
    await txAny.medicationInventory.deleteMany({});
    await txAny.doctorSchedule.deleteMany({});

    await tx.userAccount.deleteMany({
      where: {
        role: { in: ['DOCTOR' as any, 'NURSE' as any] },
      },
    });

    await tx.userAccount.deleteMany({
      where: {
        OR: [
          { role: 'PATIENT' as any },
          { patientId: { not: null } },
        ],
      },
    });

    await tx.patient.deleteMany({});
  });

  console.log('Safe reset complete. Patient/transactional data removed and doctor/nurse staff accounts wiped.');
  console.log('Appointment queues and filling sequence behavior are reset by clearing appointment and encounter records.');
}

main()
  .catch((error) => {
    console.error('Clean-slate reset failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
