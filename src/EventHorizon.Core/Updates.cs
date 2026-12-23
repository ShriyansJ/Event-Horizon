using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace EventHorizon.Core;

/// <summary>
/// Asks GitHub for the number of the newest version. This is the only thing the app ever sends over the internet, and it says
/// nothing but the app's own name. It never downloads or installs anything.
/// </summary>
public sealed partial class Updates(HttpClient http, string ask = Updates.Ask)
{
    const string Project = "ShriyansJ/Event-Horizon", Ask = $"https://api.github.com/repos/{Project}/releases/latest";

    /// <returns>For example <c>1.2.0</c>. Null when GitHub could not be reached or said something else.</returns>
    public async Task<string?> Latest(CancellationToken cancel = default)
    {
        try
        {
            using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancel);
            limit.CancelAfter(TimeSpan.FromSeconds(12));
            using var q = new HttpRequestMessage(HttpMethod.Get, ask);
            q.Headers.UserAgent.Add(new ProductInfoHeaderValue("Event-Horizon", null));
            q.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/vnd.github+json"));
            using var a = await http.SendAsync(q, limit.Token);
            if (!a.IsSuccessStatusCode) return null;
            using var said = JsonDocument.Parse(await a.Content.ReadAsStringAsync(limit.Token));
            return said.RootElement.ValueKind == JsonValueKind.Object && said.RootElement.TryGetProperty("tag_name", out var tag) && tag.ValueKind == JsonValueKind.String && Number().Match(tag.GetString()!) is { Success: true } m ? m.Groups[1].Value : null;
        }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException or JsonException or IOException) { return null; }
    }

    public static bool IsNewer(string? version, string mine) => Version.TryParse(version, out var a) && Version.TryParse(mine, out var b) && a > b;

    /// <summary>The page about one version. Made here from a plain number, so nothing GitHub answers can lead anywhere else.</summary>
    public static string PageOf(string version) => Version.TryParse(version, out var v) ? $"https://github.com/{Project}/releases/tag/v{v}" : $"https://github.com/{Project}/releases";

    [GeneratedRegex(@"^v?(\d{1,4}\.\d{1,4}\.\d{1,4})$")] private static partial Regex Number();
}
