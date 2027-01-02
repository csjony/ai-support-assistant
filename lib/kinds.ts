/** What the redactor looks for. Each becomes a placeholder such as [email]. */
export const KINDS = ["email", "iban", "card", "phone"] as const;
export type Kind = (typeof KINDS)[number];
