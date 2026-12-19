using System.Runtime.InteropServices;
using Windows.Media.Control;

namespace Aftertone;

internal sealed record MediaTrack(string Key, string Title, string Artist, string Album, string Source,
    string? Artwork, double? Position, double? Duration, bool Playing, double Rate,
    bool CanToggle, bool CanPrevious, bool CanNext, bool CanSeek);

internal sealed class WindowsMedia : IDisposable
{
    private GlobalSystemMediaTransportControlsSessionManager? manager;
    private GlobalSystemMediaTransportControlsSession? session;
    private DateTimeOffset previousStamp;
    private double previousRaw;
    private double anchorPosition;
    private DateTimeOffset anchorTime;
    private string? artwork;
    private DateTimeOffset retryArt;
    public MediaTrack? Latest { get; private set; }

    public async Task<MediaTrack?> ReadAsync()
    {
        manager ??= await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
        var current = manager.GetCurrentSession();
        if (current?.GetPlaybackInfo().PlaybackStatus != GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing)
        {
            current = manager.GetSessions().FirstOrDefault(candidate =>
                candidate.GetPlaybackInfo().PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing) ?? current;
        }
        session = current;
        if (current is null)
        {
            Latest = null;
            return null;
        }

        var props = await current.TryGetMediaPropertiesAsync();
        if (string.IsNullOrWhiteSpace(props?.Title))
        {
            Latest = null;
            return null;
        }
        var source = current.SourceAppUserModelId;
        var title = props.Title.Trim();
        var artist = (props.Artist ?? "").Trim();
        var album = (props.AlbumTitle ?? "").Trim();
        var key = string.Join('\u001f', source, title, artist, album);
        var changed = key != Latest?.Key;
        if (changed || artwork == null && DateTimeOffset.UtcNow >= retryArt)
        {
            artwork = await ReadArtworkAsync(props);
            retryArt = DateTimeOffset.UtcNow.AddSeconds(5);
        }
        var playback = current.GetPlaybackInfo();
        var controls = playback.Controls;
        var playing = playback.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
        var rate = playback.PlaybackRate is > 0 and < 16 ? playback.PlaybackRate.Value : 1;
        var timeline = current.GetTimelineProperties();
        var length = (timeline.EndTime - timeline.StartTime).TotalSeconds;
        double? duration = length > 0 && length < TimeSpan.FromDays(1).TotalSeconds ? length : null;
        var now = DateTimeOffset.UtcNow;
        var stamp = timeline.LastUpdatedTime;
        var raw = Math.Max(0, (timeline.Position - timeline.StartTime).TotalSeconds);
        var hasTimeline = duration is not null || timeline.Position > TimeSpan.Zero;
        if (changed || stamp != previousStamp || Math.Abs(raw - previousRaw) > 0.01)
        {
            var elapsed = (now - stamp).TotalSeconds;
            anchorPosition = raw + (playing && elapsed is > 0 and < 86400 ? elapsed * rate : 0);
            anchorTime = now;
        }
        else if (Latest is { } previous && (previous.Playing != playing || previous.Rate != rate))
        {
            if (previous.Playing) anchorPosition += (now - anchorTime).TotalSeconds * previous.Rate;
            anchorTime = now;
        }
        previousStamp = stamp;
        previousRaw = raw;
        var position = anchorPosition + (playing ? (now - anchorTime).TotalSeconds * rate : 0);
        Latest = new MediaTrack(key, title, artist, album, FriendlySource(source), artwork,
            hasTimeline ? Math.Clamp(position, 0, duration ?? double.MaxValue) : null, duration, playing, rate,
            controls.IsPlayPauseToggleEnabled || (playing ? controls.IsPauseEnabled : controls.IsPlayEnabled),
            controls.IsPreviousEnabled, controls.IsNextEnabled, duration is not null && controls.IsPlaybackPositionEnabled);
        return Latest;
    }

    private static async Task<string?> ReadArtworkAsync(GlobalSystemMediaTransportControlsSessionMediaProperties props)
    {
        if (props.Thumbnail is null) return null;
        try
        {
            using var stream = await props.Thumbnail.OpenReadAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(2));
            if (stream.Size is 0 or > 8_000_000) return null;
            var contentType = stream.ContentType;
            using var reader = new Windows.Storage.Streams.DataReader(stream);
            var length = await reader.LoadAsync((uint)stream.Size).AsTask().WaitAsync(TimeSpan.FromSeconds(2));
            var bytes = new byte[length];
            reader.ReadBytes(bytes);
            if (bytes is [0xff, 0xd8, ..]) contentType = "image/jpeg";
            if (bytes is [137, 80, 78, 71, ..]) contentType = "image/png";
            if (contentType is not ("image/jpeg" or "image/png" or "image/webp" or "image/bmp")) return null;
            return $"data:{contentType};base64,{Convert.ToBase64String(bytes)}";
        }
        catch (Exception ex) when (ex is COMException or IOException or TimeoutException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    private static string FriendlySource(string source)
    {
        var names = new (string Token, string Name)[]
        {
            ("spotify", "Spotify"), ("msedge", "Microsoft Edge"), ("chrome", "Google Chrome"),
            ("firefox", "Firefox"), ("zunemusic", "Media Player"), ("vlc", "VLC"),
            ("applemusic", "Apple Music"), ("itunes", "iTunes"), ("opera", "Opera"),
            ("brave", "Brave"), ("tidal", "TIDAL"), ("foobar", "foobar2000")
        };
        foreach (var (token, name) in names)
            if (source.Contains(token, StringComparison.OrdinalIgnoreCase)) return name;
        return "Windows media";
    }

    public async Task<bool> TransportAsync(string? action, double position)
    {
        var target = session;
        var track = Latest;
        if (target is null || track is null) return false;
        return action switch
        {
            "toggle" when track.CanToggle && target.GetPlaybackInfo().Controls.IsPlayPauseToggleEnabled =>
                await target.TryTogglePlayPauseAsync(),
            "toggle" when track.CanToggle && track.Playing => await target.TryPauseAsync(),
            "toggle" when track.CanToggle => await target.TryPlayAsync(),
            "previous" when track.CanPrevious => await target.TrySkipPreviousAsync(),
            "next" when track.CanNext => await target.TrySkipNextAsync(),
            "seek" when track.CanSeek && double.IsFinite(position) && track.Duration is double duration =>
                await target.TryChangePlaybackPositionAsync(target.GetTimelineProperties().StartTime.Ticks +
                    TimeSpan.FromSeconds(Math.Clamp(position, 0, duration)).Ticks),
            _ => false
        };
    }

    public void Dispose()
    {
        session = null;
        manager = null;
    }
}
