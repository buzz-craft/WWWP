# Splash! — 3D Water Polo 🤽

A playable 3D water polo game built for iPhone. Runs in Safari with touch
controls, installs to the home screen as a full-screen app, and works offline.
No build step, no dependencies to install — Three.js is vendored.

## Play it on your iPhone

1. Host the folder over HTTPS (see below) and open the URL in Safari.
2. Rotate to **landscape**.
3. Optional but recommended: tap **Share → Add to Home Screen** — the game
   then launches full screen like a native app and works offline.

The quickest way to host it is GitHub Pages (Settings → Pages → deploy from
branch), or from a laptop on the same Wi-Fi:

```bash
python3 -m http.server 8000
# then open http://<your-laptop-ip>:8000 on the phone
```

(Audio and the service worker need HTTPS or localhost; the game itself runs
either way. It also plays fine on desktop for development.)

## How to play

You (white caps) face the CPU (blue caps), **7-a-side over four quarters**
with a **30-second shot clock**, like the real sport. Each quarter opens
with a genuine water-polo **sprint** — race to the loose ball at centre
pool — and after a goal the conceding team restarts with the ball from
centre. Carrying the ball slows you down, holding it under pressure gets
it stripped, and passes thrown through defenders get a hand on them.

| Control | Action |
| --- | --- |
| **Left thumb** (anywhere on the left half) | Virtual stick — swim |
| **PASS** | Pass to the best-placed teammate |
| **SHOOT** (hold) | Charge the shot, release to fire; steer the aim with the stick |
| **SWITCH** (PASS without the ball) | Take control of the teammate nearest the ball |
| **LUNGE** (SHOOT without the ball) | Burst toward the ball / attempt a steal |

You always control your team's ball carrier on offence. Goalkeepers react
like humans — they freeze for a beat, then dive at where they read the shot
going — so shots straight at the keeper get saved, long-range shots give
them time to get across, and goals come the real way: work the ball close
and beat the keeper cross-cage. The CPU runs a 3-3 umbrella attack with a
hole set at 2 metres, presses your carrier, and shoots away from your
keeper's lean.

Desktop testing: WASD/arrows to swim, Space to shoot (hold to charge),
Shift or X to pass/switch.

## Tech

- Plain ES modules + [Three.js r166](vendor/three.module.min.js) (vendored, MIT).
- Animated water shader, splash particles, WebAudio whistle/splash effects.
- Player/ball physics, ballistic passes and shots, goalie shot prediction,
  formation + marking AI — all in [`js/main.js`](js/main.js).
- PWA: `manifest.webmanifest` + `sw.js` cache for offline play.

No trackers, no network calls at runtime.
