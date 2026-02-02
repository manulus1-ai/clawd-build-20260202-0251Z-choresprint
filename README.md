# ChoreSprint

Arcade-style 10-minute chore sprints with a scoreboard and confetti.

- Start a sprint (5/10/15 min)
- Tap chores to mark them done + attribute points to a player
- Share a **sprint pack** link (no backend) using the Web Share API or clipboard
- Weekly totals (local-only)

## Live
GitHub Pages is deployed from `/frontend` via Actions.

## Run locally

### Frontend
```bash
cd frontend
npm install
npm start
```
Then open: http://localhost:4200

### Build
```bash
cd frontend
npm run build
```

## Notes
- This repo intentionally ships **frontend-only** (GitHub Pages constraint). The “shared sprint” is handled via an encoded share link; there is no real-time sync.
