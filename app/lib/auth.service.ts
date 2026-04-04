export type StaffRole = "ADMIN" | "DOCTOR" | "NURSE";

export type AuthFailureCode = "INVALID_CREDENTIALS" | "UPSTREAM_MISCONFIGURED" | "UPSTREAM_UNAVAILABLE";

export type AuthenticatedUser = {
  id: string;
  identifier: string;
  email?: string | null;
  role: StaffRole;
  displayName: string;
  patientId: string | null;
  strategy: string;
};

export type AuthStrategyResult =
  | {
      ok: true;
      user: AuthenticatedUser;
    }
  | {
      ok: false;
      code: AuthFailureCode;
      message: string;
      context?: Record<string, unknown>;
    };

export type AuthStrategyContext = {
  openmrsBaseUrl: string;
  defaultRole: StaffRole;
};

export type LoginCredentials = {
  identifier: string;
  password: string;
};

export interface AuthStrategy {
  readonly id: string;
  authenticate(credentials: LoginCredentials, context: AuthStrategyContext): Promise<AuthStrategyResult>;
}

type AuthStrategyMode = "openmrs-standard" | "legacy-local" | "hybrid";

type AuthServiceConfig = {
  openmrsBaseUrl: string;
  defaultRole: StaffRole;
  strategyMode?: string;
  legacyIdentifier?: string;
  legacyEmail?: string;
  legacyPassword?: string;
  legacyDisplayName?: string;
};

const toFallbackNameFromIdentifier = (identifier: string) => {
  const localPart = (identifier || "").split("@")[0] || "";
  const cleaned = localPart.replace(/[._-]+/g, " ").trim();
  if (!cleaned) return "User";
  return cleaned
    .split(/\s+/)
    .filter(Boolean)
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(" ");
};

const getOpenmrsSessionUrls = (rawBaseUrl: string): string[] => {
  const base = rawBaseUrl.replace(/\/+$/, "");
  const withOpenmrs = base.endsWith("/openmrs") ? base : `${base}/openmrs`;
  const candidates = [`${withOpenmrs}/ws/rest/v1/session`, `${base}/ws/rest/v1/session`];
  return [...new Set(candidates)];
};

class OpenmrsStandardAuthStrategy implements AuthStrategy {
  public readonly id = "openmrs-standard";

