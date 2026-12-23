using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace EventHorizon.Core.Classify;

public enum PlaceKind { Game, App, StoreApp }

/// <summary>Something installed on this PC, and how to remove it properly.</summary>
/// <param name="Remove">A command line, a <c>steam:</c> link or a Store package name. Null when only Windows Settings can do it.</param>
public sealed record Place(string Path, string Name, PlaceKind Kind, string Source, string? Remove, string? Publisher = null)
{
    /// <summary>When the shop it came from says it was last played.</summary>
    public DateTime? PlayedUtc { get; init; }
}

/// <summary>
/// Where installed software and the user's own folders are. Read from the places Windows, Steam, Epic, GOG and Ubisoft keep their
/// own records, so a game is recognised by what it is and not guessed from its files.
/// </summary>
public sealed partial class KnownPlaces
{
    readonly Dictionary<string, Place> _places = new(StringComparer.OrdinalIgnoreCase);
    readonly HashSet<string> _userFolders = new(StringComparer.OrdinalIgnoreCase);

    public IReadOnlyDictionary<string, Place> Installed => _places;
    /// <summary>Desktop, Documents, Downloads and so on, wherever they have been moved to.</summary>
    public IReadOnlySet<string> UserFolders => _userFolders;
    public string Windows { get; } = Tidy(Environment.GetFolderPath(Environment.SpecialFolder.Windows));
    public string Profile { get; } = Tidy(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile));
    public string Local { get; } = Tidy(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData));
    public string Roaming { get; } = Tidy(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData));
    public string ProgramData { get; } = Tidy(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData));
    public string[] ProgramFiles { get; }
    public string Downloads { get; }
    public string Temp { get; }
    public string? OneDrive { get; }
    /// <summary>Every <c>steamapps\common</c> and the like: folders whose folders are games.</summary>
    public HashSet<string> GameLibraries { get; } = new(StringComparer.OrdinalIgnoreCase);

    KnownPlaces()
    {
        ProgramFiles = [.. new[] { Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86) }.Where(p => p != "").Select(Tidy).Distinct(StringComparer.OrdinalIgnoreCase)];
        Downloads = KnownFolder("374DE290-123F-4565-9164-39C4925E467B") ?? System.IO.Path.Join(Profile, "Downloads");
        Temp = Tidy(System.IO.Path.Join(Local, "Temp"));
        OneDrive = Environment.GetEnvironmentVariable("OneDrive") is { Length: > 3 } o ? Tidy(o) : null;
        foreach (var f in new[] { Environment.SpecialFolder.DesktopDirectory, Environment.SpecialFolder.MyDocuments, Environment.SpecialFolder.MyPictures, Environment.SpecialFolder.MyVideos, Environment.SpecialFolder.MyMusic, Environment.SpecialFolder.Favorites })
            if (Environment.GetFolderPath(f) is { Length: > 3 } p) _userFolders.Add(Tidy(p));
        _userFolders.Add(Downloads);
        foreach (var n in new[] { "Desktop", "Documents", "Downloads", "Pictures", "Videos", "Music", "Saved Games", "Contacts", "Favorites", "Links", "Searches", "3D Objects" }) _userFolders.Add(System.IO.Path.Join(Profile, n));
        if (OneDrive is not null) _userFolders.Add(OneDrive);
    }

    public static KnownPlaces Read()
    {
        var k = new KnownPlaces();
        foreach (var step in new Action[] { k.Programs, k.Steam, k.Epic, k.Gog, k.Ubisoft, k.StoreApps })
            try { step(); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.SecurityException or JsonException or ArgumentException) { /* that shop's records are missing or damaged: the rest still count */ }
        return k;
    }

    /// <summary>What is inside WindowsApps, which Windows will not list, for <see cref="Scan.Walker"/>.</summary>
    public Dictionary<string, string[]> HiddenFolders() =>
        _places.Values.Where(p => p.Kind == PlaceKind.StoreApp).GroupBy(p => System.IO.Path.GetDirectoryName(p.Path) ?? "", StringComparer.OrdinalIgnoreCase)
            .Where(g => g.Key.EndsWith("WindowsApps", StringComparison.OrdinalIgnoreCase))
            .ToDictionary(g => g.Key, g => g.Select(p => System.IO.Path.GetFileName(p.Path)).ToArray(), StringComparer.OrdinalIgnoreCase);

    public static string Tidy(string path)
    {
        path = path.Trim().Trim('"').Replace('/', '\\').TrimEnd('\\');
        return path.Length == 2 && path[1] == ':' ? path + "\\" : path;
    }

    static readonly string[] ForMe = [" for " + Environment.UserName, " for " + System.IO.Path.GetFileName(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile))];
    readonly Dictionary<string, string> _store = new(StringComparer.OrdinalIgnoreCase);
    static readonly HashSet<string> Generic = new(StringComparer.OrdinalIgnoreCase) { "Application", "App", "Apps", "bin", "DesktopIntegrations" };

    /// <summary>Folders many things share. No single program can own one, whatever its installer wrote down.</summary>
    bool IsShared(string path) =>
        path.Equals(Windows, StringComparison.OrdinalIgnoreCase) || path.StartsWith(Windows + "\\", StringComparison.OrdinalIgnoreCase)
        || new[] { ProgramData, Local, Roaming, Profile, System.IO.Path.Join(Local, "Programs"), System.IO.Path.Join(Local, "Microsoft"), System.IO.Path.GetDirectoryName(Local)! }.Contains(path, StringComparer.OrdinalIgnoreCase)
        || ProgramFiles.Any(f => path.Equals(f, StringComparison.OrdinalIgnoreCase) || path.Equals(System.IO.Path.Join(f, "Common Files"), StringComparison.OrdinalIgnoreCase))
        || _userFolders.Contains(path);

    void Add(Place p)
    {
        if (p.Path.Length < 4 || p.Name.Length == 0 || IsShared(p.Path)) return;
        // "Chrome\Application" and "Betternet\7.0.5" say less than the folder they are in
        while (p.Kind == PlaceKind.App && System.IO.Path.GetFileName(p.Path) is { } leaf && (Generic.Contains(leaf) || VersionOnly().IsMatch(leaf)) && System.IO.Path.GetDirectoryName(p.Path) is { Length: > 3 } up && !IsShared(up)) p = p with { Path = up };
        // one folder can be listed several times (every language of Office, say): the shortest name is the plainest. A game's own shop knows best.
        if (_places.TryGetValue(p.Path, out var old) && (old.Kind == PlaceKind.Game && p.Kind != PlaceKind.Game || old.Kind == p.Kind && old.Name.Length <= p.Name.Length))
        {
            if (old.PlayedUtc is null && p.PlayedUtc is not null) _places[p.Path] = old with { PlayedUtc = p.PlayedUtc };
            return;
        }
        _places[p.Path] = p;
    }

    void Programs()
    {
        foreach (var (hive, view) in new[] { (RegistryHive.LocalMachine, RegistryView.Registry64), (RegistryHive.LocalMachine, RegistryView.Registry32), (RegistryHive.CurrentUser, RegistryView.Default) })
        {
            using var root = RegistryKey.OpenBaseKey(hive, view);
            using var list = root.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall");
            foreach (var id in list?.GetSubKeyNames() ?? [])
            {
                using var e = list!.OpenSubKey(id);
                if (e?.GetValue("DisplayName") is not string name || e.GetValue("ParentKeyName") is string { Length: > 0 }) continue;
                string? remove = e.GetValue("UninstallString") as string;
                string? where = e.GetValue("InstallLocation") as string;
                bool steam = id.StartsWith("Steam App ", StringComparison.Ordinal);
                if (steam && string.IsNullOrWhiteSpace(where)) continue; // Steam's own records say where it is
                // many installers leave the location out, but the uninstaller or the icon sits in the same folder
                if (string.IsNullOrWhiteSpace(where)) where = FolderOf(remove) ?? FolderOf((e.GetValue("DisplayIcon") as string)?.Split(',')[0]);
                if (string.IsNullOrWhiteSpace(where) || !System.IO.Path.IsPathFullyQualified(Tidy(where))) continue;
                Add(new Place(Tidy(where), CleanName(name), steam ? PlaceKind.Game : PlaceKind.App, steam ? "Steam" : "Windows", steam ? "steam://uninstall/" + id[10..] : remove, e.GetValue("Publisher") as string));
            }
        }
    }

    static string? FolderOf(string? command)
    {
        if (string.IsNullOrWhiteSpace(command) || command.Contains("msiexec", StringComparison.OrdinalIgnoreCase)) return null;
        var m = ExePath().Match(command);
        if (!m.Success) return null;
        var dir = System.IO.Path.GetDirectoryName(m.Value);
        // "...\App\uninstall\unins000.exe" belongs to "...\App"
        if (dir is not null && System.IO.Path.GetFileName(dir) is { } leaf && (leaf.StartsWith("uninst", StringComparison.OrdinalIgnoreCase) || leaf.Equals("bin", StringComparison.OrdinalIgnoreCase))) dir = System.IO.Path.GetDirectoryName(dir);
        if (dir is null || dir.Contains(@"\Installer\", StringComparison.OrdinalIgnoreCase) || dir.Contains("Package Cache", StringComparison.OrdinalIgnoreCase) || dir.Contains("InstallShield", StringComparison.OrdinalIgnoreCase)) return null;
        return dir;
    }

    /// <summary>"Wireshark 4.4.3 x64" to "Wireshark": versions make names long and say nothing about space.</summary>
    static string CleanName(string name)
    {
        name = name.Trim();
        if (name.StartsWith("Uninstall ", StringComparison.OrdinalIgnoreCase)) name = name[10..];
        string s = name;
        for (string was = ""; was != s;) { was = s; s = Tail().Replace(s, "").TrimEnd(' ', ',', '-'); foreach (var me in ForMe) if (s.EndsWith(me, StringComparison.OrdinalIgnoreCase)) s = s[..^me.Length]; }
        return s.Length >= 3 ? s : name;
    }

    void Steam()
    {
        using var key = Registry.CurrentUser.OpenSubKey(@"Software\Valve\Steam");
        if (key?.GetValue("SteamPath") is not string home) return;
        home = Tidy(home);
        string lists = System.IO.Path.Join(home, "steamapps", "libraryfolders.vdf");
        var libraries = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { home };
        if (File.Exists(lists))
            foreach (Match m in VdfPath().Matches(File.ReadAllText(lists))) libraries.Add(Tidy(m.Groups[1].Value.Replace(@"\\", @"\")));
        foreach (var lib in libraries)
        {
            string apps = System.IO.Path.Join(lib, "steamapps");
            if (!Directory.Exists(apps)) continue;
            GameLibraries.Add(System.IO.Path.Join(apps, "common"));
            foreach (var file in Directory.EnumerateFiles(apps, "appmanifest_*.acf"))
            {
                var v = VdfPair().Matches(File.ReadAllText(file)).GroupBy(m => m.Groups[1].Value).ToDictionary(g => g.Key, g => g.First().Groups[2].Value, StringComparer.OrdinalIgnoreCase);
                if (v.TryGetValue("installdir", out var dir) && v.TryGetValue("name", out var name) && v.TryGetValue("appid", out var id))
                    Add(new Place(System.IO.Path.Join(apps, "common", dir), name, PlaceKind.Game, "Steam", "steam://uninstall/" + id) { PlayedUtc = v.TryGetValue("LastPlayed", out var played) && long.TryParse(played, out long at) && at is > 86400 and < 32503680000 ? DateTimeOffset.FromUnixTimeSeconds(at).UtcDateTime : null });
            }
        }
        Add(new Place(home, "Steam", PlaceKind.App, "Windows", System.IO.Path.Join(home, "uninstall.exe")));
    }

    void Epic()
    {
        string dir = System.IO.Path.Join(ProgramData, @"Epic\EpicGamesLauncher\Data\Manifests");
        if (!Directory.Exists(dir)) return;
        foreach (var file in Directory.EnumerateFiles(dir, "*.item"))
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(file));
            var r = doc.RootElement;
            if (r.TryGetProperty("InstallLocation", out var at) && r.TryGetProperty("DisplayName", out var name) && at.GetString() is { Length: > 3 } path)
                Add(new Place(Tidy(path), name.GetString() ?? "", PlaceKind.Game, "Epic Games", "com.epicgames.launcher://apps"));
        }
    }

    void Gog()
    {
        using var list = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\WOW6432Node\GOG.com\Games");
        foreach (var id in list?.GetSubKeyNames() ?? [])
        {
            using var e = list!.OpenSubKey(id);
            if (e?.GetValue("path") is string path && e.GetValue("gameName") is string name) Add(new Place(Tidy(path), name, PlaceKind.Game, "GOG", e.GetValue("uninstallCommand") as string));
        }
    }

    void Ubisoft()
    {
        using var list = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs");
        foreach (var id in list?.GetSubKeyNames() ?? [])
        {
            using var e = list!.OpenSubKey(id);
            if (e?.GetValue("InstallDir") is string path && Tidy(path) is var p) Add(new Place(p, System.IO.Path.GetFileName(p), PlaceKind.Game, "Ubisoft", "uplay://uninstall/" + id));
        }
    }

    void StoreApps()
    {
        using var list = Registry.CurrentUser.OpenSubKey(@"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages");
        foreach (var full in list?.GetSubKeyNames() ?? [])
        {
            using var e = list!.OpenSubKey(full);
            if (e?.GetValue("PackageRootFolder") is not string path || !path.Contains(@"\WindowsApps\", StringComparison.OrdinalIgnoreCase)) continue;
            string shown = Resolve(e.GetValue("DisplayName") as string ?? "", full) ?? PackageName(full);
            var parts = full.Split('_');
            _store.TryAdd(parts[0] + "_" + parts[^1], shown);
            Add(new Place(Tidy(path), shown, PlaceKind.StoreApp, "Microsoft Store", full));
        }
    }

    /// <summary>The name of a Store app from the folder its data is kept in, such as <c>Microsoft.WindowsCalculator_8wekyb3d8bbwe</c>.</summary>
    public string? StoreName(string family) => _store.GetValueOrDefault(family);

    /// <summary>Store apps often keep their name in a resource file. Windows can look it up.</summary>
    static unsafe string? Resolve(string name, string package)
    {
        if (name.Length > 0 && name[0] != '@' && !name.StartsWith("ms-resource", StringComparison.OrdinalIgnoreCase)) return name;
        if (name.Length == 0) return null;
        string ask = name[0] == '@' ? name : $"@{{{package}?{Rooted(name, package)}}}";
        Span<char> to = stackalloc char[260];
        fixed (char* p = to)
            if (SHLoadIndirectString(ask, p, (uint)to.Length, 0) != 0) return null;
        int end = to.IndexOf('\0');
        string found = new(to[..Math.Max(0, end)]);
        return found.Length > 0 && !found.Contains("ms-resource", StringComparison.OrdinalIgnoreCase) ? found : null;
    }

    static string Rooted(string resource, string package)
    {
        string key = resource["ms-resource:".Length..];
        return key.StartsWith("//", StringComparison.Ordinal) ? resource : key.Contains('/') ? $"ms-resource://{package.Split('_')[0]}/{key.TrimStart('/')}" : $"ms-resource://{package.Split('_')[0]}/Resources/{key}";
    }

    /// <summary>"Microsoft.WindowsCalculator_11.2_x64__8wekyb3d8bbwe" to "Windows Calculator".</summary>
    public static string PackageName(string full)
    {
        string s = full.Split('_')[0];
        int dot = s.LastIndexOf('.');
        if (dot > 0 && dot < s.Length - 3 && !char.IsDigit(s[dot + 1])) s = s[(dot + 1)..];
        return Humps().Replace(s, " ").Trim();
    }

    /// <summary>The installed thing a path is part of, if any.</summary>
    public Place? Owner(string path)
    {
        for (string? p = path; p is not null; p = System.IO.Path.GetDirectoryName(p)) if (_places.TryGetValue(p, out var place)) return place;
        return null;
    }

    static unsafe string? KnownFolder(string id)
    {
        var guid = new Guid(id);
        if (SHGetKnownFolderPath(&guid, 0x4000 /* do not check it exists */, 0, out nint p) != 0) return null;
        try { return Tidy(Marshal.PtrToStringUni(p)!); }
        finally { Marshal.FreeCoTaskMem(p); }
    }

    [LibraryImport("shlwapi.dll", StringMarshalling = StringMarshalling.Utf16)]
    private static unsafe partial int SHLoadIndirectString(string source, char* to, uint size, nint reserved);

    [LibraryImport("shell32.dll")]
    private static unsafe partial int SHGetKnownFolderPath(Guid* id, uint flags, nint token, out nint path);

    [GeneratedRegex("""[A-Za-z]:\\[^"<>|?*]*?\.exe""", RegexOptions.IgnoreCase)] private static partial Regex ExePath();
    [GeneratedRegex(@"""path""\s+""([^""]+)""", RegexOptions.IgnoreCase)] private static partial Regex VdfPath();
    [GeneratedRegex(@"""(\w+)""\s+""([^""]*)""")] private static partial Regex VdfPair();
    [GeneratedRegex(@"[\s,-]+\(?(v|version\s*)?\d+(\.\d+){1,4}[^\s)]*\)?$|[\s,]+\(?(x64|x86|64-bit|32-bit)( edition)?\)?$|\s*\((x64|x86|64-bit|user|current user|all users|\d+u\d+)\)$|\s*\((x64|x86) [a-z]{2}-[A-Z]{2}\)$|\s+-\s+[a-z]{2}-[a-z]{2}$", RegexOptions.IgnoreCase)] private static partial Regex Tail();
    [GeneratedRegex(@"^v?\d+(\.\d+)+(_\w+)?$", RegexOptions.IgnoreCase)] private static partial Regex VersionOnly();
    [GeneratedRegex(@"(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|\.")] private static partial Regex Humps();
}
