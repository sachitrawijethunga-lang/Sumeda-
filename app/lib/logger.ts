import { getRequestId } from "./request-context.ts";

export const serializeError = (error: unknown) => {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack,
    };
  }
  return { value: String(error) };
};

const withBaseContext = (context?: Record<string, unknown>) => {
  const requestId = getRequestId();
  return {
    ...context,
    requestId,
    ts: new Date().toISOString(),
  };
};

export const logger = {
  info: (message: string, context?: Record<string, unknown>) => {
    console.log(JSON.stringify({ level: "info", message, ...withBaseContext(context) }));
  },
  warn: (message: string, context?: Record<string, unknown>) => {
    console.warn(JSON.stringify({ level: "warn", message, ...withBaseContext(context) }));
  },
  error: (message: string, error?: unknown, context?: Record<string, unknown>) => {
    console.error(
      JSON.stringify({
        level: "error",
        message,
        error: error ? serializeError(error) : undefined,
        ...withBaseContext(context),
      })
    );
  },
};
