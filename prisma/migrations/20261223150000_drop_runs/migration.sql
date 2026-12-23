-- Rebuild run_events without run_id, drop runs
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_run_events" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "time" DATETIME NOT NULL,
    "type" TEXT NOT NULL,
    "data" TEXT NOT NULL,
    "surfaceOp" JSONB,
    "source_event_seqs" TEXT,
    "ignorable" BOOLEAN NOT NULL DEFAULT false,
    "turn" INTEGER,
    "step" INTEGER,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "run_events_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_run_events" ("id","project_id","seq","time","type","data","surfaceOp","source_event_seqs","ignorable","turn","step","created_at")
SELECT "id","project_id","seq","time","type","data","surfaceOp","source_event_seqs","ignorable","turn","step","created_at" FROM "run_events";
DROP TABLE "run_events";
ALTER TABLE "new_run_events" RENAME TO "run_events";
CREATE UNIQUE INDEX "run_events_project_id_seq_key" ON "run_events"("project_id", "seq");
CREATE INDEX "run_events_project_id_turn_step_idx" ON "run_events"("project_id", "turn", "step");
DROP TABLE "runs";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
