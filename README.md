# Aftertone

Aftertone is a Windows desktop lyric visualizer. Open `Aftertone.exe`, then play a song in an app that reports its track and position to Windows media controls. When there is no session at startup, the stage opens with the built-in **Windowlight** demo. Press Play to hear it.

- Use the button in the header to switch between the demo and Windows playback. In the initial demo, an incoming Windows session takes over automatically.
- The gear opens palette, motion, and timing controls. A positive timing adjustment shows each lyric sooner. Click the offset value to reset it.
- If a lyric lookup misses or has the wrong timing, choose **Import .lrc** while the song is active. The import is saved for that track. Use **Remove import** in settings to return to the online match.
- Press **F** for fullscreen, **Esc** to exit, or **Space** to play or pause when focus is on the stage. Use the pin button to keep the window above others.

Automatic lookup sends the song title, artist, and, when available, album and duration to [LRCLIB](https://lrclib.net/docs). Imported lyrics and display settings are stored locally. Coverage and timing depend on the lyrics available and the position the player exposes. Playback controls are enabled as the active player makes them available. The stage shows untimed lyrics as scrollable text when those are the only lyrics found.

## Build from source

The portable x64 release includes the .NET runtime. It uses Microsoft Edge WebView2 Runtime, which must be present on the PC. The build targets Windows 11 and Windows 10 version 2004 or later.

Build with the .NET 10 SDK:

```powershell
dotnet publish Aftertone.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true
```

`WindowsMedia.cs` reads Windows media sessions and sends supported playback commands. `LyricsLibrary.cs` matches tracks against LRCLIB. The WebView ships with the stage UI, LRC parser, and demo audio synthesizer embedded in the executable.
