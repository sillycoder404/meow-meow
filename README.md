# Meow Meow

React, Express, MongoDB, and Socket.io chat application with JWT authentication, private and group conversations, presence, typing indicators, unread counts, paginated history, and rich media sharing.

**Live frontend:** https://meow-meow-delta-peach.vercel.app

## Setup

### Server

```bash
cd server
cp .env.example .env
npm install
npm run dev
```

Update `MONGO_URI` and `JWT_SECRET` in `server/.env`.

### Client

```bash
cd client
cp .env.example .env
npm install
npm run dev
```

Open `http://localhost:5173`.

## Test with Postman

1. Send `POST /api/auth/email/verification` with `email` and `purpose: "signup"`.
2. Enter the emailed code in `POST /api/auth/register` with `name`, `username`, `email`, `password`, and `code`.
3. Copy the returned token.
4. Send `GET /api/auth/me` with header `Authorization: Bearer YOUR_TOKEN`.

## Module 2 test

1. Use the JWT to send `GET /api/users`.
2. Send `POST /api/conversations` with a second user's `_id`.
3. Send `POST /api/messages` with `conversationId` and `text`.
4. Send `GET /api/messages/:conversationId?page=1&limit=20`.

## Module 3 test

1. Open the app in two separate browser tabs or devices. Each tab keeps its own login session.
2. Register and log in as two users.
3. Start a conversation between them.
4. Send a message from one window.
5. The message should appear in the other window without refreshing.
6. Refresh and confirm the message remains in history.

## MongoDB database

The local server uses:

```text
mongodb://127.0.0.1:27017/sapphire_chat_project
```

For MongoDB Atlas, replace `MONGO_URI` with the Atlas connection string.

## Local sample accounts

Run `cd server && npm run seed` to create fictional local sample accounts and the `Chai & Code` group. They use a shared local-only password (`LocalChat!2026` by default):

- `aarav.sharma@sample.local`
- `priya.iyer@sample.local`
- `rohan.mehta@sample.local`
- `kavya.rao@sample.local`

These are sample identities, not real people. You can also register your own account. Login sessions are stored per tab so you can test two users in separate tabs.

When Cloudinary credentials are absent, development image uploads are saved under `server/uploads/`. Production requires Cloudinary credentials.

## Module 4 test

1. Open the app as two users.
2. Confirm green online dots appear for connected users.
3. Type in one chat window and confirm `Typing...` appears in the other.
4. Send a message while the recipient chat is closed.
5. Confirm the unread badge appears, then disappears after opening the chat.

## Module 5 test

1. Click `Create group`.
2. Enter a group name and select at least two users.
3. Use the **Photo** button to share an image. Local uploads are stored under `server/uploads/`; add Cloudinary credentials to persist images in production.

## Profiles, shared nicknames, themes, and plans

- Click your profile at the top of the sidebar to edit your name, nickname, bio, and avatar URL. Avatar URLs must use HTTPS except for localhost during development.
- In a direct conversation, choose **Shared name** to give the other person a nickname for that chat. It is stored on the conversation and both participants see it; it does not change either account's profile name.
- Choose a **Chat mood** to tint one conversation on this device. Choose **Whole-site theme** in profile settings to change the full app background and glass-panel palette.
- Open a conversation and select **Plans & calendar** to suggest a date and time. Suggestions need the proposer and one other member to accept; in direct chats, both people must agree. Either person can decline, and the proposer can cancel.
- Confirmed plans appear in the shared calendar and upcoming reminders list. In-app reminders run while the app is open. Browser push reminders can arrive while it is closed after opting in; push delivery requires HTTPS (localhost is allowed) and VAPID keys.

