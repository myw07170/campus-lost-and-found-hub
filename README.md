# Campus Lost & Found Hub

Illini Finders · CS 409 Final Project · [Open the live app](https://campus-lost-and-found-fgwa.onrender.com/#/)

University of Illinois students can search for lost belongings, post items they’ve found, and arrange a handoff after verifying ownership. All starter data and accounts are fictional.

## Features

- **Browse found items and lost reports.** Search by keyword, category, building, and date. View results as a gallery, a list, or on a campus map.
- **Post a found item.** Add a photo, a location (building or map pin), and a public verification question. Ask about a detail the owner would know and keep the answer out of the photo and description.
- **Post a lost item.** This was added after the heuristic evaluation. Describe what you lost and where. A photo is optional. Anyone who picked it up can respond with **I found this**.
- **Claims and responses.** Claimants answer the finder’s question privately. Only the claimant and the finder can see that answer. Once the poster approves a claim or response, the two people can see each other’s email addresses and arrange a handoff. The poster then marks the item **Returned** or **Recovered**.
- **Live notifications.** The bell shows unread updates. Select a notification to open the exact claim or response in **My Activity**, where you can review it or see the decision. When the live connection returns, the app fetches missed updates and refreshes the unread count automatically.
- **Accounts.** Sign up, sign in, and sign out. Passwords are hashed, and sessions are stored on the server.
- **Responsive layout** for phones, tablets, and desktops.

## Tech stack

| Layer | Choice |
| --- | --- |
| Frontend | React 19, React Router 7 (hash routing), Vite 8, lucide-react icons |
| Backend | Node.js 24 with Express 5. The REST API is under `/api`. |
| Database | SQLite through Node's built-in `node:sqlite`. It needs no extra service. |
| Auth | Passwords are hashed with `scrypt` and a per-user salt. Sessions use a random 256-bit token in an `HttpOnly`, `SameSite=Lax` cookie. Only the token's SHA-256 hash is stored. Sign-in and sign-up attempts are rate limited. |
| Realtime | Server-sent events at `GET /api/events` |
| Tests | `node:test`, covering the domain model and API integration |

## Run locally

Use Node.js 24 (22.13 or newer also works). In Windows PowerShell, use `npm.cmd` if script execution is restricted.

```sh
npm ci
npm run dev        # http://localhost:3000 serves the API and the React app with hot reload
```

On first start, the database is created at `data/campus-lost-and-found.db` and filled with starter data. Other commands:

```sh
npm test           # model and API tests
npm run build      # production bundle in dist/
npm start          # production server. Set NODE_ENV=production and run the build first.
npm run seed       # reset the database to the starter data
```

### Demo accounts

Both use the password `illini-demo-2026`. You can also click their names in the sign-in dialog.

| Name | Email |
| --- | --- |
| Avery Chen | avery@example.test |
| Jordan Lee | jordan@example.test |

To try the notification flow, sign in as Avery in one browser and as Jordan in a private window. Have Jordan claim **Blue metal water bottle**. Open Avery’s bell and select Jordan’s notification to jump to the answer and review buttons. After Avery approves the claim, Jordan can open the decision from the bell to see Avery’s contact details.

## REST API

All bodies are JSON. Routes marked 🔒 need a signed-in session.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/auth/register` | Create an account (`name`, `email`, `password`) and sign in |
| POST | `/api/auth/login` | Sign in (`email`, `password`) |
| POST | `/api/auth/logout` | Sign out |
| GET | `/api/auth/me` | Current user, or `null` |
| GET | `/api/listings` | All found and lost posts |
| GET | `/api/listings/:id` | One post |
| POST | `/api/listings` 🔒 | Create a post (`kind`: `found` or `lost`) |
| PATCH | `/api/listings/:id` 🔒 | Owner only. Edit the post, or change `status` to `closed` or `returned`. |
| POST | `/api/listings/:id/claims` 🔒 | Claim a found item, or respond to a lost report |
| GET | `/api/claims` 🔒 | Claims you sent and claims on your posts |
| PATCH | `/api/claims/:id` 🔒 | Poster only. Set `status` to `approved` or `rejected`. |
| GET | `/api/notifications` 🔒 | Your latest notifications and unread count |
| POST | `/api/notifications/read` 🔒 | Mark notifications read (all, or the `ids` given) |
| GET | `/api/events` 🔒 | Server-sent event stream of live updates |
| GET | `/api/photos/:id` | Uploaded item photo |

The server checks permissions on every request. Only the poster can edit, close, or decide claims. A claim's answer is visible only to the claimant and the poster. Contact details are shared only after approval.

## Heuristic evaluation and changes

The in-class heuristic evaluation (Nov 17) produced two main findings:

1. **Visibility of system status.** Finders had to refresh the page to learn that someone claimed their item. **Change:** we added a notification bell with an unread badge, a toast message, and server-pushed live updates. Notifications link directly to the claim to review.
2. **Match with real-world needs (round two).** Students who lost something could only search and wait. **Change:** we added **lost reports**, with a Found/Lost switch on Browse, "I lost something" and "I found something" buttons, and an **I found this** response flow that notifies the owner.

## Deploy (Render)

The repository includes `render.yaml`. In Render, choose **New → Blueprint** and connect this repository. The free plan starts the service with `npm start`, and the database file is rebuilt from the starter data whenever the service restarts. To keep data across restarts, attach a persistent disk and set `DB_PATH` to a path on it.

## Assets

The campus schematic is drawn in the browser from building and street positions based on the [Illinois Facilities & Services campus map](https://docs.fs.illinois.edu/wp-content/uploads/2025/03/AP0001_M014-UI-Campus-Map-formerly-GIS_148.pdf). The nine starter photos in `src/assets/items/` come from a single contact sheet made with built-in ImageGen.
