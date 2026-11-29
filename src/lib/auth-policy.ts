export const passwordMinLength = 12;
export const passwordMaxBytes = 72;
export const otpMinDigits = 6;
export const otpMaxDigits = 10;
export const otpPattern = new RegExp(`^[0-9]{${otpMinDigits},${otpMaxDigits}}$`);

export function meetsPasswordPolicy(value: string) {
  return Array.from(value).length >= passwordMinLength && new TextEncoder().encode(value).length <= passwordMaxBytes;
}
