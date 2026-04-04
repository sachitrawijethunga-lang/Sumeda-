type JsonRecord = Record<string, unknown>;

type PatientRowForFhir = {
  id: string;
  fhirId?: string | null;
  systemId?: string | null;
  familyName?: string | null;
  givenName?: string | null;
  birthDate?: Date | null;
  gender?: string | null;
  phone?: string | null;
  active?: boolean | null;
  deletedAt?: Date | null;
  resource?: unknown;
};

type EncounterRowForFhir = {
  id: string;
  fhirId?: string | null;
  patientId: string;
  status: string;
  periodStart: Date;
  periodEnd?: Date | null;
  resource?: unknown;
};

const isPlainObject = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const firstString = (...values: Array<unknown>): string | undefined => {
  for (const value of values) {
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.length > 0) {
        return trimmed;
      }
    }
  }
  return undefined;
};

const toIsoDateString = (date?: Date | null): string | undefined => {
  if (!date || Number.isNaN(date.getTime())) {
    return undefined;
  }
  return date.toISOString().split("T")[0];
};

const normalizeGender = (value?: string | null): "male" | "female" | "other" | "unknown" => {
  const normalized = (value || "").trim().toLowerCase();
  if (normalized === "male") return "male";
  if (normalized === "female") return "female";
  if (normalized === "other") return "other";
  return "unknown";
};

export const toFhirPatientResource = (row: PatientRowForFhir) => {
  const resource = isPlainObject(row.resource) ? row.resource : {};
  const appData = isPlainObject(resource.appData) ? resource.appData : {};

  const givenName = firstString(appData.fullName, row.givenName, row.familyName) || "Unknown";
  const familyName = firstString(row.familyName, row.givenName, appData.fullName);
  const fullName = firstString(appData.fullName, [row.givenName, row.familyName].filter(Boolean).join(" "));

  const active = row.deletedAt ? false : row.active !== false;

  return {
    resourceType: "Patient",
    id: row.fhirId || row.id,
    active,
    identifier: row.systemId
      ? [
          {
            system: "urn:emrflex:patient-system-id",
            value: row.systemId,
          },
        ]
      : [],
    name: [
      {
        text: fullName || undefined,
        family: familyName || undefined,
        given: givenName ? [givenName] : [],
      },
    ],
    gender: normalizeGender(firstString(appData.sex, row.gender) || "unknown"),
    birthDate: firstString(appData.dob) || toIsoDateString(row.birthDate),
    telecom: firstString(appData.contactNumber, row.phone)
      ? [
          {
            system: "phone",
            value: firstString(appData.contactNumber, row.phone),
            use: "mobile",
          },
        ]
      : [],
    address: firstString(appData.address)
      ? [
          {
            text: firstString(appData.address),
          },
        ]
      : [],
  };
};

export const toFhirEncounterResource = (row: EncounterRowForFhir) => {
  const resource = isPlainObject(row.resource) ? row.resource : {};

  return {
    resourceType: "Encounter",
    id: row.fhirId || row.id,
    status: row.status,
    subject: {
      reference: `Patient/${row.patientId}`,
    },
    period: {
      start: row.periodStart.toISOString(),
      end: row.periodEnd ? row.periodEnd.toISOString() : undefined,
    },
    class: isPlainObject(resource.class) ? resource.class : undefined,
    type: Array.isArray(resource.type) ? resource.type : undefined,
  };
};

export const toFhirSearchBundle = <T extends { resourceType: string; id?: string }>(
  resources: T[],
  total: number
) => {
  return {
    resourceType: "Bundle",
    type: "searchset",
    total,
    entry: resources.map((resource) => ({
      fullUrl: resource.id ? `${resource.resourceType}/${resource.id}` : undefined,
      resource,
    })),
  };
};
