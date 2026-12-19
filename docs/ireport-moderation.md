# iReports moderation runbook

Owner (decided 2026-12-19): Slaze / Iconia Global. iReports are stored in
an Iconia-owned Sanity project, not the station website CMS (`p9qytxax`
belongs to the station website developer). Consequence: iReports do not
appear on afiatv.net; moderation happens in our own project via Sanity
Vision, a deployed Studio, or the curl fallback below. Nothing in this
file may contain the token itself.

## One-time setup (own Sanity project)

1. Create the project: sanity.io/manage (signed in as
   `ugidentity@gmail.com` via Google), Create project, name it
   `Afia iReports`, dataset name `production`, Free plan. Note the
   Project ID from project settings (it looks like `abc123xyz0`).
2. Set dataset access to **Public** (project API settings), so timeline
   reads work. Pending posts stay private by status filter in our
   queries, not by dataset ACL.
3. Create the token: API > Tokens > Add API token, name
   `afia-ireports-server`, write access to dataset `production`
   (create/write/delete if granular). Copy it once.
4. Vercel env (project `afiatvapp`, Production): add
   `SANITY_PROJECT_ID` = your project ID and `SANITY_WRITE_TOKEN` = the
   token. Redeploy production afterwards (env changes need a redeploy).
5. Proof post: sign in at `https://afiatvapp.vercel.app/ireports.html`
   with a Stem account and file a test report with a photo. In Sanity
   Vision (manage > project > production dataset > Vision) run the
   pending query below: exactly one new `ireport` document should exist
   with `status: "pending"`, and the app should show it under My reports
   as Waiting for approval.
   - If submit fails with a generic save error, the dataset may require
     the schema types to exist. Deploy them with the Sanity CLI:
     `npx -y sanity@latest init` (attach the existing project and
     `production` dataset, blank template), paste the two types from
     `docs/ireport-sanity-schema.js` into the generated schema types,
     then `npx -y sanity@latest schema deploy`. Optionally
     `npx -y sanity@latest deploy` for a hosted Studio. Retry the proof.
6. Approve the proof (section below), confirm it appears at the top of
   the public timeline in the page and the Android app, then delete the
   test document in Sanity.

Until steps 3 and 4 are done, write actions return 503 `not_configured`
and the page says reports are opening soon. The public timeline reads
from `SANITY_PROJECT_ID` when set, else the station project (empty).

## Daily moderation

Open the project in sanity.io/manage > Vision (dataset `production`), or
the deployed Studio if you built one.

Pending queue (oldest first):

```
*[_type=="ireport" && status=="pending"] | order(createdAt asc)
```

- Approve: set `status` to `approved` and `publishedAt` to now, save.
  With the curl fallback (token in your own terminal only):

  ```bash
  curl -X POST "https://<PROJECT_ID>.api.sanity.io/v2021-06-07/data/mutate/production" \
    -H "Authorization: Bearer <PASTE_TOKEN_HERE>" \
    -H "Content-Type: application/json" \
    -d '{"mutations":[{"patch":{"id":"<DOCUMENT_ID>","set":{"status":"approved","publishedAt":"<NOW_AS_ISO_UTC>"}}}]}'
  ```

  It goes live in the timeline immediately (next page load).
- Reject: set `status` to `rejected`, save. It never appears publicly;
  the reporter sees "Rejected" under My reports.

Reader reports queue (newest first):

```
*[_type=="ireportReport"] | order(createdAt desc)
```

Open the reported post by its `targetId`, then approve (leave), reject
(hide), or delete the post as the newsroom decides. There is no automatic
hiding; a human decides. If you edited the post in Studio, press Publish:
our queries ignore drafts on purpose.

## Deletion requests

- In-app: signed-in users delete single pending posts, or every own post
  with "Delete all my iReports" (My reports tab). That covers their posts
  and photos while their sign-in is valid. The server also sweeps the
  caller's drafts on purge.
- Via the deletion page (account-level): find everything for the account
  in Vision and delete the documents and image assets:

```
*[_type=="ireport" && authorId=="<author key>"]
```

The author key is the Stem user id when present; otherwise a SHA-256 hash
of the account email (the server function derives it; ask whoever runs
the server, never guess from a raw email in Sanity, because raw emails
are not stored on posts).

## Token hygiene

- Never paste `SANITY_WRITE_TOKEN` into git, chat, the app, or this repo.
  The project ID is not secret (it appears in URLs); the token is.
- If it leaks: delete the token in Sanity, create a new one, update the
  Vercel variable, redeploy.
- The token only needs create/write/delete on this project's production
  dataset. Treat the Vercel project access list as production access.
