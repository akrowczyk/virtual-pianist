# Playback guide

[Back to Virtual Pianist](../README.md)

## Reading the display

Load the [Bach example](../examples/bach-prelude.musicxml) and follow the line below the title. At bar 3 it reads **Bar 3 · 4/4 · ♩ = 72 · cresc.** The third measure has four quarter-note beats. The quarter note moves at 72 beats per minute and the next strikes grow louder. Use the speed menu to slow playback for practice. The displayed tempo is the quarter-note rate at 1×.

The player shows a falling piano roll. To read or edit conventional staff notation, open the MusicXML in a notation editor.

## How markings affect playback

| Marking | What you hear |
| --- | --- |
| *pp*, *p*, *mp*, *mf*, *f*, *ff* | Changes to strike strength and tone. A soft attack has less high-frequency detail. |
| Crescendo and diminuendo | A gradual change in the strength of successive attacks. A printed target dynamic supplies the end level when available. |
| Accents, *sfz* and *fp* | An emphasized attack. A fortepiano marking returns to a quieter level after the attack. |
| Staccato, staccatissimo and tenuto | Shorter or full-length key presses. The damper pedal can keep the sound ringing after release. |
| Ties, voices and chords | Tied notes continue across barlines. Separate voices share a timeline so both staves stay aligned. |
| Time signatures | Changes of meter, additive groups such as 3+2/8 and composite signatures such as 2/4 + 3/8 determine the expected bar length. A pickup can be shorter. |
| Tempo marks | Dotted and eighth-note beats convert to the equivalent quarter-note rate. A meter change by itself leaves the tempo alone. |
| Repeats | Barline repeats and numbered endings expand into playback order. Text directions such as D.S. al Coda are outside the current repeat handling. |

The player normally shares a dynamic between piano staves. It can treat simultaneous markings on separate staves and markings outside the grand staff independently. For MIDI it uses the recorded velocity, timing and sustain events.

Some notation leaves room for interpretation. MusicXML without an opening tempo starts at 96 quarter notes per minute. In the absence of an explicit tempo curve, ritardando and rallentando slow the remaining bar by 24%, and accelerando speeds it up by 15%. *A tempo* returns to the previous pace. A fermata adds half the written duration, capped at two quarter notes. Simultaneous fermatas produce one hold.

## Printed scores

Follow the [macOS setup instructions](../README.md#read-a-pdf-or-photo-on-macos) first. The browser sends the file to the helper at `127.0.0.1:48173`. The helper runs Audiveris locally and removes its temporary working directory after the job. Use **Save recognized MusicXML** before reloading the tab if you want to keep the result.

- **Choose the pages that contain music.** Count from the first page of the file. For instance, if a cover and preface come first, enter `3-4` to read the next two pages. An empty range selects the whole file. The helper can skip a small centered cover graphic before a typeset score.
- **Use a straight, evenly lit photo.** Include both clefs and all staff lines. Crop distracting borders and avoid shadows across the beams.
- **Check rhythm and pitch.** Compare a few measures with the original. A digit above a note can be read as a triplet. The helper removes likely fingering numbers from a temporary copy of some MuseScore PDFs when it can identify their font. Scans and photos lack that separate text layer.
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
