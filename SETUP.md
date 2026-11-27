# Setting up Kobo

Kobo is hosted on GitHub Pages only. Google is used for sign-in and for Drive storage, and nothing else. There is no server, no Vercel and no database.

## 1. Publish on GitHub Pages

1. Push this repository to GitHub as `kobo` (public).
2. In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Every push to `main` builds, tests and publishes to `https://<your-user>.github.io/kobo/` ([.github/workflows/deploy.yml](.github/workflows/deploy.yml)). The repository name becomes the path automatically.

That is enough to use Kobo on one device. Everything below is only for syncing to your Drive.

## 2. Google Cloud (one time, free)

Kobo needs its own OAuth client. Giving it one of its own — rather than reusing another app's — means its `drive.file` permission covers only the files Kobo itself made.

1. Go to https://console.cloud.google.com/ and create a project, e.g. "Kobo".
2. **APIs & Services → Library**: enable the **Google Drive API**.
3. **Google Auth Platform → Branding** (the consent screen): app name *Kobo*, your support email, the app's address `https://<your-user>.github.io/kobo/`, privacy policy `https://<your-user>.github.io/kobo/privacy.html`. Audience: **External**.
4. **Data access → Add scopes**: `openid`, `email`, `profile`, and `https://www.googleapis.com/auth/drive.file` (non-sensitive).
5. **Clients → Create client → Web application**:
   - Authorised JavaScript origins: `https://<your-user>.github.io` and, for development, `http://localhost:5173`.
   - No redirect URIs are needed (Kobo uses Google's pop-up token flow).
   - Copy the **Client ID**. It is public by design; there is no client secret to keep.
6. In the GitHub repository: **Settings → Secrets and variables → Actions → Variables → New repository variable**: `VITE_GOOGLE_CLIENT_ID` = the client ID. Re-run the deploy workflow.
   (Or leave it out and paste the client ID in Kobo under **Settings → Google Drive**; it's then kept on that device only.)

For local development, put it in `.env.local`:

```bash
cp .env.example .env.local   # then fill in VITE_GOOGLE_CLIENT_ID
```

## 3. Going public: Google verification

While the app is in **Testing**, only the test users you add (up to 100) can sign in, and Google shows them a warning screen. Add your own account as a test user and that is enough for one person.

To open Kobo to anyone: `drive.file` is a non-sensitive scope, so publishing needs only brand verification (name, logo, homepage, privacy policy) — usually a few days, and free.

## 4. AI (optional)

Receipt reading, making sense of a typed line, and the monthly write-up use **your own** Gemini key:

1. Get a free key at https://aistudio.google.com/apikey.
2. Paste it into Kobo under **Settings → AI**.

Calls go from your device straight to Google. The key is kept on the device and in your Drive folder, never anywhere else. Google's free tier may use what you send to improve its products, so don't photograph anything you wouldn't show Google.

## 5. Bringing your money across from Selah

1. In Selah: **Budget → Settings → Money backup → Save backup**. That writes one JSON file with every entry, budget, savings place, loan and repayment, plus your currency, rates and categories.
2. In Kobo: **Import → Backup file**, pick it, check what it says it will bring, and import.
3. Check a month you remember well before deleting anything in Selah.

Entries keep their original ids, so importing the same file twice updates the same records instead of making a second copy. Times recorded in Selah are read back in Lagos time, which is how they were stored.

## 6. A bank statement

**Import → Bank statement**, pick a CSV your bank exported. Kobo reads the header and guesses which column is the date, the description and the amount (or the debit and credit pair); correct the guess once and it's remembered for that bank. Rows that look like entries you already have are flagged and left out unless you say otherwise.
