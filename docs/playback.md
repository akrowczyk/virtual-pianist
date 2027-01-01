# Playback guide

[Back to Virtual Pianist](../README.md)

## Reading the display

Load the [Bach example](../examples/bach-prelude.musicxml) and follow the line below the title. At bar 3 it reads **Bar 3 · 4/4 · ♩ = 72 · cresc.** The third measure has four quarter-note beats. The quarter note moves at 72 beats per minute and the next strikes grow louder. Use the speed menu to slow playback for practice. The displayed tempo is the quarter-note rate at 1×.

The player shows a falling piano roll. To read or edit conventional staff notation, open the MusicXML in a notation editor.

## Hand movement

Load [Over and Back](../examples/crossover.musicxml) to try a short crossing exercise. In bar 1 the left hand reaches over the right. In bar 3 the right hand reaches over the left. Try half speed to watch the moving wrist rise while the other hand keeps playing.

For imported scores the player looks ahead to give the hands room in close passages. It uses the staff or MIDI track as a clue for short crossings when one part stays in the middle and the other can reach across and return in time. If the parts are ambiguous or the leap is too fast, it keeps the lower notes on the left and the higher notes on the right. PDF recognition can lose staff assignments, so the same passage may look different in a scan and its original MusicXML.

## Playback order

For an imported score with jumps, click **Playback order** under the title. Each row shows the written bars in the order you will hear them. Select a row to seek to that point. The piano, animation, progress bar and video exporter follow the same route.

| Mark | What happens |
| --- | --- |
| D.C. or Da Capo | Return to the beginning. |
| D.S. or Dal Segno | Return to the matching Segno (𝄋). |
| Al Fine | Stop at Fine on the return. |
| Al Coda | On the return, leave at To Coda and continue at the matching Coda (𝄌). |
| First and second endings | Use the ending for the current pass. A D.C. or D.S. return normally takes the final ending. |
| Measure repeat (%) | Play the written pattern again. If a transcription leaves the staff empty, the player can copy the previous pattern on that staff. |

In the [C major exercise](../examples/coda.musicxml), Segno is in bar 2, To Coda in bar 4, D.S. al Coda in bar 6 and Coda in bar 7. Playback goes through **1–6 → 2–4 → 7–8**. The jump happens at the bar line. The player restores tempo, dynamics and pedal settings when it goes back. Changes in skipped endings do not carry over. A forward jump keeps the current settings until new markings take effect.

The player uses [MusicXML sound instructions](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/sound/) and common printed words and symbols. It skips repeat loops on a D.C. or D.S. return unless the score asks for them. See the [MusicXML repeat attributes](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/repeat/). MIDI plays its recorded sequence.

**Review score warnings** opens the list of suspect bars. Select a warning to jump to the first performance of that bar if it is in the playback order. Missing or ambiguous destinations cause the player to ignore the affected jump. Check the original page, especially if you imported only part of the score. Reimport the PDF to run recognition again, or correct the saved MusicXML and open it directly.

Navigation works by whole measures. Custom instructions, jumps inside a bar and complex arrangements with several unlabelled signs may require an edited MusicXML file. A scan can also omit an instruction entirely. In that case the player may have no evidence to issue a warning.

## Expressive playback

Click **1×** and choose **Expressive** to switch it on or off at the current position. For sheet music, the piano favors the top note of a chord and lets the bass lead two-handed strikes by a few milliseconds. Timing returns to the score at bar lines and tempo changes. The keys, hands and falling notes use the same timing. The wrist rebounds more on stronger attacks.

The built-in pieces keep their existing phrasing with subtle changes in touch. MIDI uses its own performance data, so the switch is hidden. Video exports use Expressive playback. Saving recognized MusicXML preserves the transcription without these performance adjustments.

## How markings affect playback

| Marking | What you hear |
| --- | --- |
| *pp*, *p*, *mp*, *mf*, *f*, *ff* | Changes to strike strength and tone. A soft attack has less high-frequency detail. |
| Crescendo and diminuendo | A gradual change in the strength of successive attacks. A printed target dynamic supplies the end level when available. |
| Accents, *sfz* and *fp* | An emphasized attack. A fortepiano marking returns to a quieter level after the attack. |
| Staccato, staccatissimo and tenuto | Shorter or full-length key presses. The damper pedal can keep the sound ringing after release. |
| Ties, voices and chords | Tied notes continue across barlines and between staves when pitch, voice and timing agree. Separate voices share a timeline so both staves stay aligned. |
| Time signatures | Changes of meter, additive groups such as 3+2/8 and composite signatures such as 2/4 + 3/8 determine the expected bar length. Pickups and bars split by an internal meter change can be shorter. The displayed signature changes at the written position. |
| Tempo marks | Dotted and eighth-note beats convert to the equivalent quarter-note rate. A meter change by itself leaves the tempo alone. |
| Repeats | The player follows repeat barlines, repeat counts, nested repeats, numbered endings and measure-repeat patterns. |

