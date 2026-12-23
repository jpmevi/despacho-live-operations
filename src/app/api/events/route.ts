import { addEvent, requireCity } from "@/server/city.ts";
import { answer, json, readBody, requireSameOrigin } from "@/server/http.ts";
import { limit } from "@/server/limits.ts";
import { eventBody } from "@/server/validation.ts";

export const POST = (req: Request) => answer(async () => {
  requireSameOrigin(req);
  const { action, at } = await readBody(req, eventBody);
  const city = await requireCity();
  await limit(`events:${city.id}`, 40, 60_000);
  return json(await addEvent(city, action, at), { status: 201 });
});
