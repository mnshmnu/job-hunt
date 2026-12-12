# Local Resumes Folder

Place your and your wife's resumes (`.pdf`, `.md`, or `.txt`) in this folder, and copy `profiles.meta.example.json` to `profiles.meta.json`.

Then run:

```bash
npm run sync-resumes
```

Only profiles whose resume file or `profiles.meta.json` changed (tracked by SHA-256 hash) are re-parsed and synced to Cloudflare D1.
Note: `resumes/*.pdf`, `profiles.meta.json`, and `parsed.*.json` are git-ignored so personal details stay local.
