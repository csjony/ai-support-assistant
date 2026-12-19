// The only facts the assistant may use. "Northwind Drive" is a made-up product.
export const KNOWLEDGE_BASE = `
# Northwind Drive help center

## Plans
- Free: 15 GB storage, 1 device, community support.
- Plus: 200 GB, 5 devices, email support within 24 hours. 4 EUR a month or 40 EUR a year.
- Team: 2 TB shared, unlimited devices, admin console, support within 4 business hours. 9 EUR per user a month.

## Billing
- You can change plans at any time in Settings > Billing. Upgrades apply immediately and are prorated.
- Downgrades take effect at the end of the current billing period.
- Refunds: annual plans can be refunded in full within 14 days of purchase. Monthly plans aren't refunded.
- We accept major credit and debit cards and SEPA direct debit.

## Account and security
- Reset your password from the sign-in page with "Forgot password". The link expires after 30 minutes.
- Two-factor authentication: Settings > Security > Two-factor. Authenticator apps and security keys are supported.
- If you lose access to your 2FA device, use one of your backup codes, or contact support to verify your identity.
- Support will never ask for your password or a 2FA code.

## Syncing
- The desktop app syncs files in the Northwind folder. Files over 50 GB can't be synced.
- If sync is stuck, quit and reopen the app, then check Settings > Sync > Status for errors.
- Deleted files stay in Trash for 30 days (Free) or 180 days (Plus and Team).

## Sharing
- Share links can have a password and an expiry date (Plus and Team).
- Team admins can turn off public links for the whole team.

## Contacting a person
- Email support@northwind.example or use the in-app chat. Team plans can also book a call.
`.trim();
