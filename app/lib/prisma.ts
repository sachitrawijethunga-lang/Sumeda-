import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import * as PrismaModule from "@prisma/client";

const PrismaClientCtor = (PrismaModule as unknown as { PrismaClient: new (args?: unknown) => any }).PrismaClient;

type PrismaClientLike = {
  $disconnect: () => Promise<void>;
  $transaction: <T>(arg: any) => Promise<T>;
  $executeRawUnsafe: (...args: any[]) => Promise<any>;
  $queryRawUnsafe: <T = any>(...args: any[]) => Promise<T>;
  [key: string]: any;
};

declare global {
  // eslint-disable-next-line no-var
  var __emrPrismaSingleton: PrismaClientLike | null | undefined;
  // eslint-disable-next-line no-var
  var __emrPoolSingleton: Pool | null | undefined;
}

let prismaSingleton: PrismaClientLike | null = globalThis.__emrPrismaSingleton ?? null;
let poolSingleton: Pool | null = null;

export const getPrismaClient = () => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not configured for Prisma inventory operations.");
  }

  if (!poolSingleton) {
    poolSingleton = globalThis.__emrPoolSingleton ?? new Pool({ connectionString: databaseUrl });
    globalThis.__emrPoolSingleton = poolSingleton;
  }

  if (!prismaSingleton) {
    prismaSingleton = new PrismaClientCtor({
      adapter: new PrismaPg(poolSingleton),
    }) as PrismaClientLike;
    globalThis.__emrPrismaSingleton = prismaSingleton;
  }

  return prismaSingleton;
};

export const closePrismaClient = async () => {
  if (prismaSingleton) {
    await prismaSingleton.$disconnect();
    prismaSingleton = null;
    globalThis.__emrPrismaSingleton = null;
  }

  if (poolSingleton) {
    await poolSingleton.end();
    poolSingleton = null;
    globalThis.__emrPoolSingleton = null;
  }
};
