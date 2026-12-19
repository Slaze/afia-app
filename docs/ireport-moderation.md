# iReports moderation runbook

Owners (decided 2026-12-19): Slaze provisions the write token, sets the
Vercel environment variable, coordinates the schema deployment, and makes
the test approval. The station developer adds the schema types to the
station Sanity project. Nothing in this file may contain the token itself.

## One-time setup

1. Station developer: add the two types from `docs/ireport-sanity-schema.js`
   to the Sanity schema for project `p9qytxax` and deploy the schema
   (`sanity schema deploy`, or the studio deploy flow the station uses).
2. Slaze: in Sanity (sanity.io/manage, project `p9qytxax`), go to
   API > Tokens, create a token named `afia-ireports-server` with write
   permission for dataset `production`. Copy it once; it is never shown in
   full again.
3. Slaze: in Vercel, project `afiatvapp`, Settings > Environment Variables,
   add `SANITY_WRITE_TOKEN` with that value for Production (Preview too if
   previews should accept posts). Redeploy production afterwards.
4. Proof test: sign in at `https://afiatvapp.vercel.app/ireports.html` with
   a Stem account, submit a test report with a photo. In Sanity Vision run
   the pending query below: exactly one new `ireport` document should be
   there with `status: "pending"`. Approve it (step below), then confirm it
   appears at the top of the public timeline in the app and page. Delete
   the test post afterwards if desired (set it to rejected, or delete the
   document).

Until steps 1 to 3 are done, `api/ireports.js` answers write actions with
503 `not_configured` and the page says reports are opening soon. The public
timeline works normally (empty until the first approval).

## Daily moderation

Open the station Sanity Studio (or Vision) on dataset `production`.

Pending queue (oldest first):

```
*[_type=="ireport" && status=="pending"] | order(createdAt asc)
```

- Approve: open the document, set Status to `approved`, set Published at
  to now, save. It goes live in the timeline immediately (next page load).
- Reject: set Status to `rejected`, save. It never appears publicly; the
  reporter sees "Rejected" under My reports.

Reader reports queue (newest first):

```
*[_type=="ireportReport"] | order(createdAt desc)
```

Open the reported post by its `targetId`, then approve (leave), reject
(hide), or delete the post as the newsroom decides. There is no automatic
hiding; a human decides.

## Deletion requests

- In-app: signed-in users delete single pending posts, or every own post
  with "Delete all my iReports" (My reports tab). That covers their posts
  and photos while their sign-in is valid.
- Via the deletion page (account-level): find everything for the account
  in Vision and delete the documents and image assets:

```
*[_type=="ireport" && authorId=="<author key>"]
```

The author key is the Stem user id when present; otherwise a SHA-256 hash
of the account email (the server function derives it; ask whoever runs the
server, never guess from a raw email in Sanity, because raw emails are not
stored on posts).

## Token hygiene

- Never paste `SANITY_WRITE_TOKEN` into git, chat, the app, or this repo.
- If it leaks: delete the token in Sanity, create a new one, update the
  Vercel variable, redeploy.
- The token can write to the whole dataset. Treat the Vercel project
  access list as production access.
