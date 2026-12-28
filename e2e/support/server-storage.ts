import { unstable_readConfig as readConfig } from "wrangler";
import { z } from "zod";

/**
 * The local databases and photo bucket, reached through the server under
 * test rather than through a second runtime over the same files (#2437,
 * design 501).
 *
 * SQLite lets one connection write at a time, and the local runtime does
 * not wait for its turn: a page that loads while another process writes,
 * opens or closes the file fails with `SQLITE_BUSY`. The server's own
 * runtime has an HTTP door onto its storage, Wrangler's Local Explorer, so
 * a statement sent there runs on the server's one connection and takes its
 * turn with the page's.
 *
 * The door is the dev and preview servers' own. Nothing is added to the
 * Worker, and a deployed one has no such path.
 */
const EXPLORER = "/cdn-cgi/local/explorer/api";
const ANSWER_MS = 30_000;

const cellSchema = z.union([
  z.number(),
  z.string(),
  z.null(),
  z.array(z.number()),
]);

const tableSchema = z.object({
  columns: z.array(z.string()),
  rows: z.array(z.array(cellSchema)),
});

const statementAnswerSchema = z.object({ results: tableSchema });

type StatementAnswer = z.infer<typeof statementAnswerSchema>;

const answeredSchema = z.object({
  success: z.literal(true),
  result: z.array(statementAnswerSchema),
});

const refusalSchema = z.object({ message: z.string() });

const refusedSchema = z.object({
  success: z.literal(false),
  errors: z.array(refusalSchema),
});

const answerSchema = z.discriminatedUnion("success", [
  answeredSchema,
  refusedSchema,
]);

interface Query {
  readonly sql: string;
  readonly params: string[];
}

/**
 * What a `?` can sit inside without being a parameter, then the parameter.
 * A quote doubled inside its own kind reads as two strings side by side,
 * which hides a `?` just as well.
 */
const QUOTED = /'[^']*'|"[^"]*"|`[^`]*`/u;
const COMMENT = /--.*|\/\*[^]*?\*\//u;
const QUOTED_OR_PARAMETER = new RegExp(
  String.raw`${QUOTED.source}|${COMMENT.source}|\?\d*`,
  "gu",
);

/**
 * A value that is not text, written as SQL. D1 binds every number as a
 * REAL and lets the column's affinity turn it back, so a whole number is
 * written as one too.
 */
function literal(value: unknown): string {
  if (value === null) return "NULL";
  if (typeof value === "boolean") return value ? "(1.0)" : "(0.0)";
  if (typeof value === "number" && Number.isFinite(value)) {
    const digits = String(value);
    return /[.e]/u.test(digits) ? `(${digits})` : `(${digits}.0)`;
  }
  if (value instanceof ArrayBuffer) {
    return `X'${Buffer.from(value).toString("hex")}'`;
  }
  if (ArrayBuffer.isView(value)) {
    const { buffer, byteOffset, byteLength } = value;
    return `X'${Buffer.from(buffer, byteOffset, byteLength).toString("hex")}'`;
  }
  throw new TypeError(`D1 cannot bind a ${typeof value}`);
}

/**
 * The statement as the Explorer takes it: it binds text alone, so every
 * other value is written into the SQL in its parameter's place.
 */
export function asQuery(sql: string, values: readonly unknown[]): Query {
  const params: string[] = [];
  let next = 0;
  const written = sql.replaceAll(QUOTED_OR_PARAMETER, (token) => {
    if (!token.startsWith("?")) return token;
    if (token !== "?") throw new Error(`numbered parameter ${token} in ${sql}`);
    if (next >= values.length) throw new Error(`too few values for ${sql}`);
    const value = values[next];
    next += 1;
    if (typeof value !== "string") return literal(value);
    params.push(value);
    return "?";
  });
  if (next !== values.length) throw new Error(`too many values for ${sql}`);
  return { sql: written, params };
}

function asResult<T>({ results }: StatementAnswer): D1Result<T> {
  return {
    success: true,
    /**
     * Read by neither drizzle nor any spec, so it refuses.
     */
    get meta(): never {
      throw new Error("withLocalDb does not read a statement's meta");
    },
    results: results.rows.map(
      (row) =>
        Object.fromEntries(
          results.columns.map((column, index) => [column, row[index]]),
        ) as T,
    ),
  };
}

