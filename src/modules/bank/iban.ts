import { hmacSha256 } from "@/server/security/secret-box";

/**
 * IBAN zum Wiedererkennen (Kontoauszug, Mandate): HMAC-SHA256 mit Schlüssel aus `APP_SECRET`, je Verein verschieden – die
 * IBAN selbst steht so nie im Klartext in der Datenbank.
 */
export const hashIban = (clubId: string, iban: string) => hmacSha256(`bank-iban:${clubId}:${iban}`);
