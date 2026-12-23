# Food Diary deployment

This branch uses a dedicated Supabase project. Only the Edge Function accesses the tables and private bucket. The existing tier list and tournament data stay in the browser.

1. Apply `migrations/202612230001_food_diary.sql` once to a fresh project. The migration expects the pgcrypto extension in the extensions schema.
2. The first login call initializes the private Storage buckets. The photo bucket is `wicked-diary-v1` and only accepts JPEG files up to 3 MB. The `wicked-server-keys-v1` bucket stores a single server-generated PIN pepper. Keep both private with no external access policies. Never delete or replace the pepper, which is needed to verify PINs. Never put server secrets into the frontend.
3. Deploy the food-diary Edge Function with JWT verification disabled. It authenticates its own opaque, expiring sessions. The config file sets this option when using the CLI. The allowed web origin is https://xhslgit.github.io.
4. Set the public endpoint in diary.js to the project's HTTPS function URL (https://PROJECT_REF.supabase.co/functions/v1/food-diary). No API key is required in the client.
5. Verify registration, wrong PIN rejection, sign-in on a second browser, upload, list, deletion, isolation between two accounts, and logout against the deployed project before publishing the branch.

## Limits

Four-digit PINs are a convenience for a casual food diary. Users should avoid sensitive photos and PIN reuse. Registration requires no email. There is no account recovery. Five incorrect attempts lock the username for 15 minutes. Registrations are capped at 30 per hour across this project. Session tokens stay in page memory and expire after seven days. Refreshing the page requires signing in again. Already issued private image links expire after 30 minutes.

Users can save up to 500 photos per profile subject to overall project quotas. Images are rasterized to JPEG with a maximum long edge of 1600 pixels before upload. Check free storage, bandwidth and function quotas during use. The project owner can access the data. If the app attracts abusive traffic, add external rate limiting before expanding its audience.
