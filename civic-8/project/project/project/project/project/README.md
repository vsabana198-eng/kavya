# CivicLadder

**Speak. Track. Escalate.** A voice-first civic complaint platform for Chennai, in **English and Tamil**.

Built by Team **Zaynix** for the Scaler × Flow *Build for Bharat* hackathon, Round 2.
Theme: **Public infrastructure and civic services**.

- **Live demo:** https://civicladder.onrender.com  *(free hosting: the first load can take up to a minute, and demo data resets on restart)*
- **Demo video:** https://youtu.be/5k_CIdSEviU?si=65rLypwrMyRd7Ao3
---

## The problem

Residents who see a pothole, an uncollected garbage pile or a dead streetlight rarely get it fixed.
Filing a complaint means using an English-heavy form, and nothing happens when the complaint is ignored.
Daily-wage workers, drivers, shopkeepers and elderly residents are hit hardest, because they prefer Tamil and have little time or typing comfort.

## The solution

The user **speaks** a complaint in Tamil or English. CivicLadder:

1. Turns the speech into a **structured complaint** (category, location, severity).
2. Lets the user **confirm or correct** it.
3. Registers it with a **unique complaint ID** (CL-1001, CL-1002, ...).
4. Sets a **resolution deadline** and tracks it.
5. **Automatically escalates** overdue complaints up a four-level officer ladder.
6. Answers **"what is the status of my complaint?" by voice**.

Categories: **Pothole**, **Garbage accumulation**, **Non-functioning streetlight**.

No login, no paid API, no API keys, and no real government integration. The officer hierarchy is **simulated**.

---

## Run it (pick any one)

### Option 1: Live link
Open the live demo link above in **Chrome or Edge** and allow the microphone.

### Option 2: Docker (one command)

```bash
git clone https://github.com/kavyaselvakumar2007-bit/civicladder.git
cd civicladder
docker compose up --build
```

Open **http://localhost:3000**. No API keys are needed. The database is saved in `./data`.

### Option 3: Node.js (no Docker)

Requires **Node.js 20 or newer**.

```bash
git clone https://github.com/kavyaselvakumar2007-bit/civicladder.git
cd civicladder
npm install
npm run dev
```

Open **http://localhost:3000** in Chrome.

Production mode (Linux and macOS):

```bash
npm run build
npm start
```

On **Windows**, use `npm run dev`, or in PowerShell:

```powershell
npm run build
$env:NODE_ENV="production"; node server/index.js
```

### Configuration

Everything has a default, so nothing is required. See `.env.example`:

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Port the app listens on |
| `DB_PATH` | `./data/civicladder.db` | Where the SQLite file is stored |
| `VITE_API_BASE` | *(empty)* | Only if the frontend is hosted separately from the server |

---

## Browser and microphone

- Voice uses the browser's built-in Web Speech API, so you need **Chrome or Edge**, an internet connection, and microphone permission.
- Open the app at `localhost` or an `https://` address, because browsers block the microphone on plain `http` addresses elsewhere.
- **Tamil voice replies** need a Tamil voice on the device. If there is none, the app shows a notice and displays the reply as text. Speaking and typing in Tamil still work.
- If the microphone is unavailable, use **"Type instead"**. It runs the same pipeline.

---

## Demo script (about 3 minutes)

**English**

1. Tap the large microphone and say: *"There is a large pothole on Anna Nagar 5th Street in Chennai."*
2. The confirm card shows **Pothole · Anna Nagar 5th Street · Chennai · High**. Correct anything, then press **Confirm and register**.
3. The app shows and speaks the complaint ID, with the deadline and the **Officer Ladder**.
4. Open **Demo controls** and press **+1 day**. The complaint escalates from Level 1 (Junction Engineer) to Level 2 (Assistant Engineer), with a logged timestamp. **+7 days** walks it up to Level 4 (Zonal Officer).
5. Tap the microphone and say: *"What is the status of my complaint?"* The app answers by voice and on screen.

**Tamil**

1. Tap **தமிழ்**.
2. Say: *"அண்ணா நகர் 5வது தெருவில் பெரிய குழி இருக்கிறது."*
3. Register, then ask: *"என் புகாரின் நிலை என்ன?"*

**Other phrases to try**

- *"Garbage near Adyar bus stop"*
- *"Streetlight not working in T Nagar"*
- *"அடையாறு பேருந்து நிறுத்தத்தில் குப்பை அள்ளவில்லை"*
- *"டி நகரில் தெரு விளக்கு இயங்கவில்லை"*

---

## How escalation works (simulated)

Each complaint starts at Level 1 and has a deadline per level that depends on severity:

| Severity | Time allowed per level |
|---|---|
| High | 24 hours |
| Medium | 48 hours |
| Low | 72 hours |

When the deadline passes, the complaint moves up one level and the move is logged:

