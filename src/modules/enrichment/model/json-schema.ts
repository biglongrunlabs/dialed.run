import { z } from "zod";

/**
 * The JSON Schema a structured-output request carries, derived from the zod
 * contract: in a hand-written copy, a field added to the contract and
 * forgotten here would silently never be asked for. `z.toJSONSchema`
 * converts; what follows is the provider's dialect, which it cannot know.
 */

/**
 * Strict structured output requires **every** property in `required` and
 * `additionalProperties: false`, or the provider rejects the request. Our
 * fields are optional, so "optional" becomes "required, and may be null".
 * The answer's nulls are dropped before the contract parses it
 * (`withoutNulls`).
 */
export function toStrictSchema(schema: unknown): unknown {
  if (!isRecord(schema)) return schema;

  const { properties } = schema;
  if (!isRecord(properties)) return mapValues(schema, toStrictSchema);

  const rewritten: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(properties)) {
    const strict = toStrictSchema(value);
    rewritten[key] = isRequired(schema, key) ? strict : nullable(strict);
  }
  return {
    ...schema,
    properties: rewritten,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}

function nullable(schema: unknown): unknown {
  return { anyOf: [schema, { type: "null" }] };
}

/**
 * The model's answer with every null dropped, at any depth. `null` is how
 * the request asked the model to say "not on the page"; zod says it by the
 * key being absent, and `.optional()` does not accept null. A null left
 * inside a composition would fail the whole composition.
 */
export function withoutNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => withoutNulls(item));
  if (!isRecord(value)) return value;
  const kept: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item === null) continue;
    kept[key] = withoutNulls(item);
  }
  return kept;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRequired(schema: Record<string, unknown>, key: string): boolean {
  const { required } = schema;
  return Array.isArray(required) && required.includes(key);
}

function mapValues(
  record: Record<string, unknown>,
  map: (value: unknown) => unknown,
): Record<string, unknown> {
  const mapped: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) mapped[key] = map(value);
  return mapped;
}

/**
 * The strict JSON Schema for a zod schema — the two steps above, in order,
 * with no `maxLength` or `maxItems`. A size is held where the answer is
 * parsed back through the contract, not asked of the provider, whose
 * strict mode has refused a keyword before (`propertyNames`).
 */
export function strictSchemaFor(schema: z.ZodType): unknown {
  return toStrictSchema(
    z.toJSONSchema(schema, {
      override: ({ jsonSchema }) => {
        Reflect.deleteProperty(jsonSchema, "maxLength");
        Reflect.deleteProperty(jsonSchema, "maxItems");
      },
    }),
  );
}
