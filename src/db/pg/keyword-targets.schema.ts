import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { projects } from "./app.schema";

// Timestamps are stored as *text* (same column shape as the SQLite schema); see
// the note in pg/app.schema.ts. `isoNow` matches `new Date().toISOString()` so
// DB-defaulted and app-written values sort together lexicographically.
const isoNow = sql`to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

// ============================================================================
// Keyword target pages: which page should rank for a keyword, dated
// checkpoints for site changes, and URLs that never count as a competing page.
// Kept out of the saved/tracked keyword tables so one target serves a saved
// keyword, every tracker in its market and a Search Console query alike.
// ============================================================================

// One current target per keyword per market (the saved-keywords market key).
export const keywordTargets = pgTable(
  "keyword_targets",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    // Normalised as saved keywords are (trimmed, lowercased).
    keyword: text("keyword").notNull(),
    locationCode: integer("location_code").notNull(),
    languageCode: text("language_code").notNull(),
    // The URL as the user means it, cleaned (https, lowercase host, no
    // fragment or tracking parameters).
    targetUrl: text("target_url").notNull(),
    // The comparison key every surface matches ranking and Search Console
    // URLs against.
    targetKey: text("target_key").notNull(),
    // The page's main keyword.
    isPrimary: boolean("is_primary").notNull().default(false),
    notes: text("notes"),
    updatedAt: text("updated_at").notNull().default(isoNow),
    updatedBy: text("updated_by", { enum: ["user", "sam", "mcp"] }).notNull(),
  },
  (table) => [
    uniqueIndex("keyword_targets_project_keyword_market_idx").on(
      table.projectId,
      table.keyword,
      table.locationCode,
      table.languageCode,
    ),
    index("keyword_targets_project_target_key_idx").on(
      table.projectId,
      table.targetKey,
    ),
  ],
);

// A dated note for a site change: the whole project, or the pages listed in
// project_checkpoint_pages.
export const projectCheckpoints = pgTable(
  "project_checkpoints",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    // YYYY-MM-DD, the day the change went live.
    date: text("date").notNull(),
    label: text("label").notNull(),
    notes: text("notes"),
    createdAt: text("created_at").notNull().default(isoNow),
    createdBy: text("created_by", { enum: ["user", "sam", "mcp"] }).notNull(),
  },
  (table) => [
    index("project_checkpoints_project_date_idx").on(
      table.projectId,
      table.date,
    ),
  ],
);

// No rows = the checkpoint covers the whole project.
export const projectCheckpointPages = pgTable(
  "project_checkpoint_pages",
  {
    checkpointId: text("checkpoint_id")
      .notNull()
      .references(() => projectCheckpoints.id, { onDelete: "cascade" }),
    targetKey: text("target_key").notNull(),
    url: text("url").notNull(),
  },
  (table) => [primaryKey({ columns: [table.checkpointId, table.targetKey] })],
);

// URLs that never count as a competing page in the Search Console check.
export const keywordTargetExclusions = pgTable(
  "keyword_target_exclusions",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    pattern: text("pattern").notNull(),
    mode: text("mode", { enum: ["contains", "regex"] }).notNull(),
    createdAt: text("created_at").notNull().default(isoNow),
    createdBy: text("created_by", { enum: ["user", "sam", "mcp"] }).notNull(),
  },
  (table) => [
    uniqueIndex("keyword_target_exclusions_project_mode_pattern_idx").on(
      table.projectId,
      table.mode,
      table.pattern,
    ),
  ],
);
