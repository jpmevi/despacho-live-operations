import { createCity, currentCity } from "@/server/city.ts";
import { answer, HttpError, json, readBody, requireSameOrigin, visitorKey } from "@/server/http.ts";
import { limit, limitReads } from "@/server/limits.ts";
import { cityBody } from "@/server/validation.ts";

export const GET = (req: Request) => answer(async () => {
  limitReads(`city:${visitorKey(req)}`, 60);
  const city = await currentCity();
  if (!city) throw new HttpError(404, "city");
  return json(city);
});

/** Returns the visitor's city, or builds one. `fresh` starts another day. */
export const POST = (req: Request) => answer(async () => {
  requireSameOrigin(req);
  const { fresh } = await readBody(req, cityBody);
  const current = fresh ? null : await currentCity();
  if (current) return json(current);
  await limit(`city:${visitorKey(req)}`, 20, 3_600_000);
  return json(await createCity(fresh), { status: 201 });
});