class ServerStatement implements D1PreparedStatement {
  constructor(
    private readonly database: ServerDatabase,
    private readonly sql: string,
    private readonly values: readonly unknown[] = [],
  ) {}

  private async answer(): Promise<StatementAnswer> {
    const [only] = await this.database.ask([this.query()]);
    if (only === undefined) throw new Error(`no answer to ${this.sql}`);
    return only;
  }

  query(): Query {
    return asQuery(this.sql, this.values);
  }

  bind(...values: unknown[]): D1PreparedStatement {
    return new ServerStatement(this.database, this.sql, values);
  }

  /**
   * Reached by neither drizzle nor any spec, so it refuses.
   */
  first(): Promise<never> {
    return Promise.reject(new Error("withLocalDb does not read a first row"));
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return asResult<T>(await this.answer());
  }

  all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return this.run<T>();
  }

  raw<T = unknown[]>(options: {
    columnNames: true;
  }): Promise<[string[], ...T[]]>;
  raw<T = unknown[]>(options?: { columnNames?: false }): Promise<T[]>;
  async raw<T = unknown[]>(options?: {
    columnNames?: boolean;
  }): Promise<[string[], ...T[]] | T[]> {
    const { results } = await this.answer();
    const rows = results.rows as T[];
    return options?.columnNames === true ? [results.columns, ...rows] : rows;
  }
}

/**
 * One of the server's databases, by its `wrangler.jsonc` binding.
 */
export class ServerDatabase implements D1Database {
  private readonly url: string;

  constructor(origin: string, binding: string) {
    const id = readConfig({ config: "wrangler.jsonc" }).d1_databases.find(
      (database) => database.binding === binding,
    )?.database_id;
    if (id === undefined) throw new Error(`no database is bound to ${binding}`);
    this.url = `${origin}${EXPLORER}/d1/database/${id}/raw`;
  }

  /**
   * Sends the statements as one transaction, as D1's own `batch` does.
   */
  async ask(batch: readonly Query[]): Promise<StatementAnswer[]> {
    const response = await fetch(this.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ batch }),
      signal: AbortSignal.timeout(ANSWER_MS),
    });
    const text = await response.text();
    const answer = answerSchema.safeParse(parsedJson(text));
    if (!answer.success) {
      throw new Error(
        `the server's storage answered ${String(response.status)}: ${text.slice(0, 200)}`,
      );
    }
    if (!answer.data.success) {
      const [error] = answer.data.errors;
      throw new Error(`D1_ERROR: ${error?.message ?? "no reason given"}`);
    }
    return answer.data.result;
  }

  prepare(sql: string): D1PreparedStatement {
    return new ServerStatement(this, sql);
  }

  async batch<T = unknown>(
    statements: D1PreparedStatement[],
  ): Promise<D1Result<T>[]> {
    const queries = statements.map((statement) => {
      if (statement instanceof ServerStatement) return statement.query();
      throw new TypeError("a batch takes this database's own statements");
    });
    const answers = await this.ask(queries);
    return answers.map((answer) => asResult<T>(answer));
  }

  /**
   * None is reached by drizzle or by any spec, so each refuses.
   */
  exec(): Promise<D1ExecResult> {
    return Promise.reject(new Error("withLocalDb does not exec"));
  }

  withSession(): D1DatabaseSession {
    throw new Error("withLocalDb does not open D1 sessions");
  }

  dump(): Promise<ArrayBuffer> {
    return Promise.reject(new Error("withLocalDb does not dump databases"));
  }
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Puts one photo in the server's `MEDIA` bucket.
 */
export async function putServerPhoto(
  origin: string,
  key: string,
  bytes: Uint8Array<ArrayBuffer>,
  contentType: string,
): Promise<void> {
  const bucket = readConfig({ config: "wrangler.jsonc" }).r2_buckets.find(
    ({ binding }) => binding === "MEDIA",
  )?.bucket_name;
  if (bucket === undefined) throw new Error("no bucket is bound to MEDIA");
  const response = await fetch(
    `${origin}${EXPLORER}/r2/buckets/${bucket}/objects/${encodeURIComponent(key)}`,
    {
      method: "PUT",
      headers: { "content-type": contentType },
      body: bytes,
      signal: AbortSignal.timeout(ANSWER_MS),
    },
  );
  if (!response.ok) {
    throw new Error(
      `the server's storage answered ${String(response.status)} to ${key}`,
    );
  }
}
