import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { getPrismaClient, closePrismaClient } from '../lib/prisma.ts';
import { requireDangerConfirmation } from './script-guards.ts';

const ADMIN_IDENTIFIER = 'admin@emrflex.local';
const ADMIN_PASSWORD = process.env.EMR_ADMIN_PASSWORD;
if (!ADMIN_PASSWORD || ADMIN_PASSWORD.trim().length < 12) {
  throw new Error('EMR_ADMIN_PASSWORD is required and must be at least 12 characters.');
}

async function main() {
  requireDangerConfirmation('retain-bootstrap-admin');

  const prisma = getPrismaClient();
  const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 12);

  const adminRecord = await prisma.userAccount.upsert({
    where: {
      identifier: ADMIN_IDENTIFIER,
    },
    create: {
      id: randomUUID(),
      identifier: ADMIN_IDENTIFIER,
      identifierType: 'EMAIL',
      email: ADMIN_IDENTIFIER,
      passwordHash,
      role: 'ADMIN',
      displayName: 'Admin',
      active: true,
    },
    update: {
      identifierType: 'EMAIL',
      email: ADMIN_IDENTIFIER,
      passwordHash,
      role: 'ADMIN',
      displayName: 'Admin',
      active: true,
    },
  });

  const deleted = await prisma.userAccount.deleteMany({
    where: {
      NOT: {
        identifier: ADMIN_IDENTIFIER,
      },
    },
  });

  console.log(`Retained admin account: ${adminRecord.identifier}`);
  console.log(`Deleted other accounts: ${deleted.count}`);
  console.log(`Admin password set to: ${ADMIN_PASSWORD}`);
}

main()
  .catch((error) => {
    console.error('Failed to retain bootstrap admin account:', error);
    process.exit(1);
  })
  .finally(async () => {
    await closePrismaClient();
  });
