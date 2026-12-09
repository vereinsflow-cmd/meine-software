import Link from "next/link";
import { Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Verweis auf den gemeinsamen Papierkorb (ADR-0027) im Kopf von Dokumenten, Veranstaltungen und Aufgaben. */
export function TrashLink() {
  return (
    <Button asChild variant="outline">
      <Link href="/papierkorb">
        <Trash2Icon /> Papierkorb
      </Link>
    </Button>
  );
}
