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

- Anyone can add songs to the **Request box** (title, artist, optional Spotify track link).
- Each morning the first person in clicks **Spin a random song**: a random request from the queue becomes today's song.
- Cooldown: whoever requested the most recent song sits out the next spin (matched by browser and by name).
- Once spun, today's song is locked (the Firestore rules forbid edits). Everyone rates it 1-10.
- **Play in Spotify** opens the track in the Spotify app; tracks with a Spotify link also get Spotify's player on the page.
  Browsers don't allow true autoplay, so starting playback takes one click.

If you change `firestore.rules`, paste it into Firebase > Firestore > Rules and click Publish.
