import z from "zod";

export const jsonCodec = <T extends z.core.$ZodType>(schema: T) =>
  z.codec(z.string(), schema, {
    decode: (jsonString, ctx) => {
      try {
        return JSON.parse(jsonString);
      } catch (err: any) {
        ctx.issues.push({
          code: "invalid_format",
          format: "json",
          input: jsonString,
          message: err.message,
        });
        return z.NEVER;
      }
    },
    encode: (value) => JSON.stringify(value),
  });

/** Codec for a JSON-encoded value that defaults to {} when absent or blank */
export const jsonOrEmptyCodec = <T extends z.core.$ZodType>(schema: T) =>
  z.codec(z.string().optional(), schema, {
    decode: (jsonString, ctx) => {
      if (!jsonString) return {};
      try {
        return JSON.parse(jsonString);
      } catch (err: any) {
        ctx.issues.push({
          code: "invalid_format",
          format: "json",
          input: jsonString,
          message: err.message,
        });
        return z.NEVER;
      }
    },
    encode: (value) => JSON.stringify(value ?? {}),
  });

/** Codec for an optional integer: "" ↔ null, "42" ↔ 42 */
export const numberOrNullCodec = z.codec(z.string(), z.number().nullable(), {
  decode: (raw) => (raw === "" ? null : Number(raw)),
  encode: (value) => (value === null ? "" : String(value)),
});

/** Codec for an optional string: "" or absent ↔ null, preserves non-empty strings */
export const stringOrNullCodec = z.codec(
  z.string().optional(),
  z.string().nullable(),
  {
    decode: (raw) => (!raw ? null : raw),
    encode: (value) => (value === null ? "" : value),
  },
);
