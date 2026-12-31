# Virtual Pianist

Play a score on an 88-key virtual grand. Watch the hands move across the keyboard, follow the falling notes, or slow down a passage and play along.

**[Download the player and examples](https://github.com/akrowczyk/virtual-pianist/archive/refs/heads/main.zip)** · [Import music](#import-music) · [Read a PDF](#read-a-pdf-or-photo-on-macos) · [Export video](#export-video) · [Development](#development)

![Virtual Pianist playing Beethoven’s Für Elise, with two animated hands, falling gold notes and illuminated keys](docs/screenshots/performance.jpg)

## Play in under a minute

1. [Download the ZIP](https://github.com/akrowczyk/virtual-pianist/archive/refs/heads/main.zip) and extract it.
2. Open **`index.html`** in a desktop browser and press **Space**.
3. Click the piece title to switch music. Try *Für Elise*, then click **1×** and choose **0.5×** to follow the fingering.

The player works offline. The HTML file contains the keyboard, hand model, piano samples and five pieces. You can copy it to another computer on its own. WebGL 2 enables the animated hands.

| Choose a piece | Follow an imported score |
| :--- | :--- |
| ![Piece menu showing the three originals, Beethoven and Bach](docs/screenshots/library.jpg) | ![Bach MusicXML example showing bar 3, 4/4, 72 BPM and a crescendo](docs/screenshots/score.jpg) |
| Start with *Afterglow*, *Moonlit Tide* or *Morning Light*, or choose Beethoven or Bach. | The line under the title shows the current measure, meter, tempo and dynamic when available. |

## Import music

Drop a file onto the piano or choose **Import score**. Imported pieces appear in the title menu until you reload or close the tab. Your original files stay on your device.

**Try the [eight-bar Bach example](examples/bach-prelude.musicxml).** Drag `examples/bach-prelude.musicxml` from the extracted folder onto the piano. At about 0:07, watch for *cresc.* under the title and listen to the notes grow louder through bar 4. The tempo stays at 72 quarter notes per minute.

| Format | What the player reads | Setup |
| --- | --- | --- |
| MusicXML · `.musicxml`, `.xml`, `.mxl` | Parts, voices, meter changes, dynamics, articulations, ties, sustain, repeats, D.C., D.S., Coda and Fine | Open `index.html` |
| MIDI · `.mid`, `.midi` | Type 0 and 1 files, tempo, note velocities and sustain. Skips channel 10 percussion. | Open `index.html` |
| PDF or image · PNG, JPEG, HEIC, WebP, TIFF | Printed notation converted to MusicXML by Audiveris | [Local macOS helper](#read-a-pdf-or-photo-on-macos) |

For scores with repeats or jumps, click **[Playback order](docs/playback.md#playback-order)** under the title to see the route and jump to a section. A warning appears if the player cannot identify a destination. Try the [Coda exercise](examples/coda.musicxml) and follow bars **1–6 → 2–4 → 7–8**.

For the closest match to the written score, export **MusicXML** from your notation editor. Use **MIDI** to hear the timing and touch of a recorded performance. The [playback guide](docs/playback.md) explains how the player interprets markings and where it approximates them.

## Controls

Open **1×** and toggle **Expressive** to compare performances. It's on by default. For sheet music, the player brings out the top line and lets the timing breathe within each bar. Turn it off for the written timing and dynamics. MIDI files keep their recorded timing and touch.

Click, tap or drag across the keys to play along. The animated hands follow the score. Move the pointer or tap to bring back the controls during playback.

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| <kbd>Space</kbd> | Play or pause | <kbd>O</kbd> | Import scores |
| <kbd>←</kbd> <kbd>→</kbd> | Seek five seconds | <kbd>R</kbd> | Repeat the piece |
| <kbd>H</kbd> | Show or hide hands | <kbd>S</kbd> | Toggle sparkles |
| <kbd>F</kbd> | Toggle full screen | <kbd>M</kbd> | Mute or unmute |

## Read a PDF or photo on macOS

The optional helper runs optical music recognition on your Mac. Install [Node.js 22](https://nodejs.org/) and [Audiveris 5.11.0](https://github.com/Audiveris/audiveris/releases/tag/5.11.0). Put `Audiveris.app` in `/Applications`. From the extracted project folder, run the following commands once to install dependencies and English recognition data, then start the helper.

```sh
npm ci
mkdir -p .tools/tessdata
curl -fL https://raw.githubusercontent.com/tesseract-ocr/tessdata/main/eng.traineddata \
  -o .tools/tessdata/eng.traineddata
npm start
```

Open [the local player](http://127.0.0.1:48173/) and keep Terminal open. Next time, double-click **Open Piano.command** or run `npm start` again.

1. Drop in a score. For a PDF, select up to 24 pages by file position. Skip title pages and blank sheets.
2. Click **Read score**, then **Play**. Check the rhythm and listen for missing notes.
3. Click **Save recognized MusicXML** to keep the transcription. You can edit it in a notation app and load it again.

<img src="docs/screenshots/scan.jpg" alt="Read printed music dialog with PDF pages 3–4 selected" width="560">

Even a digitally typeset PDF can lose notes, clef changes or expression markings during recognition. See [recognition tips and troubleshooting](docs/playback.md#printed-scores) for page selection, setup alternatives and file limits.

## Export video

Install Node.js 22, Google Chrome with WebGL 2 and FFmpeg with H.264 and AAC encoding. Run `npm ci` in the project folder if you have not already done so.

```sh
# Render the short included example at 1080p
npm run render -- examples/bach-prelude.musicxml

# Render a built-in piece at 4K
npm run render -- 3 --4k

# Render your own MIDI performance
npm run render -- "/path/to/performance.mid"
```

The exporter writes a stereo MP4 at 30 fps in the current folder. It uses the score tempo and omits the player controls. For a PDF or photo, save the recognized MXL first.

| Piece number | 0 | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- | --- |
| Title | Afterglow | Moonlit Tide | Morning Light | Für Elise | Prelude in C major |

Rendering a built-in piece replaces its previous MP4. Imported scores get numbered filenames if the output already exists.

## Development

```sh
git clone https://github.com/akrowczyk/virtual-pianist.git
cd virtual-pianist
npm ci
npm test
```

Use Node.js 22 and an installed copy of Google Chrome. `npm test` rebuilds the player, checks PDF preprocessing, exercises browser controls and score imports, and checks finger positions throughout all five pieces. Screenshots go to `.test/`. The tests run without Audiveris.

Edit the source and run `npm run build` to regenerate the standalone `index.html`. Commit both the source change and the rebuilt player.

| Component | Where to look |
| --- | --- |
| Playback and interface | [app.js](src/app.js), [page.html](src/page.html), [style.css](src/style.css) |
| Score conversion | [import.js](src/import.js), [musicxml.js](src/musicxml.js), [navigation.js](src/navigation.js), [expression.js](src/expression.js), [tempo.js](src/tempo.js), [performance.js](src/performance.js) |
| Sound and visuals | [piano.js](src/piano.js), [stage.js](src/stage.js), [hands.js](src/hands.js) |
| Printed music | [server.js](server.js), [recognize.js](recognize.js), [score-pdf.js](score-pdf.js), [reconcile.js](reconcile.js) |
| Built-in performances | [score.js](src/score.js), [classical.js](src/classical.js) |
| Video export | [render.js](render.js) |

## Music, assets and license

The application code uses the [MIT License](LICENSE). The built-in classical pieces use public-domain editions. The piano samples and hand assets have separate CC0 sources.

See [credits and sources](docs/credits.md) for the scores, original pieces, instrument recordings, hand model and dependencies.
