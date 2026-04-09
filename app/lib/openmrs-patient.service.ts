import { ApiError } from "./api-error.ts";
import { openmrsRequest, parseOpenmrsErrorMessage } from "./openmrs-client.ts";

type OpenmrsPatientIdentifierType = {
  uuid: string;
  name?: string;
  required?: boolean;
  retired?: boolean;
};

type OpenmrsLocation = {
  uuid: string;
  name?: string;
  retired?: boolean;
};

type OpenmrsIdentifierSource = {
  uuid: string;
  name?: string;
  retired?: boolean;
};

export type OpenmrsPatientCreateConfig = {
  identifierTypeUuid: string;
  locationUuid: string;
  identifierSourceUuid: string;
};

export type OpenmrsPatientSummary = {
  uuid: string;
  display?: string;
  voided?: boolean;
  identifiers?: Array<{
    uuid?: string;
    identifier?: string;
    display?: string;
    preferred?: boolean;
    voided?: boolean;
    identifierType?: {
      uuid?: string;
      name?: string;
    };
    location?: {
      uuid?: string;
      name?: string;
    };
  }>;
  person?: {
    uuid?: string;
    gender?: string;
    birthdate?: string;
    preferredName?: {
      uuid?: string;
      givenName?: string;
      middleName?: string;
      familyName?: string;
    };
    preferredAddress?: {
      uuid?: string;
      address1?: string;
      address2?: string;
      cityVillage?: string;
      stateProvince?: string;
      country?: string;
      postalCode?: string;
    };
  };
};

let openmrsPatientCreateConfigCache: OpenmrsPatientCreateConfig | null = null;

export const fetchOpenmrsPatientById = async (patientId: string, representation: string) => {
  const query = new URLSearchParams({
    v: representation,
  });
  const response = await openmrsRequest(`/patient/${patientId}?${query.toString()}`);

  if (response.status === 404) {
    throw new ApiError(404, "Patient not found.");
  }

  if (!response.ok) {
    throw new ApiError(502, await parseOpenmrsErrorMessage(response));
  }

  return (await response.json()) as OpenmrsPatientSummary;
};

export const getOpenmrsPatientCreateConfig = async (): Promise<OpenmrsPatientCreateConfig> => {
  if (openmrsPatientCreateConfigCache) {
    return openmrsPatientCreateConfigCache;
  }

  const [identifierTypeResponse, locationResponse, identifierSourceResponse] = await Promise.all([
    openmrsRequest("/patientidentifiertype?v=custom:(uuid,name,required,retired)&limit=50"),
    openmrsRequest("/location?v=custom:(uuid,name,retired)&limit=20"),
    openmrsRequest("/idgen/identifiersource?v=custom:(uuid,name,retired)&limit=20"),
  ]);

  if (!identifierTypeResponse.ok) {
    throw new ApiError(502, await parseOpenmrsErrorMessage(identifierTypeResponse));
  }
  if (!locationResponse.ok) {
    throw new ApiError(502, await parseOpenmrsErrorMessage(locationResponse));
  }
  if (!identifierSourceResponse.ok) {
    throw new ApiError(502, await parseOpenmrsErrorMessage(identifierSourceResponse));
  }

  const identifierTypePayload = (await identifierTypeResponse.json()) as {
    results?: OpenmrsPatientIdentifierType[];
  };
  const locationPayload = (await locationResponse.json()) as {
    results?: OpenmrsLocation[];
  };
  const identifierSourcePayload = (await identifierSourceResponse.json()) as {
    results?: OpenmrsIdentifierSource[];
  };

  const identifierTypes = Array.isArray(identifierTypePayload.results) ? identifierTypePayload.results : [];
  const locations = Array.isArray(locationPayload.results) ? locationPayload.results : [];
  const identifierSources = Array.isArray(identifierSourcePayload.results) ? identifierSourcePayload.results : [];

  const preferredIdentifierType =
    identifierTypes.find((item) => item.required && !item.retired) ||
    identifierTypes.find((item) => !item.retired);
  const preferredLocation = locations.find((item) => !item.retired);
  const preferredIdentifierSource = identifierSources.find((item) => !item.retired);

  if (!preferredIdentifierType?.uuid) {
    throw new ApiError(502, "Unable to resolve OpenMRS patient identifier type.");
  }
  if (!preferredLocation?.uuid) {
    throw new ApiError(502, "Unable to resolve OpenMRS location for patient registration.");
  }
  if (!preferredIdentifierSource?.uuid) {
    throw new ApiError(502, "Unable to resolve OpenMRS default identifier source.");
  }

  openmrsPatientCreateConfigCache = {
    identifierTypeUuid: preferredIdentifierType.uuid,
    locationUuid: preferredLocation.uuid,
    identifierSourceUuid: preferredIdentifierSource.uuid,
  };

  return openmrsPatientCreateConfigCache;
};

export const generateOpenmrsIdentifier = async (identifierSourceUuid: string) => {
  const response = await openmrsRequest(`/idgen/identifiersource/${identifierSourceUuid}/identifier`, {
    method: "POST",
    body: JSON.stringify({}),
  });

  if (!response.ok) {
    throw new ApiError(502, await parseOpenmrsErrorMessage(response));
  }

  const payload = (await response.json()) as {
    identifier?: string;
  };

  if (!payload.identifier) {
    throw new ApiError(502, "OpenMRS identifier source did not return an identifier value.");
  }

  return payload.identifier;
};
