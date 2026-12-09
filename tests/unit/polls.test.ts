import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { emptyPoll, pollFormSchema } from "@/modules/polls/schemas";
import { SYSTEM_ROLES } from "@/server/permissions/defaults";

/** Umfragen (ADR-0032): Formularprüfung und Rechte der Standardrollen. */
describe("Umfrage-Formular", () => {
  const base = emptyPoll("2030-01-10");

  it("verlangt mindestens zwei Antworten", () => {
    const result = pollFormSchema.safeParse({
      ...base,
      title: "Frage",
      options: [{ label: "Nur eine", date: "", time: "" }],
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path.join("."))).toContain("options");
  });

  it("Terminfindung braucht Datum und Uhrzeit je Termin", () => {
    const result = pollFormSchema.safeParse({
      ...base,
      kind: "SCHEDULING",
      title: "Termin",
      options: [
        { label: "", date: "2030-02-01", time: "" },
        { label: "", date: "2030-02-02", time: "18:00" },
        { label: "", date: "2030-02-03", time: "19:00" },
      ],
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path.join("."))).toContain("options.0.time");
  });

  it("Abteilung bzw. Veranstaltung ist Pflicht, wenn die Zielgruppe sie verlangt", () => {
    const options = [
      { label: "A", date: "", time: "" },
      { label: "B", date: "", time: "" },
    ];
    const department = pollFormSchema.safeParse({
      ...base,
      title: "F",
      audience: "DEPARTMENT",
      options,
    });
    expect(department.error?.issues.map((i) => i.path.join("."))).toEqual(["departmentId"]);
    expect(pollFormSchema.safeParse({ ...base, title: "F", options }).success).toBe(true);
  });
});

describe("Recht „Umfragen erstellen“", () => {
  it("Standardrollen und Daten-Migration stimmen überein", () => {
    const granted = SYSTEM_ROLES.filter((role) => role.permissions["polls:create"]).map((role) => [
      role.key,
      role.permissions["polls:create"],
    ]);
    expect(granted).toEqual([
      ["CLUB_ADMIN", "CLUB"],
      ["BOARD", "CLUB"],
      ["DEPARTMENT_LEAD", "DEPARTMENT"],
    ]);
    const sql = fs.readFileSync(
      path.resolve(__dirname, "../../prisma/migrations/20261206200000_polls/migration.sql"),
      "utf8",
    );
    expect(sql).toContain(`r."key" IN ('CLUB_ADMIN', 'BOARD', 'DEPARTMENT_LEAD')`);
    expect(sql).toContain(`WHEN r."key" = 'DEPARTMENT_LEAD' THEN 'DEPARTMENT' ELSE 'CLUB'`);
    expect(sql).toContain(`('polls:create', 'Kommunikation', 'Umfragen erstellen')`);
  });
});
