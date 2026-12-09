"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DownloadIcon, PrinterIcon } from "lucide-react";
import { FormError } from "@/components/shared/form-fields";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { previewBulkAction, runBulkAction } from "../bulk-actions";
import type { BulkOptions } from "../bulk";
import {
  BULK_ACTION_LABEL,
  BULK_MAX,
  previewSentence,
  type BulkActionKind,
  type BulkPreview,
  type BulkReport,
  type BulkRequest,
} from "../bulk-schemas";

export interface BulkListItem {
  id: string;
  name: string;
  detail: string;
}

/** Filter der Liste – für „alle Treffer“ und die Links zu Etiketten und CSV. */
export interface BulkFilter {
  q?: string;
  status?: Extract<BulkRequest["selection"], { mode: "filter" }>["status"];
  departmentId?: string;
  custom?: { fieldId: string; value: string };
}

/**
 * Auswahlmodus der Mitgliederliste (ADR-0029): Kästchen je Mitglied, „alle auf der Seite“, „alle N Treffer des Filters“ und
 * eine Aktionsleiste. Vor dem Ausführen zeigt ein Fenster die Vorschau (Anzahl, Übersprungene mit Grund), danach den Bericht.
 * Die Auswahl gilt für die angezeigte Seite – ein Seitenwechsel beginnt neu (oder man wählt alle Treffer).
 */
