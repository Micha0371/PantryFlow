// The only place the support address is written (KAN-59). Screens import the constant and build their links with supportMailto.
export const SUPPORT_EMAIL = 'contact@mwsoftworks.com';

export function supportMailto(subject: string): string {
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`;
}
