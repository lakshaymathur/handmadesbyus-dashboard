import { z } from "zod";
import { getOrderPhotoKey } from "@/features/orders/queries";
import { photoResponse } from "@/lib/photo-storage";

// Streams a customisation photo (§2.5) to a signed-in user (headers and reasons:
// lib/photo-storage).

export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/order-photos/[id]">,
) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) {
    return new Response("Not found", { status: 404 });
  }
  // Redirects to /login when signed out (like every query).
  const key = await getOrderPhotoKey(id);
  if (!key) return new Response("Not found", { status: 404 });
  return photoResponse(key);
}
