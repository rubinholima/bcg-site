import { NextRequest } from "next/server";
import { forwardRequest } from "@/lib/apiProxy";

export const maxDuration = 60;

/** GET /api/media/download?key= — proxy do download com o nome original. */
export async function GET(request: NextRequest) {
  return forwardRequest(request, "/media/download", { requireAuth: true });
}
