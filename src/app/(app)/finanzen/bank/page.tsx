import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheckIcon } from "lucide-react";
import { AREA_ICON } from "@/components/shared/area-icons";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SEGMENT_BAR, segmentItem } from "@/components/ui/segment-styles";
import { EmptyState } from "@/components/shared/empty-state";
import { NoAccess } from "@/components/shared/no-access";
import { PageStack } from "@/components/shared/page-section";
import { Pagination } from "@/components/shared/pagination";
import { TableCard } from "@/components/shared/table-card";
import { formatCalendarDate, formatDate, formatEuroFromCents } from "@/lib/dates";
import { enumParam, intParam, type RawSearchParams } from "@/lib/search-params";
import { cn } from "@/lib/utils";
import { env } from "@/server/env";
import { requirePageContext } from "@/server/tenancy/context";
import {
  BankRowActions,
  BankUpload,
  BulkBookButton,
  UndoImportButton,
} from "@/modules/bank/components/bank-controls";
import { suggestionText } from "@/modules/bank/match";
import {
  getBankPage,
  type BankAccountState,
  type BankFilter,
  type BankRow,
} from "@/modules/bank/service";
import { canFinance } from "@/modules/finance/access";
import { FinanceHeader } from "@/modules/finance/components/finance-header";
import { formatSignedEuro } from "@/modules/finance/ledger-format";
import { financeTabCounts } from "@/modules/finance/overview";

export const metadata: Metadata = { title: "Bank" };

const FILTERS: { key: BankFilter; label: string }[] = [
  { key: "offen", label: "Zu prüfen" },
  { key: "gebucht", label: "Gebucht" },
  { key: "ignoriert", label: "Ignoriert" },
  { key: "alle", label: "Alle" },
];

/**
 * Bank (Etappe 9–10, Entwurf 3 „Cockpit“: Abgleich mit Kacheln und Prüfliste): Kontoauszug einlesen, Umsätze mit
 * Vorschlägen prüfen und ins Kassenbuch buchen, Kontostand laut Bank mit dem Kassenbuch vergleichen.
 */
