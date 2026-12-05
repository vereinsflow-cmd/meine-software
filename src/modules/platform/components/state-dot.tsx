import { cn } from "@/lib/utils";
import type { StateTone } from "../display";

/** Farben wie bei den Punkten der Mitgliederliste (member-avatar.tsx): Grün gut, Blau unterwegs, Bernstein zu tun, Grau aus. */
const TONE: Record<StateTone, string> = {
  green: "bg-emerald-500",
  blue: "bg-blue-500 dark:bg-blue-400",
  amber: "bg-amber-500",
  grey: "bg-slate-400 dark:bg-slate-500",
};

/**
 * Punkt vor dem Stand eines Vereins. Er steht im Text (nicht daneben) – so bleibt er bei mehrzeiligen Sätzen auf der ersten
 * Zeile. Nur Orientierung: Das Wort daneben sagt es immer auch, für Screenreader ist der Punkt ausgeblendet.
 */
export function StateDot({ tone, className }: { tone: StateTone; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block size-2 rounded-full align-[0.0625rem]", TONE[tone], className)}
    />
  );
}
