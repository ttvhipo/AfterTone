using System.Globalization;
using System.Net;
using System.Net.Http.Json;

namespace Aftertone;

internal sealed record LyricRecord(string? TrackName, string? ArtistName, string? AlbumName,
    double? Duration, bool Instrumental, string? SyncedLyrics, string? PlainLyrics);

internal sealed class LyricsLibrary : IDisposable
{
    private readonly HttpClient http = new() { BaseAddress = new Uri("https://lrclib.net/"), Timeout = TimeSpan.FromSeconds(12) };
    private readonly Dictionary<string, (DateTimeOffset Time, LyricRecord? Result)> cache = new();

    public LyricsLibrary() => http.DefaultRequestHeaders.UserAgent.ParseAdd("Aftertone/1.0 (Windows desktop lyrics visualizer)");

    public async Task<LyricRecord?> FindAsync(MediaTrack track, CancellationToken token)
    {
        if (cache.TryGetValue(track.Key, out var saved) && DateTimeOffset.UtcNow - saved.Time < TimeSpan.FromMinutes(15))
            return saved.Result;

        var title = Uri.EscapeDataString(track.Title);
        var artist = Uri.EscapeDataString(track.Artist);
        LyricRecord? result = null;
        if (track.Duration is double duration && track.Artist.Length > 0)
        {
            var album = Uri.EscapeDataString(track.Album);
            var seconds = Math.Round(duration).ToString(CultureInfo.InvariantCulture);
            using var response = await http.GetAsync($"api/get-cached?track_name={title}&artist_name={artist}&album_name={album}&duration={seconds}", token);
            if (response.StatusCode != HttpStatusCode.NotFound)
            {
                response.EnsureSuccessStatusCode();
                result = await response.Content.ReadFromJsonAsync<LyricRecord>(cancellationToken: token);
            }
        }

        if (result is not { SyncedLyrics.Length: > 0 } && result?.Instrumental != true && track.Artist.Length > 0)
        {
            var matches = await http.GetFromJsonAsync<LyricRecord[]>($"api/search?track_name={title}&artist_name={artist}", token) ?? [];
            var candidate = matches
                .Where(record => SameText(record.TrackName, track.Title) && SameText(record.ArtistName, track.Artist))
                .Where(record => track.Duration is not double length || record.Duration is double size && Math.Abs(size - length) <= 5)
                .OrderByDescending(record => SameText(record.AlbumName, track.Album) && track.Album.Length > 0)
                .ThenBy(record => Math.Abs((record.Duration ?? 0) - (track.Duration ?? record.Duration ?? 0)))
                .ThenByDescending(record => !string.IsNullOrWhiteSpace(record.SyncedLyrics))
                .FirstOrDefault();
            if (result is null || !string.IsNullOrWhiteSpace(candidate?.SyncedLyrics)) result = candidate;
        }
        token.ThrowIfCancellationRequested();
        if (cache.Count >= 100) cache.Remove(cache.MinBy(entry => entry.Value.Time).Key);
        cache[track.Key] = (DateTimeOffset.UtcNow, result);
        return result;
    }

    private static bool SameText(string? left, string right) =>
        string.Equals(left?.Trim(), right.Trim(), StringComparison.OrdinalIgnoreCase);

    public void Dispose() => http.Dispose();
}
