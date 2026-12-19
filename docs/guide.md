# Aftertone 2.0 for Windows

Open Aftertone.exe, then choose **Settings → Director → Intelligent**. This build has its own WebView profile. It starts in Classic with Balanced background quality and remembers your choices locally.

- **Classic** keeps the original visual behavior. **Intelligent** estimates energy, percussion, vocal presence and tempo locally and combines those signals with lyric density, repeated hooks, sections and the selected palette. It can still follow lyric pacing with audio reactivity off.
- In Intelligent mode, the white handle sets your preference and the colored fill shows the current response. Select **Auto** beside a slider to fix its multiplier, then **Fixed** to unlock it. In **Manual**, every multiplier is fixed. Music can still drive effects. Fixed bass impact controls gain, not constant bass.
- Double-click a slider to reset it. Reset adjustments clears all locks and restores the 17 defaults. Phrase and camera choices apply to upcoming movements. Timing controls never rewrite the lyric timestamps. Short phrases limit slow transitions, and old lines may leave early to avoid crowding.
- **Background quality** sets canvas resolution and the size of the Kinetic glow texture. Ultra uses the display pixel ratio for the main canvas. Balanced is recommended on older GPUs. The selection applies across modes.
- Use **Blend**, the **Custom** preset and **Auto** layout, transition, palette and camera for the widest range of adaptive choices. The existing controls still take precedence. Audio features are estimates from the full PC mix and cannot perfectly isolate individual instruments or vocals.

# Using Aftertone

Aftertone is a Windows desktop lyric visualizer. Open `Aftertone.exe`, then play a song in an app that reports its track and position to Windows media controls. When there is no session at startup, the stage opens with the built-in **Windowlight** demo. Press Play to hear it.

- Use the button in the header to switch between the demo and Windows playback. In the initial demo, an incoming Windows session takes over automatically.
- The gear opens palette, motion, and timing controls. A positive timing adjustment shows each lyric sooner. Click the offset value to reset it.
- **Auto** samples the album artwork supplied by Windows and falls back to Jade. Select Auto to return from a saved manual palette.
- The opening title follows the available intro and gives way to the first vocal cue. Parentheses and brackets indicate backing vocals. When those words have timestamps, they appear at their own times. Otherwise the backing caption follows the line. Restart the demo to see the title, then watch the upper corner at 15 seconds.
- **React to audio** analyzes the default PC output mix locally while a Windows track plays. Other sounds on that output can also move the stage. Audio is neither saved nor uploaded. Bass drives the ribbons and sharp high-frequency attacks trigger sparks. These effects estimate musical hits from frequency bands. The demo uses its own audio directly.
- **Build phrases** switches between stacked type, diagonal runs, large initials, quotes, typewriter text, rotated endings and headlines. Earlier phrases drift to the side. Turn it off to return to the single-word eclipse. **Animate stage** controls motion and the audio meter.
- Fast verses keep the completed phrase visible across short gaps. During continuous playback the phrase view catches up on all cues between frames. Word entrances and multiword layouts have a three-second cooldown. Very close words may appear together on the same display frame.
- **Build phrases** and **Animate stage** together pan across the lyrics. Up to two earlier phrases recede across the board.
- **Silver** in the palette row gives the stage a smoky gray background with ivory and rose-gray lettering. The automatic phrase rotation includes tilted emphasis words, a mixed-font collage, italic connectors, close-up word tracking, horizontal scrolling and a descending outline layout. The camera pulls back from close-ups to reveal the next phrase.
- **Word effects** follows lyric timing and seeks. Examples include blood/blod, drugs/droger, cops/polisen, fire/eld, rain/regn, snow/snö, stars/stjärnor, heart/hjärta, money/pengar, diamonds/diamanter, lightning/blixt, smoke/rök and moon/måne. Each trigger matches a whole word. Turn effects off independently in stage settings.
- **WORD SYNC** uses individual timestamps from LRCLIB, NetEase, Kugou or an enhanced LRC import such as `[00:02.00]<00:02.00>Lift <00:02.28>off`. **ESTIMATED** divides line timing among the words. Timing adjustments move the words in 50 ms steps. Fullscreen hides controls after two seconds and reveals them with pointer movement.
- If a lyric lookup misses or has the wrong timing, choose **Import .lrc** while the song is active. The import is saved for that track. Use **Remove import** in settings to return to the online match.
- Press **F** for fullscreen, **Esc** to exit, or **Space** to play or pause when focus is on the stage. Use the pin button to keep the window above others.