export function BulkSelection({
  items,
  total,
  filter,
  options,
}: {
  items: BulkListItem[];
  total: number;
  filter: BulkFilter;
  options: BulkOptions;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [allMatches, setAllMatches] = useState(false);
  const [kind, setKind] = useState<BulkActionKind | "">("");
  const [target, setTarget] = useState("");
  const [value, setValue] = useState("");
  const [validFrom, setValidFrom] = useState("");
  const [preview, setPreview] = useState<BulkPreview | null>(null);
  const [report, setReport] = useState<BulkReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const kinds = useMemo(() => {
    const list: BulkActionKind[] = [];
    if (options.departments.length > 0) list.push("department_add", "department_remove");
    if (options.statuses.length > 0) list.push("status");
    if (options.feeTypes.length > 0) list.push("fee_type");
    if (options.fields.length > 0) list.push("custom_field");
    if (options.roles.length > 0) list.push("invite");
    return list;
  }, [options]);

  const count = allMatches ? total : selected.size;
  const allOnPage = items.length > 0 && items.every((item) => selected.has(item.id));
  const someOnPage = items.some((item) => selected.has(item.id));
  const field = options.fields.find((f) => f.value === target);

  const toggle = (id: string, checked: boolean) => {
    setAllMatches(false);
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };
  const togglePage = (checked: boolean) => {
    setAllMatches(false);
    setSelected(checked ? new Set(items.map((item) => item.id)) : new Set());
  };

  const selection: BulkRequest["selection"] = allMatches
    ? { mode: "filter", ...filter }
    : { mode: "ids", ids: [...selected] };

  const chooseKind = (next: BulkActionKind | "") => {
    setKind(next);
    setError(null);
    setValue("");
    setValidFrom("");
    setTarget(
      next === "invite"
        ? (options.roles.find((r) => r.isDefault)?.value ?? options.roles[0]?.value ?? "")
        : "",
    );
  };

  const action = (): BulkRequest["action"] | null => {
    switch (kind) {
      case "department_add":
      case "department_remove":
        return target ? { kind, departmentId: target } : null;
      case "status":
        return target ? { kind, status: target as "ACTIVE" | "PASSIVE" | "HONORARY" } : null;
      case "fee_type":
        return target && validFrom ? { kind, feeTypeId: target, validFrom } : null;
      case "custom_field":
        return target ? { kind, fieldId: target, value } : null;
      case "invite":
        return target ? { kind, roleId: target } : null;
      default:
        return null;
    }
  };

  const onPreview = () => {
    const chosen = action();
    if (!chosen) {
      setError("Bitte wähle eine Aktion und fülle die Angaben aus.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await previewBulkAction({ selection, action: chosen });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setReport(null);
      setDialogError(null);
      setPreview(result.data);
    });
  };

  const onRun = () => {
    const chosen = action();
    if (!chosen) return;
    startTransition(async () => {
      const result = await runBulkAction({ selection, action: chosen });
      if (!result.ok) {
        setDialogError(result.error.message);
        return;
      }
      setReport(result.data);
      setPreview(null);
      setSelected(new Set());
      setAllMatches(false);
      router.refresh();
    });
  };

  // Etiketten und CSV: einzelne Mitglieder per `ids`, sonst dieselben Filter wie die Liste.
  const listQuery = (() => {
    const params = new URLSearchParams();
    if (allMatches) {
      if (filter.q) params.set("q", filter.q);
      if (filter.status) params.set("status", filter.status);
      if (filter.departmentId) params.set("abteilung", filter.departmentId);
      if (filter.custom) params.set("feld", `${filter.custom.fieldId}:${filter.custom.value}`);
    } else params.set("ids", [...selected].join(","));
    return params.toString();
  })();

  return (
    <div className="flex flex-col lg:min-h-0 lg:flex-1">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-foreground/5 px-5 pb-2">
        <label className="flex items-center gap-2 text-sm font-medium">
          <Checkbox
            checked={allOnPage ? true : someOnPage ? "indeterminate" : false}
            onCheckedChange={(checked) => togglePage(checked === true)}
          />
          Alle auf dieser Seite
        </label>
        {allOnPage && total > items.length && !allMatches && (
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto px-0"
            disabled={total > BULK_MAX}
            onClick={() => setAllMatches(true)}
          >
            {total > BULK_MAX
              ? `Höchstens ${BULK_MAX} auf einmal – bitte Filter eingrenzen`
              : `Alle ${total} Treffer auswählen`}
          </Button>
        )}
        {allMatches && (
          <span className="text-sm text-muted-foreground">Alle {total} Treffer ausgewählt</span>
        )}
      </div>

      <ul
        aria-label="Mitglieder zur Auswahl"
        className="grid grid-cols-[minmax(0,1fr)] gap-0.5 px-2 py-1 lg:min-h-0 lg:flex-1 lg:overflow-y-auto"
      >
        {items.map((item) => {
          const checked = allMatches || selected.has(item.id);
          return (
            <li key={item.id}>
              <label
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-muted has-[:focus-visible]:bg-muted",
                  checked && "bg-primary/5",
                )}
              >
                <Checkbox
                  checked={checked}
                  onCheckedChange={(next) => toggle(item.id, next === true)}
                  aria-label={`${item.name} auswählen`}
                />
                <span className="grid min-w-0">
                  <span className="truncate text-sm font-medium">{item.name}</span>
                  <span className="truncate text-xs text-muted-foreground">{item.detail}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>

      <div
        role="region"
        aria-label="Aktionen für die Auswahl"
        className="sticky bottom-[var(--safe-bottom,0px)] grid gap-2 border-t border-foreground/10 bg-card p-3"
      >
        <p className="text-sm font-medium" aria-live="polite">
          {count === 0
            ? "Noch nichts ausgewählt"
            : `${count} ${count === 1 ? "Mitglied" : "Mitglieder"} ausgewählt`}
        </p>
        {count > 0 && (
          <>
            <div className="grid gap-2 sm:grid-cols-2">
              <NativeSelect
                aria-label="Aktion wählen"
                value={kind}
                onChange={(e) => chooseKind(e.target.value as BulkActionKind | "")}
              >
                <option value="">Aktion wählen …</option>
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {BULK_ACTION_LABEL[k]}
                  </option>
                ))}
              </NativeSelect>
              {(kind === "department_add" || kind === "department_remove") && (
                <NativeSelect
                  aria-label="Abteilung"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                >
                  <option value="">Abteilung wählen …</option>
                  {options.departments.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </NativeSelect>
              )}
              {kind === "status" && (
                <NativeSelect
                  aria-label="Neuer Status"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                >
                  <option value="">Status wählen …</option>
                  {options.statuses.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </NativeSelect>
              )}
              {kind === "fee_type" && (
                <NativeSelect
                  aria-label="Beitragsart"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                >
                  <option value="">Beitragsart wählen …</option>
                  {options.feeTypes.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </NativeSelect>
              )}
              {kind === "custom_field" && (
                <NativeSelect
                  aria-label="Feld"
                  value={target}
                  onChange={(e) => {
                    setTarget(e.target.value);
                    setValue("");
                  }}
                >
                  <option value="">Feld wählen …</option>
                  {options.fields.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </NativeSelect>
              )}
              {kind === "invite" && (
                <NativeSelect
                  aria-label="Rolle für die Einladung"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                >
                  {options.roles.map((o) => (
                    <option key={o.value} value={o.value}>
                      Rolle: {o.label}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </div>
            {kind === "fee_type" && (
              <div className="grid gap-1.5">
                <Label htmlFor="sammel-gueltig-ab">Gültig ab</Label>
                <Input
                  id="sammel-gueltig-ab"
                  type="date"
                  value={validFrom}
                  onChange={(e) => setValidFrom(e.target.value)}
                />
              </div>
            )}
            {kind === "custom_field" && field && (
              <div className="grid gap-1.5">
                <Label htmlFor="sammel-feldwert">Neuer Wert (leer = Wert löschen)</Label>
                {field.type === "SELECT" || field.type === "BOOLEAN" ? (
                  <NativeSelect
                    id="sammel-feldwert"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                  >
                    <option value="">– leer –</option>
                    {(field.type === "BOOLEAN" ? ["Ja", "Nein"] : field.options).map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </NativeSelect>
                ) : (
                  <Input
                    id="sammel-feldwert"
                    type={field.type === "DATE" ? "date" : "text"}
                    inputMode={field.type === "NUMBER" ? "decimal" : undefined}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                  />
                )}
              </div>
            )}
            <FormError message={error} />
            <div className="flex flex-wrap gap-2">
              {kinds.length > 0 && (
                <Button type="button" onClick={onPreview} disabled={pending || !kind}>
                  Weiter zur Vorschau
                </Button>
              )}
              {options.canLabels && (
                <Button asChild variant="outline">
                  <a href={`/mitglieder/listen/etiketten?${listQuery}`}>
                    <PrinterIcon /> Etiketten
                  </a>
                </Button>
              )}
              {options.canExport && (
                <Button asChild variant="outline">
                  <a href={`/api/members/export?${listQuery}`}>
                    <DownloadIcon /> CSV
                  </a>
                </Button>
              )}
            </div>
          </>
        )}
      </div>

      <Dialog
        open={preview !== null || report !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPreview(null);
            setReport(null);
          }
        }}
      >
        <DialogContent>
          {preview && (
            <>
              <DialogHeader>
                <DialogTitle>{preview.description}?</DialogTitle>
                <DialogDescription>{previewSentence(preview)}</DialogDescription>
              </DialogHeader>
              <SkipList skipped={preview.skipped} />
              <FormError message={dialogError} />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setPreview(null)}>
                  Abbrechen
                </Button>
                <Button type="button" onClick={onRun} disabled={pending || preview.apply === 0}>
                  {preview.apply === 0
                    ? "Nichts zu ändern"
                    : `Für ${preview.apply} ${preview.apply === 1 ? "Mitglied" : "Mitglieder"} ausführen`}
                </Button>
              </DialogFooter>
            </>
          )}
          {report && (
            <>
              <DialogHeader>
                <DialogTitle>Erledigt: {report.description}</DialogTitle>
                <DialogDescription>
                  {report.changed.length} geändert, {report.skipped.length} übersprungen.
                </DialogDescription>
              </DialogHeader>
              {report.changed.length > 0 && (
                <details className="text-sm">
                  <summary className="cursor-pointer font-medium">
                    Geändert ({report.changed.length})
                  </summary>
                  <ul className="mt-2 max-h-40 list-disc overflow-y-auto pl-5">
                    {report.changed.map((entry) => (
                      <li key={entry.id}>{entry.name}</li>
                    ))}
                  </ul>
                </details>
              )}
              <SkipList skipped={report.skipped} />
              <DialogFooter>
                <Button type="button" onClick={() => setReport(null)}>
                  Fertig
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SkipList({ skipped }: { skipped: BulkPreview["skipped"] }) {
  if (skipped.length === 0) return null;
  return (
    <details className="text-sm" open={skipped.length <= 5}>
      <summary className="cursor-pointer font-medium">Übersprungen ({skipped.length})</summary>
      <ul className="mt-2 max-h-48 list-disc overflow-y-auto pl-5">
        {skipped.map((entry) => (
          <li key={entry.id}>
            {entry.name}: {entry.reason}
          </li>
        ))}
      </ul>
    </details>
  );
}
