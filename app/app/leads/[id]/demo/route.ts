import { NextResponse } from "next/server";

import { assertAdminRequest } from "../../../../lib/adminGuard";
import { DEMO_TYPES, readDemoFile } from "../../../../lib/leadDemos";
import { LEAD_ID_PATTERN, loadLeads } from "../../../../lib/leads";
import path from "node:path";

/**
 * The attached demo, as a download for the admin. Always `attachment` and
 * `nosniff`: an uploaded HTML page must never run on the dashboard's origin.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await assertAdminRequest();
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
  const { id } = await ctx.params;
  const filePath = process.env.SEO_LEADS_PATH;
  const file = loadLeads(filePath);
  const lead = file.state === "ok" && LEAD_ID_PATTERN.test(id) ? file.leads.find((l) => l.id === id) : undefined;
  const bytes = lead?.demoFile && filePath ? readDemoFile(filePath, id, lead.demoFile.name) : null;
  if (!lead?.demoFile || !bytes) return new NextResponse("Not found", { status: 404 });

  const type = DEMO_TYPES[path.extname(lead.demoFile.name).toLowerCase()] ?? "application/octet-stream";
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `attachment; filename="${lead.demoFile.name}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
