using System.Text.RegularExpressions;
using EventHorizon.Core.Classify;

namespace EventHorizon.Core.Files;

/// <summary>Turns what Windows and the game shops say about removing a program into something that can be started.</summary>
public static partial class Uninstaller
{
    public const string Settings = "ms-settings:appsfeatures";

    /// <summary>What the person will see: <c>shop</c> (Steam and the like), <c>settings</c> (the app list in Windows Settings) or <c>own</c> (the program's own uninstaller).</summary>
    public static string KindOf(Place p) => Start(p).File switch { Settings => "settings", var f when Link().IsMatch(f) => "shop", _ => "own" };

    public static (string File, string Arguments) Start(Place p)
    {
        string? c = p.Remove is null ? null : Environment.ExpandEnvironmentVariables(p.Remove).Trim();
        if (string.IsNullOrEmpty(c) || p.Kind == PlaceKind.StoreApp) return (Settings, "");
        if (Link().IsMatch(c)) return (c, "");
        // many installers register the command for changing the program where the one for removing it belongs
        if (Msi().Match(c) is { Success: true } m) return (Path.Join(Environment.SystemDirectory, "msiexec.exe"), "/X" + m.Groups[1].Value);
        if (c.StartsWith('"') && c.IndexOf('"', 1) is > 1 and var quote) return Real(c[1..quote], c[(quote + 1)..].Trim());
        // without quotes, the file is the longest beginning that exists
        for (int at = c.Length; at > 0; at = c.LastIndexOf(' ', at - 1))
            if (File.Exists(c[..at])) return (c[..at], c[at..].Trim());
        return (Settings, "");

        static (string, string) Real(string file, string arguments) => File.Exists(file) ? (file, arguments) : (Settings, "");
    }

    /// <summary>A link to the launcher that installed it, such as <c>steam://uninstall/440</c>.</summary>
    [GeneratedRegex(@"^(steam|uplay|com\.epicgames\.launcher)://", RegexOptions.IgnoreCase)]
    private static partial Regex Link();

    [GeneratedRegex(@"^""?(?:.*\\)?msiexec(?:\.exe)?""?\s+/[IX]\s*(\{[0-9A-F-]{36}\})", RegexOptions.IgnoreCase)]
    private static partial Regex Msi();
}
