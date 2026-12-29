import { getSecuritySearchNames } from "@/lib/getSearch";
import { searchData } from "@/config/cache-control.cjs";

export const dynamic = "force-static";
// Server requests can trigger revalidation after five minutes. Static
// export writes one JSON snapshot; its next build supplies the next snapshot.
export const revalidate = 300;

export async function GET() {
  const securities = await getSecuritySearchNames();
  const data = securities.map(({ securityId, companyId, korName, type, exchange, ticker, routeCode, companyRouteCode, logoKey }) => ({
    securityId, companyId, korName, type, exchange, ticker, routeCode, companyRouteCode,
    ...(logoKey ? { logoKey } : {}),
  }));
  return Response.json(data, { headers: { "Cache-Control": searchData } });
}
