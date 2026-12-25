# Vaikarai வைகறை

**[vaikarai.vercel.app](https://vaikarai.vercel.app)**

A gramophone that plays one guided gratitude meditation in Tamil while the sun comes up behind it.

![The gramophone before dawn, its horn lit from inside by the voice](docs/before-dawn.jpg)

*Vaikarai* is the old Tamil name for the last watch of the night, the hours just before sunrise. The meditation is meant for 4:30 to 6:00 in the morning, for 48 days, so the room keeps that time. Press play and it falls dark. Over the next 27 minutes the needle crosses the record and the light comes back.

| First light, halfway through | Morning, before you press play |
| --- | --- |
| ![Pink first light and olive shadows on the wall](docs/first-light.jpg) | ![The gramophone in full morning light](docs/morning.jpg) |

## Using it

There is one screen, with no scrolling and no account.

- **Play now** is the brass plate on the cabinet. It reads Pause while the record plays.
- **The bar** below shows the time played and the full length. Drag the brass bead to move through the record. The arrow at the end plays it from the beginning.
- **The record** turns by hand too; one turn is 45 seconds.
- **The sprig**, top right, opens your sessions. Each day you listen for a minute or more, one of 48 leaves turns green. It turns dark green once you have heard most of the record.
- **Share card** makes a card for the day. Thank someone, or a moment, in your own words. The button appears when the record ends. On a phone it appears after four minutes of listening, and until you practise that day it reads **View my previous session** instead.
- **Your cursor** is an oil lamp while the room is dark, and a breeze through the olive branches once it is light. On a phone, your finger is the breeze.

Come back the same day and the record resumes where you stopped. Come back the next day and it starts from the beginning.

| Keys | |
| --- | --- |
| `Space` | Play or pause |
| `←` `→` | Move 15 seconds |
| `Esc` | Close your sessions or the card |

<p>
  <img src="docs/phone-night.jpg" width="31%" alt="On a phone, before dawn, with the player bar below the gramophone" />
  <img src="docs/phone-dawn.jpg" width="31%" alt="On a phone, at first light, with the Share card button above the player" />
  <img src="docs/phone-card.jpg" width="31%" alt="Writing the day's card on a phone" />
</p>

## The gratitude card

Every day you listen has one card. It carries your note, the time you started and ended, and the 48-leaf branch as it had grown by that day. If you sat more than once that day, the times are those of the longest sitting.

![Writing the card for day 17: the start and end times, a thank-you note and an olive branch with 17 grown leaves](docs/card.jpg)

Write straight onto the card, in Tamil or English, up to 140 characters. **Share** opens your device's share sheet with the card as a picture. Browsers that cannot share pictures save it instead.

The note stays with its day in your sessions, and an olive grows beside that day's leaf. Open any past day to read, change or share its card.

![Your sessions: the branch with 17 of 48 leaves grown, and recent days with their notes](docs/sessions.jpg)

<img src="docs/card-day-17.jpg" width="45%" alt="The picture that gets shared: Day 17 of 48, when it started and ended, a note to Amma, and the olive branch" />

*The days and notes here are samples. The last picture is the file that gets shared.*

## Privacy

Your sessions and notes are saved in `localStorage` in your own browser. There is no server, no analytics and no cookies. A note leaves your device only when you share its card. Clearing your browser data clears both.

## How it works

It is a static site: TypeScript, [three.js](https://threejs.org) and [Vite](https://vite.dev), with no UI framework.

- **The light is one number.** Playback position runs from 0 to 1 and [`daylight.ts`](src/scene/daylight.ts) turns it into sun colour, angle and strength. Text switches from pale to dark at first light, and the room passes quickly through the greys where neither reads well.
- **The olive tree is never on screen.** [`grove.ts`](src/scene/grove.ts) draws it into the sunlight's own texture, so its shadows fall correctly on the wall, the ledge and the brass. Moving the cursor pushes the leaves nearest to it.
- **Phones mix photographs instead of relighting the room.** Light adds up, so [`exposures.ts`](src/scene/exposures.ts) photographs the still room once for each light: sky, ground, lamp, voice and sun. Each frame then mixes those pictures in today's colours and draws only the parts that turn. The sun's picture is retaken a strip at a time as it rises. That is about a fifth of the graphics work. A computer that struggles switches to it by itself.
- **The first thing you see is a still.** A 50 KB picture of the gramophone is up while three.js loads, with the play button and bar already working. [`style.css`](src/style.css) places it with the same measurements as the camera in [`stage.ts`](src/scene/stage.ts), so the live scene fades in exactly over it.
- **Nothing on the gramophone is a downloaded model or image.** [`gramophone.ts`](src/scene/gramophone.ts) builds the shape, and [`bake.ts`](src/scene/bake.ts) paints the rosewood, plaster, carving and embossing on the GPU at load.
- **The grooves are this recording.** Louder passages are cut wider. The same measured loudness, 16 KB of it, drives the glow in the horn.
- **The card on screen is the picture that is sent.** [`picture.ts`](src/ui/picture.ts) draws it at 1080 × 1350, and the text box sits over the same spot with the same line breaks. [`branch.ts`](src/ui/branch.ts) is the one branch used by both the card and the sessions list.
- **Sound is a plain `<audio>` element**, not Web Audio, so that playback can carry on when a phone locks. Phones get a 13 MB file in place of the 27 MB one. If the connection drops, [`player.ts`](src/player.ts) picks up again from the same place.
- **It degrades politely.** Resolution drops before frame rate, drawing stops behind an open card on a phone, motion settles under `prefers-reduced-motion`, and the still picture stays, with every control working, where WebGL is missing or taken away.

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

To see how fast a device is drawing, open the site with [`?speed`](https://vaikarai.vercel.app/?speed) at the end of the address. The numbers stay on the screen; nothing is sent.

To deploy a new version:

```bash
npx vercel deploy --prod
```

To use another recording:

1. Replace `src/audio/guided-gratitude-meditation.m4a`.
2. Make the lighter copy for phones. On a Mac:

   ```bash
   afconvert -f m4af -d aach -b 64000 src/audio/guided-gratitude-meditation.m4a src/audio/guided-gratitude-meditation-light.m4a
   ```

3. Run `npm run levels` (needs `ffmpeg`) to measure its loudness.
4. Update `SECONDS` in `src/player.ts`.

## The recording

The meditation is included so the site can play it. Please ask before using it anywhere else.
