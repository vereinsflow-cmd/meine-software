import { describe, expect, it } from "vitest";
import { nextDueDate, officeTermState, TASK_TEMPLATES } from "@/lib/club-duties";

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe("Wiederkehrende Aufgaben", () => {
  it("verschiebt die Frist um Monat, Vierteljahr, Halbjahr und Jahr", () => {
    expect(nextDueDate(d("2026-01-15"), "MONTHLY")).toEqual(d("2026-02-15"));
    expect(nextDueDate(d("2026-11-30"), "QUARTERLY")).toEqual(d("2027-02-28"));
    expect(nextDueDate(d("2026-08-31"), "HALF_YEARLY")).toEqual(d("2027-02-28"));
    expect(nextDueDate(d("2028-02-29"), "YEARLY")).toEqual(d("2029-02-28"));
    expect(nextDueDate(d("2026-01-31"), "MONTHLY")).toEqual(d("2026-02-28"));
  });

  it("Vorlagen nennen keine Fristen", () => {
    for (const template of TASK_TEMPLATES) expect(template.title).not.toMatch(/\d/);
  });
});

describe("Amtszeit", () => {
  const today = d("2026-12-06");
  it("unterscheidet laufend, endet bald (90 Tage), abgelaufen und ohne Ende", () => {
    expect(officeTermState(null, today)).toBe("none");
    expect(officeTermState(d("2027-03-06"), today)).toBe("ending");
    expect(officeTermState(d("2027-03-07"), today)).toBe("running");
    expect(officeTermState(today, today)).toBe("ending");
    expect(officeTermState(d("2026-12-05"), today)).toBe("ended");
  });
});
