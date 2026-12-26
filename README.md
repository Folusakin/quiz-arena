# ⚡ Quiz Arena

Live multiplayer general-knowledge trivia for a group of friends. Everyone opens the same link
on their phone, picks a name and lands in a shared lobby. The host picks a mode and starts the game.

- **1v1 Duel:** players are paired at random for one match. Most correct answers wins; if two players tie, the faster total answer time wins.
- **Battle Royale:** everyone answers the same questions at once, with a live leaderboard. Eliminations are optional: a wrong answer knocks you out, unless everyone still in gets it wrong.
- **Tournament:** 5 rounds of 1v1 with new matchups every round (rematches are avoided where possible). The final group ranking is by wins, then points (correct answers), then speed.

Every question has a 30-second timer. The host also chooses the number of questions per match (3–20).
The bank holds 313 family-friendly Bible questions (155 Old Testament, 158 New Testament; classic King James wording for quotes). The host picks Whole Bible, Old Testament or New Testament in the lobby, and a room never repeats a question until every question in that set has been played.
maths, world history and technology). A game doesn't repeat a question until the bank runs out.

It's a static site (HTML, CSS and plain JavaScript modules) with no build step. Firebase Realtime
Database keeps everyone in sync. Players sign in anonymously behind the scenes, so nobody needs an account.

## Try it locally (no setup)

While `js/config.js` has no Firebase keys, the game runs in **local test mode**: each browser tab is
a separate player, synced through localStorage.

```bash
npm start            # serves on http://localhost:8080 (or: python3 -m http.server 8080)
```

Open http://localhost:8080 in one tab and create a room. Then open the invite link in two or three
more tabs of the **same browser** and join with different names. Local mode can't sync across
devices; for that, set up Firebase (below).

Run the rules tests with `npm test` (Node 18+).

## Set up Firebase (one time, about 10 minutes, free)

1. Go to https://console.firebase.google.com and **Add project** (you can turn off Google Analytics).
2. **Build → Realtime Database → Create database.** Pick a location and start in **locked mode**.
3. In the database's **Rules** tab, replace everything with the contents of `database.rules.json` and click **Publish**.
4. **Build → Authentication → Get started → Sign-in method → Anonymous → Enable.**
5. **Project settings** (gear icon) **→ General → Your apps →** the web icon `</>`. Register an app (no hosting needed).
   Copy the `firebaseConfig` values into `js/config.js`, and make sure `databaseURL` is filled in.
6. Run `npm start`. The "Local test mode" badge should disappear. Open the site on two devices on your network to try it.

The Firebase `apiKey` isn't a secret: it only identifies your project, and the security rules
protect the data. It's fine to commit it and serve it publicly.

The free Spark plan allows 100 simultaneous connections, which is plenty for a group of friends.

## Hosting (later)

Any static host works, because it's just files. For example:
- **Netlify:** drag the project folder onto https://app.netlify.com/drop.
- **GitHub Pages:** Settings → Pages → deploy from the `main` branch.
- **Firebase Hosting:** `npx firebase-tools init hosting`, then `deploy`.

If sign-in fails on the hosted site, add its domain under Firebase **Authentication → Settings → Authorized domains**.

## How it works

```
index.html, css/style.css
js/app.js           UI: home, lobby, questions, results (re-renders from the shared room state)
js/host.js          Game engine. It runs in the host's browser: timers, scoring, rounds.
js/logic.js         Pure rules: pairings, scoring, tie-breaks, rankings, eliminations (unit-tested)
js/questions.js     The question bank: [question, [correct, wrong, wrong, wrong], category]
js/backend/         firebase.js (real play) and local.js (multi-tab testing), with the same interface
database.rules.json Firebase security rules
```

- **Room state** lives at `rooms/<CODE>`: the players, the game status, the current question, the answers, stats and standings.
  Each phone subscribes to its room and redraws whenever the state changes.
- **The host runs the game.** Their browser starts each question, reveals it once everyone has answered or the
  30 seconds are up (plus a short grace period), and scores the round. If the host's connection drops,
  anyone in the room can press **Take over as host**, and the game carries on.
- **Fair timing:** answer times are measured against Firebase's server clock, so phones with wrong clocks aren't penalised.
  An unanswered question counts as the full 30 seconds towards your total time.
- **Answer keys** live under `secrets/<CODE>`, which only the current host can read. The security rules let
  each player write only their own answer, only once, and only while that question is open.
  (It's a game for friends, so a determined player could still dig the answers out of `js/questions.js`.)
- **Byes:** with an odd number of players in Duel or Tournament mode, one player gets a bye, which counts as a win.
  They still answer the questions for points. Byes rotate, so the same person doesn't get them every time.

## Adding questions

Add lines to `js/questions.js`, with the correct answer first. The options are shuffled at game time.
Then run `npm test`, which checks for duplicates and malformed entries.

## Look and artwork

The visual design comes from a mood board: burgundy and plum velvet, olive and moss green, amber tile,
gold and hot pink, animal prints, cowrie shells, carved afro combs and four-pointed sparkles.
The images are in `assets/img/`, and `js/art.js` maps each one to where it's used:

- **Home:** a collage (salon, combs, leopard stars, pink-hair eye, cowries).
- **Lobby:** the room code sits on a ticket over the leopard stars, and guests wait on the salon illustration.
- **Mode cards:** pop-art faces for 1v1, DJ hands for Battle Royale, the crowned girl for Tournament.
- **Question banners by category:** Science (swirl), Space (star-haired girl), Geography (gold croc),
  Nature (animal waves), Human body (pink-hair eye), Maths (combs), History (cowries), Technology (DJ).
- **Results:** the crowned girl for a win, the crying face for a loss, the salon for a bye. The champion card sits on the animal-waves print.
- **Player avatars:** each player gets a texture swatch (leopard, zebra, velvet, tile and so on).

Several illustrations are signed works by other artists, gathered from Pinterest. If you share the
site publicly, credit the artists or ask their permission, or replace those files (keep the same file
names and nothing else needs to change).

Fonts: Shrikhand and DM Sans (SIL Open Font License), self-hosted in `assets/fonts/`.

## Deploying updates

The site is served by GitHub Pages from `main` (https://folusakin.github.io/quiz-arena/); a push goes live in about a minute.
Browsers may keep old copies of files for up to 10 minutes, so after changing any CSS or JS, run
`npm run bump` before committing. It raises the `?v=` version tags in `index.html` (on the stylesheet
and in the import map), and phones then fetch the new files straight away. If you add a new JS module,
add it to the import map in `index.html` as well.
