export const passwordMinLength = 12;
export const passwordMaxBytes = 72;
export const otpMinDigits = 6;
export const otpMaxDigits = 10;
export const otpPattern = new RegExp(`^[0-9]{${otpMinDigits},${otpMaxDigits}}$`);

export function passwordIssue(value: string) {
  if (Array.from(value).length < passwordMinLength) return "tooShort";
  if (new TextEncoder().encode(value).length > passwordMaxBytes) return "tooLong";
}

export const meetsPasswordPolicy = (value: string) => passwordIssue(value) === undefined;