  async authenticate(credentials: LoginCredentials, context: AuthStrategyContext): Promise<AuthStrategyResult> {
    const identifier = credentials.identifier.trim();
    const basic = Buffer.from(`${identifier}:${credentials.password}`).toString("base64");
    const sessionUrls = getOpenmrsSessionUrls(context.openmrsBaseUrl);

    let authenticatedSession:
      | {
          authenticated?: boolean;
          user?: { uuid?: string; display?: string };
        }
      | null = null;
    let sawJsonAuthFailure = false;
    let sawNetworkError = false;
    let lastFailureContext: Record<string, unknown> | undefined;

    for (const sessionUrl of sessionUrls) {
      try {
        const sessionResponse = await fetch(sessionUrl, {
          method: "GET",
          credentials: "include",
          headers: {
            Authorization: `Basic ${basic}`,
            Accept: "application/json",
          },
          redirect: "follow",
        });

        const contentType = (sessionResponse.headers.get("content-type") || "").toLowerCase();
        const isJson = contentType.includes("application/json") || contentType.includes("+json");

        if (!isJson) {
          lastFailureContext = {
            sessionUrl,
            status: sessionResponse.status,
            contentType,
          };
          continue;
        }

        const sessionData = (await sessionResponse.json()) as {
          authenticated?: boolean;
          user?: { uuid?: string; display?: string };
        };

        if (sessionData.authenticated && sessionData.user?.uuid) {
          authenticatedSession = sessionData;
          break;
        }

        sawJsonAuthFailure = true;
      } catch (error) {
        sawNetworkError = true;
        lastFailureContext = {
          sessionUrl,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }

    if (!authenticatedSession) {
      if (sawJsonAuthFailure) {
        return {
          ok: false,
          code: "INVALID_CREDENTIALS",
          message: "Invalid credentials.",
        };
      }

      if (sawNetworkError) {
        return {
          ok: false,
          code: "UPSTREAM_UNAVAILABLE",
          message: "OpenMRS authentication service is unavailable.",
          context: {
            triedUrls: sessionUrls,
            ...lastFailureContext,
          },
        };
      }

      return {
        ok: false,
        code: "UPSTREAM_MISCONFIGURED",
        message: "OpenMRS authentication endpoint misconfigured.",
        context: {
          triedUrls: sessionUrls,
          ...lastFailureContext,
        },
      };
    }

    const authenticatedUserUuid = authenticatedSession.user?.uuid;
    if (!authenticatedUserUuid) {
      return {
        ok: false,
        code: "INVALID_CREDENTIALS",
        message: "Invalid credentials.",
      };
    }

    return {
      ok: true,
      user: {
        id: authenticatedUserUuid,
        identifier,
        email: identifier.includes("@") ? identifier : null,
        role: context.defaultRole,
        displayName: authenticatedSession.user?.display || toFallbackNameFromIdentifier(identifier),
        patientId: null,
        strategy: this.id,
      },
    };
  }
}

class LegacyLocalAuthStrategy implements AuthStrategy {
  public readonly id = "legacy-local";

  constructor(
    private readonly legacyIdentifier: string,
    private readonly legacyPassword: string,
    private readonly legacyDisplayName: string
  ) {}

  async authenticate(credentials: LoginCredentials): Promise<AuthStrategyResult> {
    const normalizedIdentifier = credentials.identifier.trim().toLowerCase();
    const normalizedLegacyIdentifier = this.legacyIdentifier.trim().toLowerCase();

    if (normalizedIdentifier !== normalizedLegacyIdentifier || credentials.password !== this.legacyPassword) {
      return {
        ok: false,
        code: "INVALID_CREDENTIALS",
        message: "Invalid credentials.",
      };
    }

    return {
      ok: true,
      user: {
        id: "local-admin-emrflex",
        identifier: this.legacyIdentifier,
        email: this.legacyIdentifier.includes("@") ? this.legacyIdentifier : null,
        role: "ADMIN",
        displayName: this.legacyDisplayName,
        patientId: null,
        strategy: this.id,
      },
    };
  }
}

class AuthService {
  constructor(
    private readonly strategies: AuthStrategy[],
    private readonly context: AuthStrategyContext
  ) {}

  async authenticate(credentials: LoginCredentials): Promise<AuthStrategyResult> {
    for (const strategy of this.strategies) {
      const result = await strategy.authenticate(credentials, this.context);
      if (result.ok) {
        return result;
      }

      if (result.ok === false && result.code !== "INVALID_CREDENTIALS") {
        return result;
      }
    }

    return {
      ok: false,
      code: "INVALID_CREDENTIALS",
      message: "Invalid credentials.",
    };
  }
}

const resolveStrategyMode = (rawMode?: string): AuthStrategyMode => {
  const normalized = (rawMode || "hybrid").trim().toLowerCase();
  if (normalized === "openmrs-standard") {
    return "openmrs-standard";
  }
  if (normalized === "legacy-local") {
    return "legacy-local";
  }
  return "hybrid";
};

export const createAuthService = (config: AuthServiceConfig) => {
  const isProduction = process.env.NODE_ENV === "production";
  const strategyMode = resolveStrategyMode(config.strategyMode);
  const openmrsStrategy = new OpenmrsStandardAuthStrategy();

  const legacyIdentifier = (config.legacyIdentifier || config.legacyEmail || "").trim();
  const legacyPassword = (config.legacyPassword || "").trim();
  const hasLegacyCredentials = legacyIdentifier.length > 0 && legacyPassword.length > 0;

  if (strategyMode === "legacy-local" && !hasLegacyCredentials) {
    throw new Error("LEGACY_AUTH_EMAIL/LEGACY_AUTH_PASSWORD are required when AUTH_STRATEGY=legacy-local.");
  }

  if (strategyMode === "hybrid" && !hasLegacyCredentials && isProduction) {
    throw new Error("LEGACY_AUTH_EMAIL/LEGACY_AUTH_PASSWORD are required in production when AUTH_STRATEGY=hybrid.");
  }

  const legacyStrategy = hasLegacyCredentials
    ? new LegacyLocalAuthStrategy(
        legacyIdentifier,
        legacyPassword,
        config.legacyDisplayName || "Legacy User"
      )
    : null;

  const strategies: AuthStrategy[] =
    strategyMode === "legacy-local"
      ? [legacyStrategy as AuthStrategy]
      : strategyMode === "openmrs-standard"
        ? [openmrsStrategy]
        : legacyStrategy
          ? [legacyStrategy, openmrsStrategy]
          : [openmrsStrategy];

  return new AuthService(strategies, {
    openmrsBaseUrl: config.openmrsBaseUrl,
    defaultRole: config.defaultRole,
  });
};
