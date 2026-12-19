# Afia iReports Studio

Editing and moderation Studio for the iReports Sanity project. The schema
types here (`schemaTypes/`) are the source of truth and match
`../api/ireports.js`.

## First-time setup (after the Sanity project exists)

1. From this folder, scaffold the Studio files against your existing
   project (the CLI fills `package.json`, `sanity.config.js`, and
   `sanity.cli.js`; choose the blank template so it does not overwrite
   `schemaTypes/`):

   ```bash
   npx -y sanity@latest init --project <PROJECT_ID> --dataset production --output-path . --template clean
   npm install
   ```

2. In the generated `sanity.config.js`, point the schema at this folder:

   ```js
   import { schemaTypes } from "./schemaTypes";
   // ...
   schema: { types: schemaTypes },
   ```

3. Check it runs: `npm run dev`, open http://localhost:3333, confirm
   iReport and iReport report appear in the create menu.

4. Deploy the hosted Studio (any name unique to your project, e.g.
   `afia-ireports`):

   ```bash
   npx sanity deploy
   ```

   The CLI prints the Studio URL (`https://afia-ireports.sanity.studio`).
   Open it, and moderation is just editing `status` and `publishedAt`.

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
