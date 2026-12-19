using System.IO.Compression;
using System.Text;
using System.Text.RegularExpressions;
using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using YamlDotNet.Serialization;
using YamlDotNet.Serialization.NamingConventions;

namespace Aftertone;

internal sealed record LyricRecord(string? TrackName, string? ArtistName, string? AlbumName,
    double? Duration, bool Instrumental, string? SyncedLyrics, string? PlainLyrics,
    bool HasWordSync, string? Lyricsfile)
{
    public List<TimedLine>? TimedLines { get; set; }
    public string Source { get; init; } = "LRCLIB";

    public void ReadWords()
    {
        if (!HasWordSync || Lyricsfile is not { Length: > 0 and < 2000000 }) return;
        try
        {
            var parser = new DeserializerBuilder().WithNamingConvention(UnderscoredNamingConvention.Instance)
                .IgnoreUnmatchedProperties().Build();
            var document = parser.Deserialize<LyricDocument>(Lyricsfile);
            if (document?.Lines?.Any(line => line?.Words?.Any(w => w?.StartMs >= 0) == true) == true)
                TimedLines = document.Lines;
        }
        catch (YamlDotNet.Core.YamlException) { /* Use the LRC fallback. */ }
    }
}

internal sealed class LyricDocument
{
    public List<TimedLine>? Lines { get; set; }
}
internal class TimedWord
{
    public string? Text { get; set; }
    public int? StartMs { get; set; }
    public int? EndMs { get; set; }
}
internal sealed class TimedLine : TimedWord
{
    public List<TimedWord>? Words { get; set; }
}

internal sealed class LyricsLibrary : IDisposable
{
    private readonly HttpClient http = new(new HttpClientHandler { UseCookies = false })
        { BaseAddress = new Uri("https://lrclib.net/"), Timeout = TimeSpan.FromSeconds(12) };
    private readonly Dictionary<string, (DateTimeOffset Time, LyricRecord? Result)> cache = new();

    public LyricsLibrary() => http.DefaultRequestHeaders.UserAgent.ParseAdd("Aftertone/1.0 (Windows desktop lyrics visualizer)");

    public async Task<LyricRecord?> FindAsync(MediaTrack track, CancellationToken token)
    {
        if (cache.TryGetValue(track.Key, out var saved) && DateTimeOffset.UtcNow - saved.Time < TimeSpan.FromMinutes(15))
            return saved.Result;

        bool failed = false;
        async Task<LyricRecord?> Attempt(Func<MediaTrack, CancellationToken, Task<LyricRecord?>> lookup)
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
            timeout.CancelAfter(TimeSpan.FromSeconds(8));
            try { return await lookup(track, timeout.Token); }
            catch (Exception ex) when (ex is HttpRequestException or JsonException or IOException or OperationCanceledException or FormatException or InvalidDataException or OverflowException)
            {
                token.ThrowIfCancellationRequested();
                failed = true;
                return null;
            }
        }

