using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace EventHorizon.Core;

/// <summary>
/// Asks GitHub for the number of the newest version, and downloads its installer when the person asks for that. This is the only
/// thing the app ever does over the internet, and it sends nothing but the app's own name.
/// </summary>
/// <param name="elsewhere">Only for the checks: an address that stands in for GitHub.</param>
public sealed partial class Updates(HttpClient http, string? elsewhere = null)
{
    const string Project = "ShriyansJ/Event-Horizon", Installer = "Event-Horizon-Setup.exe";
    const long Largest = 400L << 20;
    static readonly TimeSpan Patience = TimeSpan.FromSeconds(30);

    string About => elsewhere is null ? $"https://api.github.com/repos/{Project}/releases/" : elsewhere + "about/";
    string Files => elsewhere is null ? $"https://github.com/{Project}/releases/download/" : elsewhere + "files/";

    /// <returns>For example <c>1.2.0</c>. Null when GitHub could not be reached or said something else.</returns>
    public async Task<string?> Latest(CancellationToken cancel = default)
    {
        try
        {
            using var said = await Ask("latest", cancel);
            return said?.RootElement is { ValueKind: JsonValueKind.Object } r && r.TryGetProperty("tag_name", out var tag) && tag.ValueKind == JsonValueKind.String && Number().Match(tag.GetString()!) is { Success: true } m ? m.Groups[1].Value : null;
        }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException or JsonException or IOException) { return null; }
    }

    /// <summary>
    /// Downloads the installer of one version into a folder. It has to be the very file that GitHub lists for that version, down to
    /// the last byte: anything else is deleted again.
    /// </summary>
    /// <returns>The checked file, held open so that nothing can change it before it runs. Its <c>Name</c> is where it is.</returns>
    /// <exception cref="IOException">With a message written for people.</exception>
    public async Task<FileStream> Fetch(string version, string folder, Action<long, long>? progress = null, CancellationToken cancel = default)
    {
        if (!Number().IsMatch(version)) throw new IOException("That is not a version of Event Horizon.");
        string tag = "v" + version.TrimStart('v'), file = Path.Join(folder, Installer);
        try
        {
            var (size, print) = await Listed(tag, cancel);
            Directory.CreateDirectory(folder);
            // the address is put together here, so nothing GitHub answers can lead anywhere else
            using (var q = Question(Files + tag + "/" + Installer))
            using (var a = await http.SendAsync(q, HttpCompletionOption.ResponseHeadersRead, cancel))
            {
                if (!a.IsSuccessStatusCode) throw new IOException("GitHub did not hand over the download. Try again later.");
                await using var from = await a.Content.ReadAsStreamAsync(cancel);
                await using var to = new FileStream(file, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 16, useAsync: true);
                var part = new byte[1 << 17];
                long done = 0;
                using var stuck = CancellationTokenSource.CreateLinkedTokenSource(cancel);
                while (true)
                {
                    stuck.CancelAfter(Patience);
                    int n = await from.ReadAsync(part, stuck.Token);
                    if (n == 0) break;
                    if ((done += n) > size) throw NotTheSame();
                    await to.WriteAsync(part.AsMemory(0, n), cancel);
                    progress?.Invoke(done, size);
                }
            }
            // read back from the disk, through the same handle that stays open until it runs
            var held = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 16, useAsync: true);
            try { if (held.Length != size || !CryptographicOperations.FixedTimeEquals(await SHA256.HashDataAsync(held, cancel), print)) throw NotTheSame(); }
            catch { held.Dispose(); throw; }
            return held;
        }
        catch (Exception e)
        {
            try { File.Delete(file); } catch (Exception x) when (x is IOException or UnauthorizedAccessException) { /* the next start clears the folder */ }
            if (cancel.IsCancellationRequested) throw new OperationCanceledException(cancel);
            if (e is HttpRequestException or OperationCanceledException or JsonException or HttpIOException) throw new IOException("The download stopped. Check the internet connection and try again.", e);
            throw;
        }
    }

    /// <summary>What GitHub says the installer of this version should be.</summary>
    async Task<(long Size, byte[] Print)> Listed(string tag, CancellationToken cancel)
    {
        using var said = await Ask("tags/" + tag, cancel) ?? throw new IOException("GitHub did not answer. Try again later.");
        if (said.RootElement is { ValueKind: JsonValueKind.Object } r && r.TryGetProperty("assets", out var l) && l.ValueKind == JsonValueKind.Array)
            foreach (var a in l.EnumerateArray())
                if (a.ValueKind == JsonValueKind.Object && a.TryGetProperty("name", out var n) && n.ValueKind == JsonValueKind.String && n.GetString() == Installer
                    && a.TryGetProperty("size", out var s) && s.ValueKind == JsonValueKind.Number && s.TryGetInt64(out long size) && size is > 0 and <= Largest
                    && a.TryGetProperty("digest", out var d) && d.ValueKind == JsonValueKind.String && Print().Match(d.GetString()!) is { Success: true } m)
                    return (size, Convert.FromHexString(m.Groups[1].Value));
        throw new IOException("GitHub does not list an installer that can be checked for this version, so nothing was downloaded.");
    }

    async Task<JsonDocument?> Ask(string what, CancellationToken cancel)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancel);
        limit.CancelAfter(TimeSpan.FromSeconds(12));
        using var q = Question(About + what);
        q.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/vnd.github+json"));
        using var a = await http.SendAsync(q, limit.Token);
        return a.IsSuccessStatusCode ? JsonDocument.Parse(await a.Content.ReadAsStringAsync(limit.Token)) : null;
    }

    static HttpRequestMessage Question(string address)
    {
        var q = new HttpRequestMessage(HttpMethod.Get, address);
        q.Headers.UserAgent.Add(new ProductInfoHeaderValue("Event-Horizon", null));
        return q;
    }

    static IOException NotTheSame() => new("The download is not the file that GitHub lists, so it was deleted. Nothing has changed.");

    public static bool IsNewer(string? version, string mine) => Version.TryParse(version, out var a) && Version.TryParse(mine, out var b) && a > b;

    /// <summary>The page about one version. Made here from a plain number, so nothing GitHub answers can lead anywhere else.</summary>
    public static string PageOf(string version) => Version.TryParse(version, out var v) ? $"https://github.com/{Project}/releases/tag/v{v}" : $"https://github.com/{Project}/releases";

    [GeneratedRegex(@"^v?(\d{1,4}\.\d{1,4}\.\d{1,4})\z")] private static partial Regex Number();
    [GeneratedRegex(@"^sha256:([0-9a-fA-F]{64})\z")] private static partial Regex Print();
}