The player normally shares a dynamic between piano staves. It can treat simultaneous markings on separate staves and markings outside the grand staff independently. For MIDI it uses the recorded velocity, timing and sustain events.

Some notation leaves room for interpretation. MusicXML without an opening tempo starts at 96 quarter notes per minute. In the absence of an explicit tempo curve, ritardando and rallentando slow the remaining bar by 24%, and accelerando speeds it up by 15%. *A tempo* returns to the previous pace. A fermata adds half the written duration, capped at two quarter notes. Simultaneous fermatas produce one hold.

## Printed scores

Follow the [macOS setup instructions](../README.md#read-a-pdf-or-photo-on-macos) first. The browser sends the file to the helper at `127.0.0.1:48173`. The helper runs Audiveris locally and removes its temporary working directory after the job. Use **Save recognized MusicXML** before reloading the tab if you want to keep the result.

- **Choose the pages that contain music.** Count from the first page of the file. For instance, if a cover and preface come first, enter `3-4` to read the next two pages. An empty range selects the whole file. The helper can skip a small centered cover graphic before a typeset score.
- **Use a straight, evenly lit photo.** Include both clefs and all staff lines. Crop distracting borders and avoid shadows across the beams.
- **Check rhythm and pitch.** Compare a few measures with the original. A digit above a note can be read as a triplet. The helper removes likely fingering numbers from a temporary copy of some MuseScore PDFs when it can identify their font. Scans and photos lack that separate text layer.
- **Check timing on scanned PDFs.** For two-staff piano music the helper compares note positions with the exported rhythm. It can recover a clipped run when the same pattern of noteheads on both staves matches a complete passage in that PDF. It also checks for missed beams, false rests, and short bars near meter changes. Consecutive systems split into separate movements can be joined when printed bar numbers confirm continuity. These checks run on the local scan. The saved MXL includes the timing edits and review notes. Missing notes, octave lines, tempo changes and holds can still escape detection.
- **Check mid-score changes.** For compatible MuseScore PDFs the helper cross-checks printed clefs, note positions, navigation signs and matching time signatures on both staves against the optical reading. This requires a two-staff piano part with matching system layouts and readable embedded music symbols. If the layout cannot be matched, the optical reading stands. Reimport the original PDF to apply this check to an older transcription.
- **Correct a difficult passage.** Download the MXL, fix the notes or markings in a notation editor and import the revised file. If recognition splits a score into movements, select each one in the title menu to save it separately.

## Limits

| Input | Limit |
| --- | --- |
| MIDI, MusicXML or MXL | 16 MiB per file and 16 MiB for the uncompressed score XML |
| PDF or photo | 48 MiB per file, up to 24 PDF pages per job |
| Playback | 40,000 notes and four hours per score, including repeats |
| Keyboard | A0 through C8. Notes outside the range are skipped. |

Solo piano scores give the clearest results. The player combines pitched instruments on one keyboard, trims leading silence and estimates fingering from staff, track, pitch and reach. Some wide or dense chords can sound more notes than the hands visibly press. Press **H** to focus on the illuminated keys.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The browser shows HTML source | Extract the ZIP and open the local `index.html` file in your browser. |
| The keys light up but the hands are missing | Press **H**. If the hand button is absent, try a browser with WebGL 2 and hardware acceleration enabled. |
| The PDF helper is unavailable | Run `npm start` in the project folder and open the URL printed in Terminal. Leave that process running. |
| Audiveris cannot start | Put `Audiveris.app` in `/Applications` or `.tools/`, or set the `AUDIVERIS` environment variable to the full executable path. Use the full English recognition file at `.tools/tessdata/eng.traineddata`. |
| Recognition fails on a whole book | Try a single music page from an unlocked PDF. Skip title pages, empty pages and prose. |
| Video export fails | Check that Google Chrome is installed, WebGL 2 is available and `ffmpeg -version` runs in the same terminal. Use MusicXML, MXL or MIDI as the input. |
