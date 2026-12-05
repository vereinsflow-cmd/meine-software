import type { ReactNode } from "react";
import Link from "next/link";

/**
 * Name eines Mitglieds in den Finanzseiten – als Link zur Mitgliederseite nur, wenn man sie auch öffnen darf
 * (`linked`: Mitglieder vereinsweit ansehen). Sonst steht derselbe Text ohne Link da: Der Kassenprüfer sieht, wer zahlt,
 * landet aber nicht auf einer Seite ohne Zugriff. Mit `href` (z. B. die Familie in den Finanzen) ist es immer ein Link.
 */
export function MemberLink({
  memberId,
  linked,
  href,
  className,
  children,
}: {
  memberId: string;
  /** In der Seite: `scopeOf(ctx, "members:read") === "CLUB"`. */
  linked: boolean;
  /** Anderes Ziel innerhalb der Finanzen – hat Vorrang und braucht kein Mitglieder-Recht. */
  href?: string | null;
  className?: string;
  children: ReactNode;
}) {
  if (href) {
    return (
      <Link href={href} className={className}>
        {children}
      </Link>
    );
  }
  if (!linked) return <span className={className}>{children}</span>;
  return (
    <Link href={`/mitglieder/${memberId}`} className={className}>
      {children}
    </Link>
  );
}