Automatic lookup sends the song title, artist, and, when available, album and duration to [LRCLIB](https://lrclib.net/docs). Aftertone also searches NetEase and Kugou in parallel using the artist and title, plus the duration for Kugou. Close matches with actual word timestamps receive priority. Lyrics.ovh remains a fallback for plain text. The stage identifies the selected provider. Imported lyrics and display settings are stored locally. Coverage and timing depend on the lyrics available and the position the player exposes. The stage shows untimed lyrics as scrollable text.

## Visual styles

The gear menu now has three visual styles. Enable **Build phrases** and **Animate stage** to use the new renderer.

- **Blend** starts with Custom and Auto selections. It rotates between the two renderers in groups of phrases and keeps dense lines in Aftertone. Choosing a specific Kinetic preset, layout or transition uses Kinetic for every phrase. Return to Custom and Auto to resume the blend.
- **Aftertone** keeps the original layout library, motion and backgrounds.
- **Kinetic** uses the adapted Kinetic Lyrics renderer for the entire track. Choose Custom, Minimal, Calm, Balanced, Hype or Chaos. Minimal uses a dark backdrop and Flow. Pick a layout and transition individually or leave them on Auto. Layouts that cannot fit a particular word count fall back to Flow. A fixed layout overrides Stream. Follow and Stream can keep an outgoing phrase in the scene instead of using the normal exit. Use Edit or Off to see paired entrance and exit effects.

**Experimental features** starts off. It unlocks Zigzag, Cross, Frame, Tower, Chaos, Arc, Pyramid, Big initial, Caps, Climb and Wave in Kinetic, plus the Glitch transition. It also enables experimental automatic timing correction for Windows playback with **React to audio** and motion enabled. It estimates the difference between line starts and strong mid-frequency attacks. Other sounds can affect it. Corrections are limited to 600 ms, applied gradually and reset on seek, track change or disabling the switch. Your saved manual offset is separate. The demo retains its own clock. Aftertone’s original effects, including its initial-letter layout, remain available without this switch.

The reference layout, transition, camera, section and light routines in Web/kinetic.js and Web/kinetic.css were adapted from Kinetic Lyrics by Il-Kikkinu (Wallpaper Engine workshop 3837239839). Aftertone uses its own track provider, word timing, backing vocals, artwork, decorations, local spectrum analysis and window dimensions. The project does not need Wallpaper Engine running. The source of a track and its timing can change the visuals.

## Camera and typography

Open the gear and enable **Build phrases** and **Animate stage**. **Auto** mixes Follow and Stream. **Follow** pans across the lyrics and sometimes dives through an opening in a letter when entering a chorus or bridge. **Stream** follows word paths. **Edit** uses short camera transitions. **Subtle** softens the motion. **Off** disables camera travel and keeps word entrances. Choose Calm, Balanced or Hype intensity. Album haze, drifting art, gradient, flowing light and black backdrops apply to phrase mode. Album artwork is available with the Auto palette when Windows supplies it.

Repeated lines and gaps help estimate verse, pre-chorus, chorus and bridge sections. Tempo and drops are estimates from the output mix. Short phrases use simpler layouts even in Stream. Longer passages are split into readable groups without changing individual word timestamps. Word effects also animate matching English and Swedish text, such as fly/flyger, heart/hjärta and wait/vänta.

## Build from source

The portable x64 release includes the .NET runtime. It uses Microsoft Edge WebView2 Runtime, which must be present on the PC. The build targets Windows 11 and Windows 10 version 2004 or later.

Build with the .NET 10 SDK:

```powershell
dotnet publish Aftertone.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true
```

`WindowsMedia.cs` reads Windows media sessions and sends supported playback commands. `LyricsLibrary.cs` matches tracks against LRCLIB. The WebView ships with the stage UI, LRC parser, and demo audio synthesizer embedded in the executable.
