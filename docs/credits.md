# Credits and sources

[Back to Virtual Pianist](../README.md) · [Code license](../LICENSE)

## Music and sound

The three original scores are in `src/score.js`. They may be played, shared, modified and used in videos without fees or attribution. The performances are generated from timed note events. The Web Audio instrument blends a synthesized string model with velocity-filtered Kawai grand piano strikes, stereo positioning, pedal sustain and a generated room response.

Both classical performances use public-domain scores. The player supplies phrasing, tempo variation, dynamics and pedal timing. It generates all audio locally.

- **Ludwig van Beethoven, Für Elise, WoO 59.** The [Mutopia transcription](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=931), maintained by Stelios Samelis, is based on the 1888 Breitkopf & Härtel edition. The two staves in `src/elise.json` preserve start ticks, pitches and lengths from the public-domain MIDI file. The player gives a grace note more time and assigns the upper repeated notes to the right hand.
- **Johann Sebastian Bach, Prelude in C major, BWV 846.** The 35 bars of the prelude were transcribed from printed pages 3–4 of the [1866 Bach-Gesellschaft edition](https://imslp.org/wiki/Prelude_and_Fugue_in_C_major%2C_BWV_846_%28Bach%2C_Johann_Sebastian%29#IMSLP02206), volume 14, edited by Franz Kroll, Breitkopf & Härtel. The recurring figures and closing bars are in `src/classical.js`.

The individual instrument notes in `src/grand.json` come from the [Versilian Community Sample Library](https://github.com/sgossner/VCSL/tree/master/Chordophones/Zithers/Grand%20Piano%2C%20Kawai/Sustains) by Versilian Studios, released under [CC0](https://creativecommons.org/publicdomain/zero/1.0/). The player uses 36 isolated velocity-2 strikes, trimmed, level-matched, faded and compressed to MP3, with playback tuning corrections.

## Hand animation

The player deforms an articulated 3D hand and forearm for each hand. It computes fingering from the score, fits a continuous wrist path, and bends the finger joints toward each key. The movements are simulated. A human performance may use different fingering.

The hand geometry and bone weights in `src/hand.json` are adapted from the [MakeHuman hm08 base mesh and default rig](https://github.com/makehumancommunity/makehuman/tree/master/makehuman/data). The vertex colors are sampled from Toigo’s light freckled material in [Skins 01](https://static.makehumancommunity.org/assets/assetpacks/skins01.html). Both are [CC0 assets](https://static.makehumancommunity.org/about/license.html). Only the hand and lower forearm data are packaged. The mesh has been subdivided, fitted to the keyboard scale and mirrored for left-hand playback.

## Example score

The [MusicXML example](../examples/bach-prelude.musicxml) contains bars 1–8 of the Bach prelude from the 1866 edition cited above. The demonstration adds a tempo and dynamics to make changes in expression easy to hear. The complete prelude is available from the piece menu.

## Software

- [midi-file](https://github.com/carter-thaxton/midi-file) reads Standard MIDI files. [fflate](https://github.com/101arrowz/fflate) decompresses MXL files. Their MIT notices are included in the standalone HTML.
- [esbuild](https://github.com/evanw/esbuild) bundles the player. [Playwright](https://github.com/microsoft/playwright) drives Chrome for tests and video export. [FFmpeg](https://ffmpeg.org/) encodes video and stereo audio.
- The macOS helper uses [pdf-lib](https://github.com/Hopding/pdf-lib) for PDF preparation and macOS `sips` for photos. It invokes [Audiveris](https://github.com/Audiveris/audiveris) as a separate application through its [command line](https://audiveris.github.io/audiveris/_pages/guides/advanced/cli/). Audiveris and [Tesseract English language data](https://github.com/tesseract-ocr/tessdata/blob/main/eng.traineddata) are installed separately.