**L1 Junction Engineer → L2 Assistant Engineer → L3 Executive Engineer → L4 Zonal Officer**

A **simulated clock** drives this, so the demo does not need real waiting. The **Demo controls** drawer can add 1, 3 or 7 days, mark a complaint as resolved, or reset the clock.
The clock is **global**, so on a shared deployment it affects every visitor.
These durations and officer roles are **assumed sample values** and are not connected to any real government system.

---

## Architecture

```
Microphone → Web Speech API → transcript (+ alternative guesses)
          → POST /api/interpret → rule-based extractor → draft complaint
          → user confirms → POST /api/complaints → SQLite → complaint ID
Status question → POST /api/interpret → status + spoken reply → speech synthesis
Escalation engine → checks deadlines on every read and every 30 s (simulated clock)
```

| Part | Technology |
|---|---|
| Frontend | React, Vite, Tailwind |
| Backend | Node.js, Express (serves the API and the built frontend on one port) |
| Database | SQLite via `sql.js` (WebAssembly, no native modules), saved to `DB_PATH` |
| Voice | Browser Web Speech API (recognition and synthesis) |
| Understanding | Rule-based extraction with per-language rule packs, no AI API |

**Built for two languages**

- Every request carries `lang` (`en` or `ta`).
- The database stores category **codes** (`POTHOLE`, `GARBAGE`, `STREETLIGHT`), the original spoken text, its language, and an **English summary for officers**.
- All screen text lives in `src/i18n/en.json` and `src/i18n/ta.json`. All spoken server replies live in `server/messages.js`.
- Extraction uses `server/nlp/packs/en.js` and `ta.js`. Adding a language means adding files, not changing logic.
- The speech layer is one module, `src/voice/voiceAdapter.js`.

**Handling speech mistakes**

- The app collects several recognition guesses and keeps the best one.
- Mishearings such as "part hole" are matched to *pothole*, with fuzzy matching.
- The user always confirms or edits the result before registering.

### API

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/interpret` | Understand a spoken or typed sentence (file a complaint or ask for status) |
| POST | `/api/complaints` | Register a complaint and return its ID |
| GET | `/api/complaints/:id` | Complaint, escalation history and ladder |
| GET | `/api/complaints?ids=` | Several complaints (the "My complaints" list) |
| POST | `/api/complaints/:id/resolve` | Mark a complaint resolved (demo) |
| POST | `/api/demo/advance` | Move the simulated clock forward |
| POST | `/api/demo/reset` | Reset the simulated clock |
| GET | `/api/clock` | Current simulated time |
| GET | `/api/health` | Server and database check |

### Project structure

```
server/            Express API, database, escalation engine, messages
server/nlp/        Extraction engine and language packs (en, ta)
src/               React app, components, i18n files, voice adapter
scripts/           Smoke test and extractor tests
Dockerfile         Two-stage build (Vite build, then Express)
docker-compose.yml One-command start on port 3000
```

---

## Tests

With the app running (`npm run dev`), in a second terminal:

```bash
npm run test:nlp   # extractor tests, English and Tamil
npm run smoke      # end-to-end API test
```

The smoke test registers complaints, checks that IDs are unique and sequential, asks for status, escalates to Level 4, resolves, and checks the Tamil flow.
To test another address, set `BASE_URL`, for example `BASE_URL=https://your-link npm run smoke`.

---

## Dependencies, costs and fallbacks

| Dependency | Cost | If it is missing |
|---|---|---|
| Browser speech recognition | Free, built into Chrome and Edge | Use "Type instead" |
| Tamil voice for replies | Free, may need installing | Replies are shown as text |
| Hosting | Free tier is enough for the demo | Run it with Docker or Node anywhere |
| External AI or paid APIs | **None** | Not applicable |

## Limitations

- Hackathon prototype: no login, no SMS or notifications, and no real government integration.
- Speech recognition quality depends on the browser, the microphone and the accent. Tamil accuracy has had limited real-world testing.
- Extraction is keyword-based. Unusual phrasing may need a correction on the confirm card, which is by design.
- The Tamil area list covers about 40 Chennai localities. Other places fall back to the words before "தெரு" or "சாலை", or can be typed.
- On free hosting, storage is temporary, so complaints reset when the server restarts.
- Static hosts such as Netlify or GitHub Pages cannot run the backend. Use a host that runs Node or Docker.

## Launch plan (next steps)

1. Pilot with one Chennai zone and its real complaint categories.
2. Replace the simulated officer ladder with the corporation's real escalation rules and contacts.
3. Move the database to a hosted one, and add SMS and WhatsApp status updates.
4. Add more Tamil localities, more categories and more Indian languages through the same language-pack design.

---

Team **Zaynix** · Built for Scaler × Flow *Build for Bharat*