export default async function BankPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const params = await searchParams;
  const ctx = await requirePageContext();
  if (!canFinance(ctx, "finance:read")) return <NoAccess what="die Finanzen" />;
  const filter =
    enumParam(params, "stand", ["offen", "gebucht", "ignoriert", "alle"] as const) ?? "offen";
  const [data, counts] = await Promise.all([
    getBankPage(ctx, { filter, page: intParam(params, "page", 1, 1, 10_000) }),
    financeTabCounts(ctx),
  ]);
  const href = (stand: BankFilter) =>
    stand === "offen" ? "/finanzen/bank" : `/finanzen/bank?stand=${stand}`;
  const open = data.counts.offen;

  return (
    <PageStack>
      <FinanceHeader
        description={
          !data.setup
            ? "Kontoauszug einlesen und abgleichen"
            : open > 0
              ? `${open === 1 ? "1 Umsatz" : `${open} Umsätze`} vom Kontoauszug zu prüfen`
              : "Kontoauszug einlesen und abgleichen – alles geprüft"
        }
        counts={counts}
      />
      {!data.setup ? (
        <EmptyState
          icon={<AREA_ICON.finanzen />}
          title="Erst das Kassenbuch einrichten"
          description="Kontoauszüge landen im Kassenbuch – richte es mit Girokonto und Anfangsbestand ein."
          action={
            <Button asChild>
              <Link href="/finanzen/kassenbuch">Zum Kassenbuch</Link>
            </Button>
          }
        />
      ) : (
        <>
          {data.accounts.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {data.accounts.map((account) => (
                <AccountCard key={account.id} account={account} />
              ))}
            </div>
          )}

          {data.canManage && data.accounts.length > 0 && (
            <BankUpload
              accounts={data.accounts.map((a) => ({ id: a.id, name: a.name }))}
              defaultAccountId={
                (data.accounts.find((a) => a.kind === "BANK") ?? data.accounts[0]!).id
              }
              maxMb={env.MAX_UPLOAD_MB}
            />
          )}

          {data.counts.alle > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <nav aria-label="Stand der Umsätze" className={SEGMENT_BAR}>
                {FILTERS.map((f) => (
                  <Link
                    key={f.key}
                    href={href(f.key)}
                    aria-current={filter === f.key ? "page" : undefined}
                    className={segmentItem(filter === f.key)}
                  >
                    {f.label} <span className="tabular-nums">{data.counts[f.key]}</span>
                  </Link>
                ))}
              </nav>
              {data.canManage && data.sureCount > 0 && (
                <BulkBookButton sureCount={data.sureCount} />
              )}
            </div>
          )}

          {data.counts.alle === 0 ? (
            <EmptyState
              icon={<AREA_ICON.finanzen />}
              title="Noch kein Kontoauszug"
              description="Lies oben den Auszug deines Vereinskontos ein. Danach schlägt VereinsFlow für jeden Umsatz vor, wohin er gehört – Beiträge erkennt es an Nummer, IBAN oder Namen."
            />
          ) : data.items.length === 0 ? (
            <EmptyState
              icon={<CircleCheckIcon />}
              title={filter === "offen" ? "Alles geprüft" : "Hier steht nichts"}
              description={
                filter === "offen"
                  ? "Alle eingelesenen Umsätze stehen im Kassenbuch oder sind ignoriert."
                  : "Wähle oben einen anderen Stand."
              }
            />
          ) : (
            <div className="grid gap-4">
              <TableCard>
                <Table>
                  <caption className="sr-only">Umsätze vom Kontoauszug</caption>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="hidden w-28 sm:table-cell">Tag</TableHead>
                      <TableHead>Umsatz</TableHead>
                      <TableHead className="hidden lg:table-cell">
                        {filter === "offen" ? "Vorschlag" : "Im Kassenbuch"}
                      </TableHead>
                      <TableHead className="text-right">Betrag</TableHead>
                      {data.canManage && (
                        <TableHead className="hidden w-40 sm:table-cell">
                          <span className="sr-only">Aktionen</span>
                        </TableHead>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.items.map((row) => (
                      <TransactionRow key={row.id} row={row} canManage={data.canManage} />
                    ))}
                  </TableBody>
                </Table>
              </TableCard>
              <Pagination
                basePath="/finanzen/bank"
                searchParams={params}
                page={data.page}
                pageCount={data.pageCount}
                total={data.total}
                pageSize={50}
                compact
              />
            </div>
          )}

          {data.imports.length > 0 && (
            <section aria-labelledby="eingelesene-auszuege" className="grid gap-2">
              <h2 id="eingelesene-auszuege" className="text-sm font-semibold">
                Eingelesene Kontoauszüge
              </h2>
              <ul className="grid gap-1 text-sm">
                {data.imports.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 wrap-anywhere">
                      <span className="font-medium">{item.fileName}</span>
                      <span className="text-muted-foreground">
                        {" "}
                        · {item.accountName}
                        {item.fromDate &&
                          ` · ${formatCalendarDate(item.fromDate)} bis ${formatCalendarDate(item.toDate!)}`}
                        {` · ${item.newCount} neu`}
                        {item.duplicateCount > 0 && `, ${item.duplicateCount} schon da`}
                        {` · eingelesen am ${formatDate(item.createdAt)}`}
                      </span>
                    </span>
                    {data.canManage && item.undoable && (
                      <UndoImportButton id={item.id} name={item.fileName} />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </PageStack>
  );
}

/** Abgleich je Konto: Kontostand laut Bank am Tag des letzten Auszugs gegen das Kassenbuch an diesem Tag. */
function AccountCard({ account }: { account: BankAccountState }) {
  const { bank } = account;
  const difference =
    bank && account.ledgerAtBankDateCents !== null
      ? bank.cents - account.ledgerAtBankDateCents
      : null;
  return (
    <section
      aria-label={`Abgleich ${account.name}`}
      className="grid content-start gap-1 rounded-xl border bg-card p-4 text-sm"
    >
      <h2 className="font-semibold">{account.name}</h2>
      {bank ? (
        <>
          <p className="flex justify-between gap-3">
            <span className="text-muted-foreground">
              Laut Bank am {formatCalendarDate(bank.date)}
            </span>
            <span className="font-medium tabular-nums">{formatEuroFromCents(bank.cents)}</span>
          </p>
          <p className="flex justify-between gap-3">
            <span className="text-muted-foreground">
              Kassenbuch am {formatCalendarDate(bank.date)}
            </span>
            <span className="tabular-nums">
              {formatEuroFromCents(account.ledgerAtBankDateCents ?? 0)}
            </span>
          </p>
          {difference === 0 ? (
            <p className="flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
              <CircleCheckIcon className="size-4" aria-hidden="true" /> Stimmt überein
            </p>
          ) : (
            <p className="font-medium text-amber-700 dark:text-amber-400">
              Unterschied {formatSignedEuro(difference ?? 0)}
              <span className="block font-normal text-muted-foreground">
                {account.openUntilBankDate > 0
                  ? `${account.openUntilBankDate === 1 ? "1 Umsatz" : `${account.openUntilBankDate} Umsätze`} bis dahin noch zu prüfen.`
                  : "Alles bis dahin geprüft – Anfangsbestand und Buchungen ohne Kontoauszug ansehen."}
              </span>
            </p>
          )}
        </>
      ) : (
        <p className="flex justify-between gap-3">
          <span className="text-muted-foreground">Kassenbuch heute</span>
          <span className="tabular-nums">{formatEuroFromCents(account.ledgerCents)}</span>
        </p>
      )}
    </section>
  );
}

function TransactionRow({ row, canManage }: { row: BankRow; canManage: boolean }) {
  const income = row.amountCents > 0;
  const label = `${formatCalendarDate(row.bookingDate)} ${formatSignedEuro(row.amountCents)}`;
  const suggestion = row.suggestion ? suggestionText(row.suggestion) : null;
  return (
    <TableRow className={cn(row.status === "IGNORED" && "text-muted-foreground")}>
      <TableCell className="hidden align-top tabular-nums sm:table-cell">
        {formatCalendarDate(row.bookingDate)}
        <span className="block text-xs text-muted-foreground">{row.account.name}</span>
      </TableCell>
      <TableCell className="align-top whitespace-normal">
        <span className="block text-sm text-muted-foreground tabular-nums sm:hidden">
          {formatCalendarDate(row.bookingDate)} · {row.account.name}
        </span>
        <span className="block font-medium wrap-anywhere text-foreground">
          {row.counterpartyName ?? row.bankText ?? "ohne Namen"}
        </span>
        {row.ibanMasked && (
          <span className="block text-xs text-muted-foreground tabular-nums">{row.ibanMasked}</span>
        )}
        {row.purpose && <span className="block text-sm wrap-anywhere">{row.purpose}</span>}
        {row.bankText && row.counterpartyName && (
          <span className="block text-xs text-muted-foreground">{row.bankText}</span>
        )}
        {row.returnReason && (
          <span className="block text-sm font-medium text-amber-700 dark:text-amber-400">
            Rückbuchung: {row.returnReason}
          </span>
        )}
        {/* Vorschlag bzw. Stand auf kleineren Bildschirmen hier. */}
        <span className="block lg:hidden">
          <RowState row={row} suggestion={suggestion} />
        </span>
        {/* Am Handy stehen die Knöpfe unter dem Umsatz (die Spalte daneben wäre zu schmal). */}
        {canManage && (
          <div className="mt-2 sm:hidden">
            <BankRowActions
              row={{ id: row.id, label, status: row.status, suggestion: row.suggestion }}
              align="start"
            />
          </div>
        )}
      </TableCell>
      <TableCell className="hidden align-top whitespace-normal lg:table-cell">
        <RowState row={row} suggestion={suggestion} />
      </TableCell>
      <TableCell className="text-right align-top font-semibold whitespace-nowrap tabular-nums">
        <span
          className={cn(
            income && row.status !== "IGNORED" && "text-emerald-700 dark:text-emerald-400",
          )}
        >
          {formatSignedEuro(row.amountCents)}
        </span>
      </TableCell>
      {canManage && (
        <TableCell className="hidden text-right align-top sm:table-cell">
          <BankRowActions
            row={{ id: row.id, label, status: row.status, suggestion: row.suggestion }}
          />
        </TableCell>
      )}
    </TableRow>
  );
}

function RowState({
  row,
  suggestion,
}: {
  row: BankRow;
  suggestion: { title: string; detail: string } | null;
}) {
  if (row.status === "BOOKED" && row.entry)
    return (
      <span className="block text-sm">
        <Link
          href={`/finanzen/kassenbuch?q=${encodeURIComponent(row.entry.label)}`}
          className="text-primary tabular-nums underline-offset-4 hover:underline"
        >
          Nr. {row.entry.label}
        </Link>
        <span className="block wrap-anywhere text-muted-foreground">{row.entry.description}</span>
      </span>
    );
  if (row.status === "IGNORED")
    return <span className="block text-sm">Ignoriert: {row.ignoredReason}</span>;
  if (!suggestion)
    return <span className="block text-sm text-muted-foreground">kein Vorschlag</span>;
  return (
    <span className="block text-sm">
      <span className="font-medium wrap-anywhere">
        {row.suggestion?.sure && (
          <CircleCheckIcon
            className="mr-1 inline size-3.5 align-[-2px] text-emerald-700 dark:text-emerald-400"
            aria-label="sicher"
          />
        )}
        {suggestion.title}
      </span>
      <span className="block text-muted-foreground">{suggestion.detail}</span>
    </span>
  );
}
