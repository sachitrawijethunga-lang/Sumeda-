import "dotenv/config";
import { defineConfig, env } from "@prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    seed: "prisma db push && tsx prisma/seed.ts",
  },
  datasource: {
    url: env("DATABASE_URL")
  }
});
