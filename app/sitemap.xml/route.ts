import { connection } from "next/server";
import { getSitemapChunks, sitemapResponse } from "@/lib/sitemap/utils";

export const revalidate = false;

export async function GET() {
  if (process.env.NEXT_OUTPUT_MODE?.toLowerCase() !== "export") await connection();
  const chunks = await getSitemapChunks();
  return sitemapResponse("sitemapindex", Array.from(chunks.keys(), segment => `/sitemaps/${segment}/sitemap.xml`));
}
