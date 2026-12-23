import { readTrack } from "@/server/city.ts";
import { answer, HttpError, json, visitorKey } from "@/server/http.ts";
import { limitReads } from "@/server/limits.ts";
import { afterSchema, tokenSchema } from "@/server/validation.ts";

export const GET = (req: Request, ctx: { params: Promise<{ token: string }> }) => answer(async () => {
  limitReads(`track:${visitorKey(req)}`, 90);
  const token = tokenSchema.safeParse((await ctx.params).token);
  if (!token.success) throw new HttpError(404, "track");
  const reply = await readTrack(token.data, afterSchema.parse(new URL(req.url).searchParams.get("after") ?? -1));
  if (!reply) throw new HttpError(404, "track");
  return json(reply);
});
