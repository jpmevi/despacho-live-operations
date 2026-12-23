import { requireCity, shareOrder } from "@/server/city.ts";
import { answer, json, readBody, requireSameOrigin } from "@/server/http.ts";
import { limit } from "@/server/limits.ts";
import { trackBody } from "@/server/validation.ts";

/** Creates a tracking link for an order of the visitor's own city. */
export const POST = (req: Request) => answer(async () => {
  requireSameOrigin(req);
  const { order } = await readBody(req, trackBody);
  const city = await requireCity();
  await limit(`track:${city.id}`, 20, 60_000);
  return json({ token: await shareOrder(city, order) }, { status: 201 });
});
