import { existsSync } from "node:fs";
import path from "node:path";
import { companyLogoKey } from "../company-logos";

export async function readLocalCompanyLogoKeys(companyIds: readonly unknown[]) {
  const keys = new Map<string, string>();
  if (process.env.NODE_ENV !== "development") return keys;
  const ids = [...new Set(companyIds.filter((id): id is string => typeof id === "string" && id.length > 0))];
  const catalog = path.join(process.cwd(), ".static-build", "company-logos", "catalog.sqlite");
  if (!ids.length || !existsSync(catalog)) return keys;

  try {
    const { DatabaseSync } = await import("node:sqlite");
    const database = new DatabaseSync(catalog, { readOnly: true });
    try {
      database.exec("PRAGMA busy_timeout = 1000");
      const placeholders = ids.map(() => "?").join(", ");
      const rows = database.prepare(`
        SELECT company_id, logo FROM company_logo
        WHERE company_id IN (${placeholders}) AND status = 'found'
      `).all(...ids);
      for (const { company_id: id, logo } of rows) {
        const key = companyLogoKey(id, logo);
        if (key && typeof id === "string") keys.set(id, key);
      }
    } finally {
      database.close();
    }
  } catch (error) {
    console.warn("Local company logo catalog is unavailable", error);
  }
  return keys;
}
