# ⚡ Bible Quiz Arena

Live multiplayer Bible trivia for families and friends. Everyone opens the same link
on their phone, picks a name and lands in a shared lobby. The host picks a mode and starts the game.

- **1v1 Duel:** players are paired at random for one match. Most correct answers wins; if two players tie, the faster total answer time wins.
- **Battle Royale:** everyone answers the same questions at once, with a live leaderboard. Eliminations are optional: a wrong answer knocks you out, unless everyone still in gets it wrong.
- **Groups:** up to 3 teams, one phone per team (name the phone after the team). Teams huddle and agree on each answer within a 10-second timer.
- **Tournament:** 5 rounds of 1v1 with new matchups every round (rematches are avoided where possible). The final group ranking is by wins, then points (correct answers), then speed.

Questions have a 30-second timer (10 seconds in Groups). The host also chooses the number of questions per match (3–20).

The bank holds 475 family-friendly Bible questions: stories, people, places, miracles, parables, verses
and books of the Bible, with nothing that depends on a particular church's teaching. Quotes use the
classic King James wording. In the lobby the host picks:

- **Questions from:** Whole Bible, Old Testament (239) or New Testament (236).
- **Difficulty:** Mixed, Easy (145, great for kids), Medium (188) or Hard (142, for Bible buffs).

A room never repeats a question until every question in the chosen set has been played, even across
several games; the lobby shows how many are still unplayed. Questions live in `js/questions/`.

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

The colours keep the original palette (burgundy and plum velvet, olive, amber, gold, teal and hot pink).
The pictures are real animal photographs from Wikimedia Commons, all freely licensed (see `CREDITS.md`
and the in-app Photo credits page). Each one is resized to the web, cropped and given the same light warm
grade, and they're shown in one consistent set of frames: gold-rimmed arches, round medallions and
full-bleed banners. They live in `assets/photos/`, and `js/art.js` maps each one to where it's used:

- **Home:** three arches: lambs, a lion and a camel.
- **Lobby:** the room code ticket sits over a lion on a rock; guests wait with a young donkey.
- **Mode cards:** lion (1v1), humpback whale (Battle Royale), zebras two by two (Groups), eagle (Tournament).
- **Question banners by category:** Stories (zebras), People (lion), Places (camel), Miracles (whale),
  Parables (lambs), Verses (dove), Books (eagle).
- **Results:** a lion for a win, a baby goat for a wrong answer or a loss, two zebras for a draw.
- **Player avatars:** each player gets an animal portrait (lion, sheep, goat, camel, eagle, donkey, zebra, dove).

If you add or swap a photo, add its author and licence to `CREDITS.md` and `credits.html`.

## Deploying updates

The site is served by GitHub Pages from `main` (https://folusakin.github.io/quiz-arena/); a push goes live in about a minute.
Browsers may keep old copies of files for up to 10 minutes, so after changing any CSS or JS, run
`npm run bump` before committing. It raises the `?v=` version tags in `index.html` (on the stylesheet
and in the import map), and phones then fetch the new files straight away. If you add a new JS module,
add it to the import map in `index.html` as well.
