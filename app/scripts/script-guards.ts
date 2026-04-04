import 'dotenv/config';

export const requireDangerConfirmation = (scriptName: string) => {
  const confirmed = process.argv.includes('--confirm') || process.env.DANGER_CONFIRM === 'true';

  if (confirmed) {
    return;
  }

  console.error(`[${scriptName}] Refusing to run without --confirm or DANGER_CONFIRM=true.`);
  process.exit(1);
};