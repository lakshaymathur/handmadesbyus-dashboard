import { z } from "zod";
import { getPhotoKey } from "@/features/products/queries";
import { photoResponse } from "@/lib/photo-storage";

// Streams a product photo to a signed-in user (headers and reasons: lib/photo-storage).

export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/photos/[id]">,
) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) {
    return new Response("Not found", { status: 404 });
  }
  // Redirects to /login when signed out (like every query).
  const key = await getPhotoKey(id);
  if (!key) return new Response("Not found", { status: 404 });
  return photoResponse(key);
}
