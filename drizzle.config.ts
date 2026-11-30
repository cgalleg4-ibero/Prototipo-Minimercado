import "dotenv/config";
import { defineConfig } from "drizzle-kit";

function getMigrationDatabaseUrl(): string {
  const raw = process.env.DIRECT_URL || process.env.DATABASE_URL || "";
  if (!raw) return raw;

  try {
    const parsed = new URL(raw);
    // Supabase Transaction Pooler (:6543) no soporta los queries pipelined/prepared de drizzle-kit;
    // el Session Pooler (:5432) en el mismo host sí es compatible con drizzle-kit push.
    if (
      parsed.hostname.endsWith(".pooler.supabase.com") &&
      parsed.port === "6543"
    ) {
      parsed.port = "5432";
      return parsed.toString();
    }
  } catch {
    return raw;
  }

  return raw;
}

export default defineConfig({
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  schemaFilter: ["public"],
  dbCredentials: {
    url: getMigrationDatabaseUrl(),
  },
});
