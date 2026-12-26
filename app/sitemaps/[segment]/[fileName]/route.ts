import { notFound } from "next/navigation";
import { getSitemapChunks, sitemapResponse } from "@/lib/sitemap/utils";

async function buildSitemapStaticParams() {
  const chunks = await getSitemapChunks();
  return Array.from(chunks.keys(), segment => ({ segment, fileName: "sitemap.xml" }));
}

export const generateStaticParams = process.env.NEXT_OUTPUT_MODE?.toLowerCase() === "export"
  ? buildSitemapStaticParams
  : undefined;

export async function GET(
  _request: Request,
  context: { params: Promise<{ segment: string; fileName: string }> }
) {
  const { segment, fileName } = await context.params;
  if (fileName !== "sitemap.xml") notFound();
  const entries = (await getSitemapChunks()).get(segment);
  if (!entries) notFound();
  return sitemapResponse("urlset", entries);
}
