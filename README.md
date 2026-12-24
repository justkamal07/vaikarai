# Vaikarai வைகறை

**[vaikarai.vercel.app](https://vaikarai.vercel.app)**

A gramophone that plays one guided gratitude meditation in Tamil while the sun comes up behind it.

![The gramophone before dawn, its horn lit from inside by the voice](docs/before-dawn.jpg)

*Vaikarai* is the old Tamil name for the last watch of the night, the hours just before sunrise. The meditation is meant for 4:30 to 6:00 in the morning, for 48 days, so the room keeps that time. Press play and it falls dark. Over the next 27 minutes the needle crosses the record and the light comes back.

| First light, halfway through | Full morning, before you press play |
| --- | --- |
| ![Pink first light and olive shadows on the wall](docs/first-light.jpg) | ![The gramophone in full morning light](docs/morning.jpg) |

## Using it

There is one screen, with no scrolling and no account.

- **Play now** is the brass plate on the cabinet. Press it again to pause.
- **The needle** shows how far along you are. Turn the record by hand to move it; one turn is 45 seconds.
- **The sprig**, top right, opens your sessions. Each day you listen for a minute or more, one of 48 leaves turns green. It turns dark green once you have heard most of the record.
- **Your cursor** is an oil lamp while the room is dark, and a breeze through the olive branches once it is light.

Come back the same day and the record resumes where you stopped. Come back the next day and it starts from the beginning.

| Keys | |
| --- | --- |
| `Space` | Play or pause |
| `←` `→` | Move 15 seconds |
| `Esc` | Close your sessions |

![The session card: an olive branch with 17 of 48 leaves grown, and a list of recent sessions](docs/sessions.jpg)

*Shown with sample sessions.*

<p>
  <img src="docs/phone-night.jpg" width="31%" alt="On a phone, before dawn" />
  <img src="docs/phone-dawn.jpg" width="31%" alt="On a phone, at first light" />
  <img src="docs/phone-sessions.jpg" width="31%" alt="Sessions on a phone" />
</p>

## Privacy

Sessions are saved in `localStorage` in your own browser. There is no server, no analytics and no cookies. Clearing your browser data clears your sessions.

## How it works

It is a static site: TypeScript, [three.js](https://threejs.org) and [Vite](https://vite.dev), with no UI framework.

- **The light is one number.** Playback position runs from 0 to 1 and [`daylight.ts`](src/scene/daylight.ts) turns it into sun colour, angle and strength. Text switches from pale to dark at first light, and the room passes quickly through the greys where neither reads well.
- **The olive tree is never on screen.** [`grove.ts`](src/scene/grove.ts) draws it into the sunlight's own texture, so its shadows fall correctly on the wall, the ledge and the brass. Moving the cursor pushes the leaves nearest to it.
- **Nothing on the gramophone is a downloaded model or image.** [`gramophone.ts`](src/scene/gramophone.ts) builds the shape, and [`bake.ts`](src/scene/bake.ts) paints the rosewood, plaster, carving and embossing on the GPU at load.
- **The grooves are this recording.** Louder passages are cut wider. The same measured loudness, 16 KB of it, drives the glow in the horn.
- **Sound is a plain `<audio>` element**, not Web Audio, so that playback can carry on when a phone locks.
- **It degrades politely.** Resolution drops before frame rate on slow devices, motion settles under `prefers-reduced-motion`, and a still picture with a working play button stands in where WebGL is missing or taken away.

## Running it

Needs Node 22 or later.

```bash
npm install
npm run dev
```

```bash
npm test
```

```bash
npm run build
```

To deploy a new version:

```bash
npx vercel deploy --prod
```

To use another recording, replace `src/audio/guided-gratitude-meditation.m4a`, run `npm run levels` (needs `ffmpeg`) to measure it, and update `SECONDS` in `src/player.ts`.

## The recording

The meditation is included so the site can play it. Please ask before using it anywhere else.