        var candidates = await Task.WhenAll(Attempt(PrimaryAsync), Attempt(NetEaseAsync), Attempt(KugouAsync));
        // All three providers first enforce track identity and duration bounds.
        double Rank(LyricRecord item)
        {
            double delta = track.Duration is double expected && item.Duration is double actual
                ? Math.Abs(expected - actual) : 1;
            return (item.TimedLines != null ? 12 : HasTiming(item.SyncedLyrics) ? 8 : item.Instrumental ? 6 : 1)
                - delta * 1.15;
        }
        var result = candidates.OfType<LyricRecord>().OrderByDescending(Rank).FirstOrDefault();
        if (result?.Instrumental != true && result?.TimedLines == null && !HasTiming(result?.SyncedLyrics)
            && string.IsNullOrWhiteSpace(result?.PlainLyrics))
            result = await Attempt(PlainAsync) ?? result;
        token.ThrowIfCancellationRequested();
        if (failed && result == null) throw new HttpRequestException("Lyrics lookup incomplete");
        if (!failed || result != null)
        {
            if (cache.Count >= 100) cache.Remove(cache.MinBy(entry => entry.Value.Time).Key);
            cache[track.Key] = (DateTimeOffset.UtcNow, result);
        }
        return result;
    }

    private static bool HasTiming(string? lrc) => lrc != null &&
        System.Text.RegularExpressions.Regex.IsMatch(lrc, @"\[\d+:\d{1,2}(?:[.:]\d{1,3})?\][ \t]*\S");

    private sealed record Artist(string Name);
    private sealed record Song(long Id, string Name, double Duration, Artist[] Artists);
    private sealed record SearchResult(Song[]? Songs);
    private sealed record SearchResponse(SearchResult? Result);
    private sealed record TextResponse(string? Lyrics);

    private async Task<LyricRecord?> NetEaseAsync(MediaTrack track, CancellationToken token)
    {
        const string root = "https://music.163.com/api/";
        var query = Uri.EscapeDataString(track.Title + " " + track.Artist);
        using var request = new HttpRequestMessage(HttpMethod.Get, root + $"search/get?s={query}&type=1&limit=10&offset=0");
        request.Headers.Referrer = new Uri("https://music.163.com/");
        using var response = await http.SendAsync(request, token);
        response.EnsureSuccessStatusCode();
        var search = await response.Content.ReadFromJsonAsync<SearchResponse>(cancellationToken: token);
        var songs = search?.Result?.Songs ?? [];
        var match = songs.Where(song => SameText(song.Name, track.Title) &&
            (song.Artists?.Any(a => SameText(a.Name, track.Artist)) == true ||
             SameText(string.Join(", ", (song.Artists ?? []).Select(a => a.Name)), track.Artist)))
            .Where(song => track.Duration == null || Math.Abs(song.Duration / 1000 - track.Duration.Value) <= 4)
            .OrderBy(song => Math.Abs(song.Duration / 1000 - (track.Duration ?? 0))).FirstOrDefault();
        if (match == null) return null;
        var wordUrl = root + $"song/lyric/v1?id={match.Id}&lv=1&kv=1&tv=-1&yv=1&rv=1";
        try
        {
            using var detail = await http.GetFromJsonAsync<JsonDocument>(wordUrl, token);
            if (detail?.RootElement.ValueKind == JsonValueKind.Object &&
                detail.RootElement.TryGetProperty("yrc", out var yrc) && yrc.ValueKind == JsonValueKind.Object &&
                yrc.TryGetProperty("lyric", out var raw) && raw.ValueKind == JsonValueKind.String &&
                ParseKaraoke(raw.GetString()!, false) is { Count: > 0 } timed)
                return new(track.Title,track.Artist,track.Album,match.Duration/1000,false,null,null,true,null)
                    { Source = "NETEASE", TimedLines = timed };
        }
        catch (Exception ex) when (ex is HttpRequestException or JsonException) { /* Legacy LRC endpoint below. */ }
        var url = root + $"song/lyric?id={match.Id}&lv=-1&kv=-1&tv=-1";
        using var data = await http.GetFromJsonAsync<JsonDocument>(url, token);
        if (data == null || !data.RootElement.TryGetProperty("lrc", out var lrc) ||
            lrc.ValueKind != JsonValueKind.Object || !lrc.TryGetProperty("lyric", out var content) ||
            content.ValueKind != JsonValueKind.String || !HasTiming(content.GetString())) return null;
        return new LyricRecord(track.Title, track.Artist, track.Album, match.Duration/1000, false,
            content.GetString(), null, false, null) { Source = "NETEASE" };
    }

    internal static List<TimedLine> ParseKaraoke(string source, bool relative)
    {
        var lines = new List<TimedLine>();
        var pattern = relative ? @"<(\d+),(\d+),\d+>" : @"\((\d+),(\d+),\d+\)";
        foreach (var row in source.TrimStart('\uFEFF').Split('\n'))
        {
            var header = Regex.Match(row, @"^\[(\d+),(\d+)\]");
            if (!header.Success || !int.TryParse(header.Groups[1].Value, out var start) ||
                !int.TryParse(header.Groups[2].Value, out var length) || start > 86400000 || length > 600000) continue;
            var marks = Regex.Matches(row, pattern);
            var words = new List<TimedWord>();
            for (int i = 0; i < marks.Count; ++i)
            {
                var m = marks[i];
                if (!int.TryParse(m.Groups[1].Value, out var time) || time > 86400000 ||
                    !int.TryParse(m.Groups[2].Value, out var span) || span > 600000) continue;
                if (relative) time += start;
                var end = i+1 < marks.Count ? marks[i+1].Index : row.Length;
                var text = row[(m.Index+m.Length)..end];
                if (text.Length == 0) continue;
                // KRC syllables without a space belong to the same printed word.
                if (relative && words.Count>0 && !char.IsWhiteSpace(text[0]) &&
                    !char.IsWhiteSpace(words[^1].Text![^1]) && text[0] < 0x3000)
                {
                    words[^1].Text += text;
                    words[^1].EndMs = time+span;
                }
                else words.Add(new TimedWord { StartMs=time, EndMs=time+span, Text=text });
            }
            words.RemoveAll(w=>string.IsNullOrWhiteSpace(w.Text));
            if (words.Count==0) continue;
            lines.Add(new TimedLine { StartMs=start, EndMs=Math.Max(start+length,words[^1].EndMs??0),
                Text=string.Join(" ",words.Select(w=>w.Text!.Trim())), Words=words });
        }
        return lines.OrderBy(l=>l.StartMs).ToList();
    }

    private sealed record Candidate(JsonElement Id, string AccessKey, string Song, string Singer, JsonElement Duration);
    private sealed record Hits(Candidate[]? Candidates);
    private sealed record Download(string? Content);

    private async Task<LyricRecord?> KugouAsync(MediaTrack track, CancellationToken token)
    {
        const string root="https://lyrics.kugou.com/";
        var query=Uri.EscapeDataString(track.Artist+" - "+track.Title);
        var duration=track.Duration is double sec ? Math.Round(sec*1000).ToString(CultureInfo.InvariantCulture) : "";
        var response=await http.GetFromJsonAsync<Hits>(root+$"search?ver=1&man=yes&client=pc&keyword={query}&duration={duration}&hash=",token);
        var matches=from c in response?.Candidates ?? []
                    where c != null && SameText(c.Song,track.Title) && SameText(c.Singer,track.Artist)
                        && !string.IsNullOrEmpty(c.AccessKey) && long.TryParse(c.Id.ToString(),out _)
                    let length = int.TryParse(c.Duration.ToString(),out var ms) ? ms/1000d : 0
                    let delta = track.Duration is double expected ? Math.Abs(expected-length) : 0
                    where delta<=4
                    orderby delta
                    select (c,length);
        foreach (var (c,length) in matches.Take(2))
        {
            var key=Uri.EscapeDataString(c.AccessKey);
            var url=root+$"download?ver=1&client=pc&id={c.Id}&accesskey={key}&fmt=krc&charset=utf8";
            var download=await http.GetFromJsonAsync<Download>(url,token);
            if (download?.Content is not {Length: > 4 and < 2000000} content) continue;
            var data=Convert.FromBase64String(content);
            string raw;
            if (data.AsSpan().StartsWith("krc1"u8))
            {
                byte[] mask=[64,71,97,119,94,50,116,71,81,54,49,45,206,210,110,105];
                for(int i=4;i<data.Length;i++) data[i]^=mask[(i-4)%mask.Length];
                using var z=new ZLibStream(new MemoryStream(data,4,data.Length-4),CompressionMode.Decompress);
                byte[] buffer=new byte[2000000];
                int count=await z.ReadAtLeastAsync(buffer,buffer.Length,false,token);
                if(count==buffer.Length) continue;
                raw=Encoding.UTF8.GetString(buffer,0,count);
            }
            else raw=Encoding.UTF8.GetString(data);
            var timed=ParseKaraoke(raw,true);
            if(timed.Count>0 || HasTiming(raw))
                return new(track.Title,track.Artist,track.Album,length,false,timed.Count==0?raw:null,null,timed.Count>0,null)
                    { Source="KUGOU", TimedLines=timed.Count==0?null:timed };
        }
        return null;
    }


    private async Task<LyricRecord?> PlainAsync(MediaTrack track, CancellationToken token)
    {
        var url = $"https://api.lyrics.ovh/v1/{Uri.EscapeDataString(track.Artist)}/{Uri.EscapeDataString(track.Title)}";
        using var response = await http.GetAsync(url, token);
        if (response.StatusCode == HttpStatusCode.NotFound) return null;
        response.EnsureSuccessStatusCode();
        var data = await response.Content.ReadFromJsonAsync<TextResponse>(cancellationToken: token);
        if (string.IsNullOrWhiteSpace(data?.Lyrics)) return null;
        return new LyricRecord(track.Title, track.Artist, track.Album, track.Duration, false,
            null, data.Lyrics, false, null) { Source = "LYRICS.OVH" };
    }

    private async Task<LyricRecord?> PrimaryAsync(MediaTrack track, CancellationToken token)
    {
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

        result?.ReadWords();
        if (result?.TimedLines == null && result?.Instrumental != true && track.Artist.Length > 0)
        {
            LyricRecord[] matches;
            try
            {
                matches = await http.GetFromJsonAsync<LyricRecord[]>($"api/search?track_name={title}&artist_name={artist}", token) ?? [];
            }
            catch (Exception ex) when (result != null && ex is HttpRequestException or JsonException or TaskCanceledException)
            {
                matches = [];
            }
            var candidate = matches
                .Where(record => SameText(record.TrackName, track.Title) && SameText(record.ArtistName, track.Artist))
                .Where(record => track.Duration is not double length || record.Duration is double size && Math.Abs(size - length) <= 5)
                .OrderByDescending(record => record.HasWordSync && (track.Duration == null || Math.Abs((record.Duration ?? 0) - track.Duration.Value) <= 2))
                .ThenByDescending(record => SameText(record.AlbumName, track.Album) && track.Album.Length > 0)
                .ThenBy(record => Math.Abs((record.Duration ?? 0) - (track.Duration ?? record.Duration ?? 0)))
                .ThenByDescending(record => !string.IsNullOrWhiteSpace(record.SyncedLyrics))
                .FirstOrDefault();
            candidate?.ReadWords();
            if (result is null || candidate?.TimedLines != null ||
                (string.IsNullOrWhiteSpace(result.SyncedLyrics) && !string.IsNullOrWhiteSpace(candidate?.SyncedLyrics))) result = candidate;
        }
        if (result != null) result = result with { Lyricsfile = null };
        token.ThrowIfCancellationRequested();
        return result;
    }

    private static bool SameText(string? left, string right) =>
        string.Equals(left?.Trim(), right.Trim(), StringComparison.OrdinalIgnoreCase);

    public void Dispose() => http.Dispose();
}
