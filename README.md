<h1 align="center">Aftertone Legacy</h1>

<p align="center">Turn the music playing on your Windows PC into animated lyrics. Words land in time with the vocals, the camera moves between phrases, and the light follows the beat.</p>

<p align="center">
  <a href="https://github.com/ttvhipo/AfterTone/releases/download/pre-2.0/Aftertone.exe"><strong>Download Legacy for Windows x64</strong></a> &nbsp; · &nbsp;
  <a href="https://github.com/ttvhipo/AfterTone/releases/tag/pre-2.0">Release notes &amp; checksum</a> &nbsp; · &nbsp;
  <a href="docs/guide.md">Full guide</a>
</p>

![The Windowlight demo in Aftertone with amber lighting and animated italic lyrics](docs/windowlight.png)

This is the last desktop build before Intelligent Director. It includes the softer spotlight and both lyric renderers. [Get Aftertone 2.0](https://github.com/ttvhipo/AfterTone/tree/main) for adaptive lighting and motion controls.

## First play

1. Download **Aftertone.exe** above and open it. The portable build includes .NET. It runs on Windows 11 or Windows 10 version 2004 and later with [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
2. Play a song in an app that shares its track and playback position with Windows media controls. To explore without a player, select the **Windowlight** demo in the header and press **Play**.
3. Choose **Auto** in the palette row to pick up the album colours. Press **F** for fullscreen, **Esc** to leave, or **Space** to play and pause.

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