To configure local push delivery, run `cd server && npm run generate-vapid`, then restart the server. The command writes keys into the ignored `server/.env` file and does not print the private key. Keep both keys secret. Set the same `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and a valid `VAPID_SUBJECT` (for example `mailto:you@example.com`) in the production backend environment. Users must allow browser notifications and opt in from the plans view.

Authentication uses bcrypt-hashed passwords and JWTs. Registration and login are rate-limited; use unique passwords and never share production credentials.

## Rich chat options

The message composer supports photos, PDF/Word/Excel/PowerPoint/text/CSV files (up to 15 MB), recorded voice notes (up to 2 minutes), one-time location snapshots, and polls with 2–6 options. Voice notes need microphone permission. Location is only read after the sender taps **Location** and approves the browser prompt; the resulting coordinates are shared in the conversation. Poll participants can change their vote. Any message can be pinned for everyone: right-click it on desktop or press and hold it for 0.8 seconds on a touch screen. Use **Full screen** in the chat header for an immersive view; press Escape or choose **Exit** to return.

Development file uploads are saved in `server/uploads/`. Configure Cloudinary for durable production file and photo storage. Voice messages are recorded in the browser; live audio/video calling is not included.

## Account and chat controls

- Open **Settings** at the bottom of the sidebar to view your account, submit a private report, manage blocked accounts and Spam, change your password, or log out.
- Click a friend’s avatar to open their profile actions: rename them for that chat, choose a chat mood, message, report, or block. Right-click the avatar and choose **View profile** for the same profile card.
- Changing your password revokes other active sessions. Your current browser session is refreshed automatically.
- Blocking hides the direct chat and prevents direct messages and plans between both accounts. Shared group chats are not removed.
- Moving a chat to **Spam** hides it from Chats without deleting its history; restore it from Settings at any time.
- The people list stays private until you open **Find people**. Use **+ Group** to create a group from accepted friends.

## Finding and adding friends

- Choose a username during registration; existing accounts can add one from **Profile & preferences**. Usernames are unique and searchable with names and public profile details.
- Open **Find people**, search, and send a friend request. The recipient must accept before a new direct chat or group membership can be created.
- Sign up with an email address (including Gmail) or a phone number. Email signup requires a one-time email code before account creation. Phone signup requires an SMS verification code, a password, and a unique username; the suggested username can be changed before submission. Phone login uses the verified number and password.
- Enter international phone numbers in E.164 format with `+` and the country calling code (for example `+14155550123`). SMS delivery depends on Twilio Verify coverage in the destination country. Phone lookup is optional and only matches an exact, verified number when its owner opts in.
- Configure `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_VERIFY_SERVICE_SID` on the server to send phone signup and verification codes. Keep these values private and never put them in the client environment. Email login uses email and password; email OTP is delivered through SMTP, not Google OAuth.
- For Gmail OTP delivery, set `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_SECURE=false`, `SMTP_USER` to the sending Gmail address, and `SMTP_PASS` to a Google App Password. Google App Passwords require 2-Step Verification; use an App Password rather than your normal Gmail password. `SMTP_FROM` is optional and defaults to `SMTP_USER`. Keep all SMTP credentials only in the server environment. Codes expire in 10 minutes and have a five-attempt limit. The login page's **Forgot username or password?** link sends a separate verified code for username recovery or password reset; resetting a password revokes existing sessions.
- To enable real OTP delivery, create a **Verify Service** in the Twilio Console, ensure SMS and the destination countries are enabled, then add its Service SID and your Account SID/Auth Token to `server/.env`. Restart the backend with `cd server && npm run dev`. Phone signup and **Settings → Account → Phone lookup** then send and verify codes through Twilio; trial accounts may only deliver to verified recipient numbers.
- A floating AI helper is present in the interface, but replies remain disabled until an AI provider and server-side key are configured.

## Deployment

### Render backend

1. Create a MongoDB Atlas cluster and database user. Set its network access so Render can connect; use a strong password and keep the URI private.
2. Push this project to a GitHub repository.
3. In Render, create a Blueprint from that repository. It will read the root `render.yaml` and deploy the `server` directory.
4. Set `MONGO_URI` to the Atlas URI for database `meowmeow`. Render generates `JWT_SECRET`.
   The free backend can spin down while idle, so its first request afterward may take longer.
5. Add Cloudinary credentials to enable production image uploads.
6. To enable email OTP and recovery in production, set `SMTP_USER` and `SMTP_PASS` in the Render environment; the blueprint defaults `SMTP_HOST`, `SMTP_PORT`, and `SMTP_SECURE` for Gmail. `SMTP_FROM` is optional and defaults to `SMTP_USER`. For Gmail, use a Google App Password; never add these credentials to the client or repository.
7. Generate a VAPID key pair locally with `cd server && npm run generate-vapid`. Add the public key, private key, and a valid `VAPID_SUBJECT` to the Render environment. Never commit or share the private key.
8. To enable phone verification, add `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_VERIFY_SERVICE_SID` to the Render environment.
9. After deploying the frontend, set `CLIENT_URL` to its exact HTTPS origin and redeploy the backend.
10. Check `https://YOUR-RENDER-SERVICE.onrender.com/health`; it should return `{"status":"ok"}`.

### Vercel frontend

1. Import the same GitHub repository in Vercel and set the project root to `client`.
2. Set `VITE_API_URL` to the Render HTTPS backend URL (no trailing slash).
3. Deploy. The included `client/vercel.json` supports React routes.
4. Set the deployed Vercel origin as the Render `CLIENT_URL`, then redeploy the backend.
