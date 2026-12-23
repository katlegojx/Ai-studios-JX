# The Merchant — setup note

How to run this app on a fresh machine. No secret values are in this file.

## 1. Install

Use npm. The repo has a `package-lock.json` and no bun lock file.
`package.json` sets `"packageManager": "npm@11.19.1"` and needs Node 20 or
newer. No extra flags are needed.

```bash
npm ci          # clean install from package-lock.json
# or
npm install     # refresh dependencies
```

## 2. Typecheck and build

```bash
npx tsc --noEmit     # same as npm run lint
npm run build        # vite build, writes dist/
```

Both pass. The build prints one chunk-size warning only.

## 3. Run

```bash
npm run dev                    # one command for development, port 3000
PORT=3021 npm run dev          # pick another port
npm start                      # one command for production: builds nothing, serves dist/
```

`npm start` sets `NODE_ENV=production` and serves the files in `dist/`. Run
`npm run build` first. If `dist/index.html` is missing, `npm start` stops at
once and tells you to build. Use `npm run start:dev` for a dev server with the
same name style.

Open `http://localhost:<PORT>`. The sign-in screen has "Explore Demo Mode
(local)" for sample data with no Firebase.

## 4. Environment variables

| Name | Needed | What it does |
| --- | --- | --- |
| `GEMINI_API_KEY` | For AI features | Key for the 3 AI endpoints. Missing or left as `MY_GEMINI_API_KEY` makes them return 503. |
| `PORT` | No (default 3000) | Port for the Express server. |
| `NODE_ENV` | For production | `production` serves the built files in `dist/`. |
| `DISABLE_HMR` | No | `true` turns off Vite hot reload and file watch. |
| `APP_URL` | Not read | Only in `.env.example`. No code reads it. |

Put your values in a local `.env` file. `server.ts` loads it with `dotenv`.
Do not commit this file. `.env.example` holds placeholders only.

## 5. Firebase Auth

- The app signs in with Google. Enable the Google sign-in provider in
  Firebase Authentication.
- The browser client config is in the committed `firebase-applet-config.json`.
  It holds public web config values only. It is not a secret.
- The app uses the named Firestore database `ai-studio-d120ba99-4086-4061-94cf-a38604e282ce`,
  not `(default)`.
- `server.ts` uses the bootstrap owner email `katlegojosh@gmail.com`. That
  account gets the `owner` role. Change it in `server.ts` and
  `src/lib/constants.ts` if you use another owner.
- The server checks each API request: a valid ID token, a verified email, and
  a role in `stores/sediba-spar-express/profiles/{uid}`. No profile means 403.

## 6. Firestore

- Deploy the rules in `firestore.rules`. The default is deny-all, and every
  rule needs a signed-in user with a verified email.
- The app stores data under `/stores/sediba-spar-express/*` (15 entity types).
  It also uses `/invite_codes/{code}` and `/users/{uid}/preferences`.
- The first owner profile and any invite codes must exist before other users
  can sign in. Use the Team screen or the Firebase console.

## 7. Server service account

`server.ts` calls `initializeApp({ projectId })` with no key file. It needs
Application Default Credentials (ADC) to call `verifyIdToken` and read
profiles.

```bash
gcloud auth application-default login     # local machine
# or set GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json
```

On a server, use a service account with the `Firebase Authentication Admin`
role and read access to the store profiles.

The app folder has no file for this key. Keep the key outside the repo.

## 8. Known points

- Demo Mode needs no keys and no Firebase.
- Real data needs a live Firebase project. That was not tested here.
- The dev server rewrites the committed `dev-dist/sw.js`. Run
  `git checkout -- dev-dist/sw.js` after a dev session if you do not want that
  change.
- The app is one page. The 8 screens are Today, Stock, Add, Planogram, Report,
  Progress, Team and Settings.
