using System.Collections.Concurrent;
using System.Globalization;
using System.Reflection;
using EventHorizon.Core;
using Microsoft.Web.WebView2.Core;

namespace EventHorizon;

/// <summary>
/// Everything the page asks for. The interface comes from inside the program, pictures of files come from Windows, and nothing
/// on the page ever comes from the internet.
/// </summary>
static class Pages
{
    public const string Origin = "https://event-horizon.invalid/";
    /// <summary>A film is handed over in pieces, so the file is never held open and can still be deleted while it is on screen.</summary>
    const int Piece = 4 << 20;

    static readonly Assembly Here = typeof(Pages).Assembly;
    static readonly ConcurrentDictionary<string, byte[]> Seen = new(StringComparer.OrdinalIgnoreCase);
    /// <summary>Making pictures is work for the whole PC, so only a few are made at a time.</summary>
    static readonly SemaphoreSlim Busy = new(5);
    const string Rules = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'";

    public static void Serve(CoreWebView2 core, CoreWebView2Environment environment, Library library)
    {
        core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
        core.WebResourceRequested += async (_, a) =>
        {
            CoreWebView2WebResourceResponse Answer(int status, string type, Stream? body, string more = "") =>
                environment.CreateWebResourceResponse(body, status, status is 200 or 206 ? "OK" : "No", $"Content-Type: {type}\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: {Rules}{(more.Length > 0 ? "\r\n" + more : "")}");
            var address = new Uri(a.Request.Uri);
            if (!a.Request.Uri.StartsWith(Origin, StringComparison.Ordinal) || a.Request.Method != "GET") { a.Response = Answer(403, "text/plain", null); return; }
            string name = address.AbsolutePath.TrimStart('/');
            if (name is not ("thumb" or "media"))
            {
                var file = Asset(name.Length == 0 ? "index.html" : name);
                a.Response = file is null ? Answer(404, "text/plain", null) : Answer(200, TypeOf(name), file, "Cache-Control: no-cache");
                return;
            }
            string path = Uri.UnescapeDataString(address.Query.TrimStart('?').Split('&').FirstOrDefault(p => p.StartsWith("p=", StringComparison.Ordinal))?[2..] ?? "");
            string? range = a.Request.Headers.Contains("Range") ? a.Request.Headers.GetHeader("Range") : null;
            var hold = a.GetDeferral();
            try
            {
                if (!library.MayShow(path, out bool online)) { a.Response = Answer(404, "text/plain", null); return; }
                if (name == "thumb")
                {
                    // a list asks for many small ones, a page for one large one
                    bool small = address.Query.Contains("&s=1", StringComparison.Ordinal);
                    string kept = small ? path + "|s" : path;
                    if (!Seen.TryGetValue(kept, out var png))
                    {
                        await Busy.WaitAsync();
                        try { png = await Thumbnails.Of(path, small ? 200 : 720, onlyStored: online); } finally { Busy.Release(); }
                        if (Seen.Count > 400) Seen.Clear();
                        if (png is not null) Seen[kept] = png;
                    }
                    a.Response = png is null ? Answer(404, "text/plain", null) : Answer(200, "image/png", new MemoryStream(png));
                    return;
                }
                if (online) { a.Response = Answer(404, "text/plain", null); return; }
                var (bytes, from, length) = await Task.Run(() => Part(path, range));
                a.Response = Answer(range is null && bytes.Length == length ? 200 : 206, TypeOf(path), new MemoryStream(bytes), $"Accept-Ranges: bytes\r\nContent-Length: {bytes.Length}" + (range is null && bytes.Length == length ? "" : $"\r\nContent-Range: bytes {from}-{from + bytes.Length - 1}/{length}"));
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException) { a.Response = Answer(404, "text/plain", null); }
            finally { hold.Complete(); }
        };
    }

    static (byte[] Bytes, long From, long Length) Part(string path, string? range)
    {
        using var f = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16);
        long from = 0, to = f.Length - 1;
        if (range?.Replace("bytes=", "").Split('-') is [var a, var b])
        {
            if (a.Length == 0) from = Math.Max(0, f.Length - long.Parse(b, CultureInfo.InvariantCulture));
            else { from = long.Parse(a, CultureInfo.InvariantCulture); if (b.Length > 0) to = Math.Min(to, long.Parse(b, CultureInfo.InvariantCulture)); }
        }
        if (from > to) throw new IOException("There is nothing there.");
        // a whole picture has to arrive at once; a film can come in pieces
        var bytes = new byte[range is null && f.Length < 90 << 20 ? to - from + 1 : Math.Min(Piece, to - from + 1)];
        f.Position = from;
        int n = f.ReadAtLeast(bytes, bytes.Length, throwOnEndOfStream: false);
        return (n == bytes.Length ? bytes : bytes[..n], from, f.Length);
    }

    static Stream? Asset(string name)
    {
#if DEBUG
        if (Environment.GetEnvironmentVariable("EVENT_HORIZON_UI") is { } folder && Path.GetFullPath(Path.Join(folder, name)) is var file && file.StartsWith(Path.GetFullPath(folder), StringComparison.OrdinalIgnoreCase) && File.Exists(file)) return new MemoryStream(File.ReadAllBytes(file));
#endif
        return Here.GetManifestResourceStream("ui/" + name.Replace('/', '\\')) ?? Here.GetManifestResourceStream("ui/" + name);
    }

    static string TypeOf(string name) => Path.GetExtension(name).ToLowerInvariant() switch
    {
        ".html" or "" => "text/html; charset=utf-8", ".js" => "text/javascript; charset=utf-8", ".css" => "text/css; charset=utf-8", ".woff2" => "font/woff2",
        ".png" => "image/png", ".jpg" or ".jpeg" or ".jfif" => "image/jpeg", ".gif" => "image/gif", ".webp" => "image/webp", ".bmp" => "image/bmp", ".avif" => "image/avif", ".ico" => "image/x-icon", ".svg" => "image/svg+xml",
        ".mp4" or ".m4v" or ".mov" => "video/mp4", ".webm" or ".mkv" => "video/webm",
        ".mp3" => "audio/mpeg", ".wav" => "audio/wav", ".flac" => "audio/flac", ".ogg" or ".opus" => "audio/ogg", ".m4a" or ".aac" => "audio/mp4", _ => "application/octet-stream",
    };
}
