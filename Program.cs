using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Aftertone;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        ApplicationConfiguration.Initialize();
        Application.Run(new StageWindow());
    }
}

internal sealed class StageWindow : Form
{
    private const string Origin = "https://aftertone.invalid/";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private readonly WebView2 web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(8, 15, 17) };
    private readonly WindowsMedia media = new();
    private readonly LyricsLibrary library = new();
    private readonly System.Windows.Forms.Timer timer = new() { Interval = 500 };
    private bool polling;
    private readonly AudioMeter meter = new();
    private readonly System.Windows.Forms.Timer pulse = new() { Interval = 30 };
    private bool reactive;
    private bool fullscreen;
    private Rectangle previousBounds;
    private FormWindowState previousState;
    private CancellationTokenSource? lyricRequest;
    private string? postedTrackKey;

    public StageWindow()
    {
        Text = "Aftertone 2.0";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        BackColor = web.DefaultBackgroundColor;
        MinimumSize = new Size(520, 425);
        var desktop = Screen.PrimaryScreen?.WorkingArea.Size ?? new Size(1280, 800);
        Size = new Size(Math.Min(1236, desktop.Width), Math.Min(804, desktop.Height));
        StartPosition = FormStartPosition.CenterScreen;
        Controls.Add(web);
        Shown += async (_, _) => await LoadStage();
        FormClosed += (_, _) =>
        {
            timer.Dispose();
            pulse.Dispose();
            meter.Dispose();
            lyricRequest?.Cancel();
            library.Dispose();
            media.Dispose();
        };
        timer.Tick += async (_, _) => await Poll();
        pulse.Tick += (_, _) =>
        {
            var (bass, snap, bands) = meter.Read();
            if (bands != null) Post(new { type = "levels", bass, snap, bands });
        };
    }

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        var dark = 1;
        DwmSetWindowAttribute(Handle, 20, ref dark, sizeof(int));
    }

    private async Task LoadStage()
    {
        try
        {
            var profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Aftertone", "WebView-2");
            var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: profile);
            await web.EnsureCoreWebView2Async(environment);
            var core = web.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.AddWebResourceRequestedFilter(Origin + "*", CoreWebView2WebResourceContext.All);
            core.WebResourceRequested += (_, e) =>
            {
                var file = new Uri(e.Request.Uri).AbsolutePath.TrimStart('/');
                var type = file switch
                {
                    "" or "index.html" => "text/html",
                    "stage.css" or "kinetic.css" => "text/css",
                    "intelligence.js" or "stage.js" or "effects.js" or "direction.js" or "kinetic.js" => "text/javascript",
                    _ => null
                };
                var stream = type is null ? null : typeof(StageWindow).Assembly.GetManifestResourceStream("Web/" + (file == "" ? "index.html" : file));
                e.Response = stream is null
                    ? environment.CreateWebResourceResponse(null, 404, "Not Found", "")
                    : environment.CreateWebResourceResponse(stream, 200, "OK", $"Content-Type: {type}; charset=utf-8");
            };
            core.NavigationStarting += (_, e) => e.Cancel = e.Uri != Origin;
            core.NewWindowRequested += (_, e) => e.Handled = true;
            core.WebMessageReceived += async (_, e) =>
            {
                if (e.Source != Origin) return;
                try
                {
                    using var message = JsonDocument.Parse(e.WebMessageAsJson);
                    await HandleMessage(message.RootElement);
                }
                catch (Exception ex) when (ex is JsonException or InvalidOperationException or COMException)
                {
                    Post(new { type = "notice", message = "That action is unavailable for this player." });
                }
            };
            core.Navigate(Origin);
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, "Aftertone could not open its display. Check that Microsoft Edge WebView2 Runtime is installed.\n\n" + ex.Message,
                "Aftertone", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    private async Task HandleMessage(JsonElement message)
    {
        switch (message.GetProperty("type").GetString())
        {
            case "reactive":
                reactive = message.GetProperty("enabled").GetBoolean();
                UpdateMeter();
                break;
            case "ready":
                timer.Start();
                await Poll();
                break;
            case "fullscreen":
                ToggleFullscreen();
                break;
            case "exitFullscreen":
                if (fullscreen) ToggleFullscreen();
                break;
            case "pin":
                TopMost = !TopMost;
                Post(new { type = "pin", enabled = TopMost });
                break;
            case "cancelLyrics":
                lyricRequest?.Cancel();
                break;
            case "lyrics":
                await FindLyrics(message.GetProperty("id").GetInt32(), message.GetProperty("key").GetString());
                break;
            case "transport":
                if (message.GetProperty("key").GetString() != media.Latest?.Key) break;
                var action = message.GetProperty("action").GetString();
                var position = message.TryGetProperty("position", out var value) ? value.GetDouble() : 0;
                if (!await media.TransportAsync(action, position))
                    Post(new { type = "notice", message = "The player declined that action." });
                await Poll();
                break;
        }
    }

    private async Task FindLyrics(int id, string? key)
    {
        lyricRequest?.Cancel();
        var track = media.Latest;
        if (track is null || key != track.Key) return;
        using var request = new CancellationTokenSource();
        lyricRequest = request;
        try
        {
            var result = await library.FindAsync(track, request.Token);
            if (!request.IsCancellationRequested) Post(new { type = "lyrics", id, result });
        }
        catch (OperationCanceledException) when (request.IsCancellationRequested) { }
        catch (Exception ex) when (ex is HttpRequestException or JsonException or IOException or OperationCanceledException)
        {
            if (!request.IsCancellationRequested) Post(new { type = "lyrics", id, error = true });
        }
        finally
        {
            if (ReferenceEquals(lyricRequest, request)) lyricRequest = null;
        }
    }

    private void UpdateMeter()
    {
        bool wanted = reactive && media.Latest?.Playing == true;
        pulse.Enabled = meter.UpdateDevice(wanted);
        Post(new { type = "meter", available = !wanted || pulse.Enabled });
    }

    private async Task Poll()
    {
        if (polling || IsDisposed) return;
        polling = true;
        try
        {
            var track = await media.ReadAsync();
            UpdateMeter();
            var includeArtwork = track?.Key != postedTrackKey;
            postedTrackKey = track?.Artwork == null ? null : track.Key;
            if (track is not null && !includeArtwork) track = track with { Artwork = null };
            Post(new { type = "media", track });
        }
        catch (Exception ex) when (ex is COMException or InvalidOperationException or UnauthorizedAccessException)
        {
            postedTrackKey = null;
            Post(new { type = "media", track = (MediaTrack?)null, error = true });
        }
        finally { polling = false; }
    }

    private void Post<T>(T message)
    {
        if (!IsDisposed && !web.IsDisposed)
            web.CoreWebView2?.PostWebMessageAsJson(JsonSerializer.Serialize(message, JsonOptions));
    }

    private void ToggleFullscreen()
    {
        SuspendLayout();
        if (!fullscreen)
        {
            var monitor = Screen.FromControl(this);
            previousState = WindowState;
            previousBounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            WindowState = FormWindowState.Normal;
            FormBorderStyle = FormBorderStyle.None;
            Bounds = monitor.Bounds;
        }
        else
        {
            FormBorderStyle = FormBorderStyle.Sizable;
            Bounds = previousBounds;
            WindowState = previousState;
        }
        fullscreen = !fullscreen;
        ResumeLayout(true);
        Post(new { type = "fullscreen", enabled = fullscreen });
    }
}
