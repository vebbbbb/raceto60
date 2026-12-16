# Banger of the day

One song a day. Everyone rates it 1–10. No accounts.

## One-time setup (about 5 minutes)

1. Go to https://console.firebase.google.com and **Add project** (Analytics can be off).
2. **Build > Authentication > Get started > Sign-in method > Anonymous > Enable.**
   (This silently gives each browser an id so everyone gets one vote. Nobody sees a login.)
3. **Build > Firestore Database > Create database** (production mode, any region).
   Open the **Rules** tab, paste the contents of `firestore.rules`, and **Publish**.
4. **Project settings (gear) > Your apps > Web (`</>`)**, register an app, and copy the `firebaseConfig` object.
   Paste it into `config.js` as `window.FIREBASE_CONFIG = { ... };` and commit.
5. In **Authentication > Settings > Authorized domains**, add `<your-github-name>.github.io`.
6. Turn on GitHub Pages: repo **Settings > Pages > Deploy from a branch > main / (root)**.
   The page will be at `https://<your-github-name>.github.io/<repo>/banger/`.

## Daily use

Open the page, drop today's song (title, artist, optional link), and share the link. Everyone taps a score.
Past days and the hall of fame are below.
