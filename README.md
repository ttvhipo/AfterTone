<h1 align="center">Aftertone 2.0</h1>

<p align="center">Turn the music playing on your Windows PC into animated lyrics. Words land in time with the vocals, the camera moves between phrases, and the light follows the beat.</p>

<p align="center">
  <a href="https://github.com/ttvhipo/AfterTone/releases/download/v2.0.0/Aftertone.exe"><strong>Download 2.0 for Windows x64</strong></a> &nbsp; · &nbsp;
  <a href="https://github.com/ttvhipo/AfterTone/releases/tag/v2.0.0">Release notes &amp; checksum</a> &nbsp; · &nbsp;
  <a href="docs/guide.md">Full guide</a>
</p>

[![Silent loop showing Aftertone animating Interpol by RB and Nummeruno in Stack, Split and Quote layouts](docs/interpol.webp)](https://ttvhipo.github.io/AfterTone/interpol.mp4)

**Prefer the previous version?** [Download the last build before 2.0](https://github.com/ttvhipo/AfterTone/releases/download/pre-2.0/Aftertone.exe) or [browse its source](https://github.com/ttvhipo/AfterTone/tree/legacy). The two versions keep separate settings.

## First play

1. Download **Aftertone.exe** above and open it. The portable build includes .NET. It runs on Windows 11 or Windows 10 version 2004 and later with [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
2. Play a song in an app that shares its track and playback position with Windows media controls. To explore without a player, select the **Windowlight** demo in the header and press **Play**.
3. Choose **Auto** in the palette row to pick up the album colours. Press **F** for fullscreen, **Esc** to leave, or **Space** to play and pause.

## Intelligent Director

Open **Settings → Director → Intelligent**. Try a track with a sparse intro and a fast verse. Watch the lighting build as the drums come in and the entrances shorten as the vocals speed up.

| Mode | What happens |
| --- | --- |
| **Classic** · default | Keeps the familiar movement and soft spotlight. |
| **Intelligent** | Adapts 17 controls to the audio, lyric pacing and repeated sections. |
| **Manual** | Keeps your chosen levels fixed while the music drives the effects. |

Want stronger bass with a steady camera? Raise **Bass impact** to 145% and lower **Camera shake**. Click **Auto** beside each slider to hold that setting. The other controls keep adapting. Double-click a slider to reset it.

<details>
<summary>See the Director controls</summary>

![Director panel with bass impact fixed at 145 percent](docs/director.png)

The white handle shows your preference. The coloured bar shows the live response. Background quality ranges from Low to Ultra, with Balanced selected on first launch.

</details>

## Make it yours

- **Blend** rotates between Aftertone and Kinetic. Leave the preset on Custom and the layout and transition on Auto for the widest mix.
- **Follow** moves across the words. **Stream** follows a path through phrases. Choose **Off** to keep the camera still.
- **Word effects** add illustrations and gestures to English and Swedish lyrics. Switch off **Build phrases** for one word at a time.

## Lyrics and privacy

Aftertone prefers word timestamps. It estimates word timing for line-synced lyrics and shows plain lyrics as scrollable text. If a match is missing or incorrect, choose **Import .lrc** while the song is playing. Use the timing offset for small corrections.

Automatic lookup sends track metadata to LRCLIB, NetEase, Kugou and, when needed, Lyrics.ovh. Settings and imported lyrics stay on your PC. Audio reactions use the default Windows output mix locally. Other sounds can affect the visuals. Aftertone does not save or upload audio.

## Build from source

Install the .NET 10 SDK on Windows and run this command from the repository root.

```powershell
dotnet publish Aftertone.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true
```

## Credits

The Kinetic renderer adapts layout, transition, camera and lighting routines from [Kinetic Lyrics by Il-Kikkinu](https://steamcommunity.com/sharedfiles/filedetails/?id=3837239839). Aftertone runs independently of Wallpaper Engine.
