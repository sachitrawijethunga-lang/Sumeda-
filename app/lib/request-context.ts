import { AsyncLocalStorage } from "async_hooks";

type RequestContextValue = {
  requestId: string;
};

const requestContextStorage = new AsyncLocalStorage<RequestContextValue>();

export const withRequestContext = <T>(requestId: string, callback: () => T): T => {
  return requestContextStorage.run({ requestId }, callback);
};

export const getRequestId = (): string | undefined => {
  return requestContextStorage.getStore()?.requestId;
};
