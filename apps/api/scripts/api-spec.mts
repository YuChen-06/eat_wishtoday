import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../src/app.js";
import { buildOpenApi } from "../src/openapi.js";

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, entry]) => [key, sorted(entry)]),
    );
  }
  return value;
}

const app = createApp({ databaseUrl: "", authConfig: null });
await app.ready();
const spec = buildOpenApi(app);
await app.close();
const operationIds = new Set<string>();
for (const [path, pathItem] of Object.entries(spec.paths ?? {})) {
  if (!path.startsWith("/api/v1/")) throw new Error(`Unexpected documented path: ${path}`);
  for (const [method, value] of Object.entries(pathItem ?? {})) {
    const operation = value as { operationId?: string; tags?: string[] };
    if (!operation.operationId || !operation.tags?.length) throw new Error(`Missing operationId or tag: ${method} ${path}`);
    if (operationIds.has(operation.operationId)) throw new Error(`Duplicate operationId: ${operation.operationId}`);
    operationIds.add(operation.operationId);
    const responses = (value as { responses?: Record<string, { content?: Record<string, unknown> }> }).responses ?? {};
    const errors = Object.entries(responses).filter(([status]) => Number(status) >= 400);
    if (!errors.length || errors.some(([, response]) => !response.content?.["application/problem+json"])) {
      throw new Error(`Missing RFC 9457 error response: ${method} ${path}`);
    }
  }
}
if (spec.openapi !== "3.1.0" || !spec.components?.securitySchemes?.sessionCookie) {
  throw new Error("OpenAPI 3.1 session security configuration is missing");
}
const content = `${JSON.stringify(sorted(spec), null, 2)}\n`;
const destination = resolve(fileURLToPath(new URL("../../../docs/openapi.json", import.meta.url)));

if (process.argv.includes("--check")) {
  const committed = await readFile(destination, "utf8").catch(() => "");
  if (committed !== content) {
    console.error("docs/openapi.json is stale; run npm run api:spec -w @eat/api");
    process.exitCode = 1;
  }
} else {
  await writeFile(destination, content);
}
