# Afia iReports Studio

Editing and moderation Studio for the iReports Sanity project. The schema
types here (`schemaTypes/`) are the source of truth and match
`../api/ireports.js`.

## Deployed Studio

Live at https://afia-ireports.sanity.studio (deployed 2026-12-19, appId in
`sanity.cli.ts`). Moderation = open an iReport, set Moderation status and
Published at, press Publish.

## Local commands

```bash
npm install     # once
npm run dev     # http://localhost:3333
npx sanity deploy   # republish after schema changes (needs a personal sanity login)
```

Note: deploying a Studio needs a person's Sanity login (`npx sanity login`);
API tokens cannot create or update Studio hostnames.

## Daily moderation

- Pending queue: search/filter `status` is `pending`, oldest first (the
  "Pending first" ordering is built in).
- Approve: set Status to `approved` and Published at to now, then
  **Publish**.
- Reject: set Status to `rejected`, then **Publish**.
- Reader reports: open "iReport report" documents, newest first.

Drafts are ignored by the app on purpose: if you edit a post, press
**Publish** or the change will not reach the timeline. Full runbook:
`../docs/ireport-moderation.md`.
