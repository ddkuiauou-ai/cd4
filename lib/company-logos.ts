const companyLogoPath = /^company-logos\/([a-zA-Z0-9][a-zA-Z0-9_-]{0,127})\/[a-f0-9]{20}\.webp$/;

export function companyLogoKey(companyId: unknown, value: unknown): string | null {
  if (typeof companyId !== "string" || typeof value !== "string") return null;
  return companyLogoPath.exec(value)?.[1] === companyId ? value : null;
}

export function companyLogoSrc(key: string | null | undefined): string | undefined {
  if (!key || !companyLogoPath.test(key)) return;
  const origin = process.env.NEXT_PUBLIC_COMPANY_LOGO_ORIGIN?.trim();
  if (!origin) return process.env.NODE_ENV === "development" ? `/${key}` : undefined;
  try {
    const url = new URL(origin);
    if (url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash && url.pathname === "/") {
      return `${url.origin}/${key}`;
    }
  } catch {
    return undefined;
  }
}
