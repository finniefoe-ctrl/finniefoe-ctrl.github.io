# Noodle Brawl

A 2D online multiplayer platform fighter (Smash-style) starring sentient, physics-based noodles.
Node.js + Socket.io backend, HTML5 Canvas frontend. 2-4 players, 4-letter lobby codes.

## Quick start

```bash
git clone https://github.com/<your-user>/noodle-brawl.git
cd noodle-brawl
npm install
npm start        # http://localhost:3000
```

One player clicks **Create room** and shares the 4-letter code. Others click **Join room**. The host starts the match.

## Play with friends over the internet

- **ngrok:** `ngrok http 3000`, then share the https link.
- **Render:** New Web Service -> connect this repo. `render.yaml` is included, so the settings fill in automatically.
  (Build: `npm install`, Start: `npm start`.)
- Any Node host works (Railway, Fly.io, a VPS). The server reads the `PORT` environment variable.

## Controls

| Key | Action |
|---|---|
| A / D, arrows | Move |
| W / Up | Aim up for up-attacks |
| S / Down | Fast-fall, drop through platforms, drop from ledge |
| Space / Z | Jump, double jump |
| J | Attack (jab, forward tilt, up air, down air spike) |
| K | Hold to charge smash, release to fire (hold up for up-smash) |
| L | Shield on ground (shrinks when hit), air dodge in air |

## Project layout

```
server.js         Express + Socket.io: rooms, lobby codes, 60 Hz loop, 30 Hz snapshots
game.js           Authoritative simulation: physics, attacks, knockback, stocks, ledges
public/index.html Menu and lobby UI
public/client.js  Input, snapshot interpolation, verlet noodles, particles, HUD
```

## How netcode works

The server simulates everything, so hit detection is identical for all players. Clients send held keys
and render snapshots interpolated 100 ms behind the newest one. There is no client-side prediction yet.

## Ideas for contributions

Client-side prediction for your own noodle, sound effects, more stages, more characters, hitlag, item drops.

## License

MIT
