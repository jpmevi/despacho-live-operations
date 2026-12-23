import { purge } from "@/server/city.ts";
import { answer, json, visitorKey } from "@/server/http.ts";
import { limitReads } from "@/server/limits.ts";

/** Daily clean-up. It only removes cities that already expired, so it needs no secret. */
export const GET = (req: Request) => answer(async () => {
  limitReads(`purge:${visitorKey(req)}`, 3);
  await purge();
  return json({ ok: true });
});
