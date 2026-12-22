import * as v from "valibot";

/** Block type of a Boosty video hosted on OK.ru. */
export const OK_VIDEO_TYPE = "ok_video";

/** One entry of `playerUrls[]`; the URL may be empty. */
export const PlayerUrlSchema = v.looseObject({
  type: v.string(),
  url: v.string(),
});

/** An `ok_video` block; only the fields we use are checked. */
export const OkVideoBlockSchema = v.looseObject({
  type: v.literal(OK_VIDEO_TYPE),
  id: v.pipe(v.string(), v.nonEmpty()),
  vid: v.nullish(v.string()),
  title: v.nullish(v.string()),
  duration: v.pipe(v.number(), v.minValue(0)),
  width: v.nullish(v.number()),
  height: v.nullish(v.number()),
  preview: v.nullish(v.string()),
  timeCode: v.nullish(v.number()),
  failoverHost: v.nullish(v.string()),
  playerUrls: v.array(PlayerUrlSchema),
});

/** Any other block (text, link, image, ...); kept as is. */
export const OtherBlockSchema = v.looseObject({
  type: v.pipe(
    v.string(),
    v.check((type) => type !== OK_VIDEO_TYPE, "ok_video block failed validation"),
  ),
});

/** Response of `GET /v1/blog/{blog}/post/{postId}`; unknown fields allowed. */
export const PostSchema = v.looseObject({
  id: v.string(),
  title: v.nullish(v.string()),
  hasAccess: v.nullish(v.boolean()),
  data: v.array(v.union([OkVideoBlockSchema, OtherBlockSchema])),
});

export type PlayerUrl = v.InferOutput<typeof PlayerUrlSchema>;
export type OkVideoBlock = v.InferOutput<typeof OkVideoBlockSchema>;
export type Post = v.InferOutput<typeof PostSchema>;
