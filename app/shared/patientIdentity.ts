export const OLD_SL_NIC_REGEX = /^\d{9}[VvXx]$/;
export const NEW_SL_NIC_REGEX = /^\d{12}$/;
export const PASSPORT_REGEX = /^[PN]\d{7}$/;

export const normalizeNicOrPassport = (value: string): string => value.trim().toUpperCase();

export const isValidSriLankanNicOrPassport = (value: string): boolean => {
  const normalized = normalizeNicOrPassport(value);
  return OLD_SL_NIC_REGEX.test(normalized) || NEW_SL_NIC_REGEX.test(normalized) || PASSPORT_REGEX.test(normalized);
};

export type SriLankanNicDerivedIdentity = {
  dateOfBirth: string;
  gender: "Male" | "Female";
  format: "OLD" | "NEW";
};

const isLeapYear = (year: number): boolean => {
  if (year % 400 === 0) return true;
  if (year % 100 === 0) return false;
  return year % 4 === 0;
};

const toIsoDateFromYearAndDayOfYear = (year: number, dayOfYear: number): string | null => {
  if (!Number.isInteger(year) || !Number.isInteger(dayOfYear)) {
    return null;
  }

  const maxDay = isLeapYear(year) ? 366 : 365;
  if (dayOfYear < 1 || dayOfYear > maxDay) {
    return null;
  }

  const date = new Date(Date.UTC(year, 0, dayOfYear));
  return date.toISOString().slice(0, 10);
};

export const deriveSriLankanDobAndGenderFromNic = (
  nicOrPassport: string
): SriLankanNicDerivedIdentity | null => {
  const normalized = normalizeNicOrPassport(nicOrPassport);

  if (PASSPORT_REGEX.test(normalized)) {
    return null;
  }

  if (OLD_SL_NIC_REGEX.test(normalized)) {
    const yearTwoDigits = Number.parseInt(normalized.slice(0, 2), 10);
    const now = new Date();
    const currentTwoDigits = now.getFullYear() % 100;
    const year = yearTwoDigits <= currentTwoDigits ? 2000 + yearTwoDigits : 1900 + yearTwoDigits;

    let dayCode = Number.parseInt(normalized.slice(2, 5), 10);
    const gender: "Male" | "Female" = dayCode >= 500 ? "Female" : "Male";
    if (dayCode >= 500) {
      dayCode -= 500;
    }

    const dob = toIsoDateFromYearAndDayOfYear(year, dayCode);
    if (!dob) return null;

    return {
      dateOfBirth: dob,
      gender,
      format: "OLD",
    };
  }

  if (NEW_SL_NIC_REGEX.test(normalized)) {
    const year = Number.parseInt(normalized.slice(0, 4), 10);
    let dayCode = Number.parseInt(normalized.slice(4, 7), 10);
    const gender: "Male" | "Female" = dayCode >= 500 ? "Female" : "Male";
    if (dayCode >= 500) {
      dayCode -= 500;
    }

    const dob = toIsoDateFromYearAndDayOfYear(year, dayCode);
    if (!dob) return null;

    return {
      dateOfBirth: dob,
      gender,
      format: "NEW",
    };
  }

  return null;
};

export const validateNicDobAndGenderConsistency = (input: {
  nicOrPassport?: string | null;
  dob?: string | null;
  sex?: string | null;
}): string | null => {
  const rawIdentity = (input.nicOrPassport || "").trim();
  if (!rawIdentity) {
    return null;
  }

  const normalized = normalizeNicOrPassport(rawIdentity);
  if (!isValidSriLankanNicOrPassport(normalized)) {
    return "Invalid NIC or passport format.";
  }

  const derived = deriveSriLankanDobAndGenderFromNic(normalized);
  if (!derived) {
    return null;
  }

  const normalizedDob = (input.dob || "").trim();
  if (normalizedDob && normalizedDob !== derived.dateOfBirth) {
    return `Date of birth does not match NIC (${derived.dateOfBirth}).`;
  }

  const normalizedSex = (input.sex || "").trim().toLowerCase();
  if (normalizedSex) {
    const expectedSex = derived.gender.toLowerCase();
    if (normalizedSex !== expectedSex) {
      return `Gender does not match NIC (${derived.gender}).`;
    }
  }

  return null;
};
