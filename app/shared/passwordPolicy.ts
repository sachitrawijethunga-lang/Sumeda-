export const PASSWORD_MIN_LENGTH = 8;

// At least one lowercase, uppercase, digit, and special character.
export const PASSWORD_COMPLEXITY_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).+$/;

export const PASSWORD_COMPLEXITY_MESSAGE =
  "Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character.";

export const isPasswordComplex = (value: string): boolean => {
  if (typeof value !== "string") return false;
  return value.length >= PASSWORD_MIN_LENGTH && PASSWORD_COMPLEXITY_REGEX.test(value);
};

export const validatePasswordComplexity = (value: string): string | null => {
  if (isPasswordComplex(value)) {
    return null;
  }
  return PASSWORD_COMPLEXITY_MESSAGE;
};
