using System.Text.RegularExpressions;
using EventHorizon.Core.Classify;
using EventHorizon.Core.Index;

namespace EventHorizon.Core.Worlds;

/// <summary>
/// Decides what counts as one thing. A drive's top folders say little ("Users", "Program Files"), and its files are far too many,
/// so this opens the folders that are only containers and keeps whole the ones a person would name: a game, a program, a folder of
/// videos, one big file. Together the units add up to everything that was scanned, and nothing is counted twice.
/// </summary>
public sealed partial class Picker
{
    /// <param name="Bytes">Its size without any other unit that lies inside it.</param>
    /// <param name="Inner">Rows inside it that are units of their own (the games inside Steam's folder).</param>
    public readonly record struct Unit(int Row, long Bytes, string Name, int[]? Inner);

    enum Role : byte { Auto, Open, Vendor, Whole, Skip }

    static readonly HashSet<string> Vendors = new(StringComparer.OrdinalIgnoreCase)
    {
        "Microsoft", "Google", "Mozilla", "Dell", "Adobe", "JetBrains", "Intel", "NVIDIA", "NVIDIA Corporation", "AMD", "HP", "Lenovo", "ASUS", "Apple", "Apple Computer", "Valve", "Autodesk",
        "Blackmagic Design", "Corsair", "Logitech", "Razer", "Oracle", "Epic", "Unity", "BraveSoftware", "Opera Software", "MySQL", "Sony", "Avid", "Affinity", "Wondershare",
    };

    static readonly Dictionary<string, string> Friendly = new(StringComparer.OrdinalIgnoreCase)
    {
        [".minecraft"] = "Minecraft", [".lunarclient"] = "Lunar Client", [".tlauncher"] = "TLauncher", ["curseforge"] = "CurseForge", [".vscode"] = "VS Code extensions", [".nuget"] = "NuGet packages",
        [".gradle"] = "Gradle", [".m2"] = "Maven packages", [".cargo"] = "Cargo", [".rustup"] = "Rust toolchains", [".docker"] = "Docker", [".android"] = "Android emulators", [".cache"] = "Command-line caches",
        ["pagefile.sys"] = "Page file", ["hiberfil.sys"] = "Hibernation file", ["swapfile.sys"] = "Swap file", ["MEMORY.DMP"] = "Crash memory dump", ["npm-cache"] = "npm cache", ["pip"] = "pip cache",
        ["D3DSCache"] = "Shader cache", ["ShaderCache"] = "shader cache", ["Opera GX Stable"] = "Opera GX", ["Opera Stable"] = "Opera", ["VisualStudio"] = "Visual Studio", ["EpicGamesLauncher"] = "Epic Games Launcher", ["FortniteGame"] = "Fortnite", ["Packages"] = "Store app data", ["Windows"] = "Windows",
    };

    readonly DriveIndex _x;
    readonly KnownPlaces _known;
    readonly Dictionary<int, Role> _roles = [];
    readonly Dictionary<int, string> _names = [];
    readonly HashSet<int> _above = [];
    readonly HashSet<int> _appData = [], _programs = [];
    readonly long _speck, _split;
    readonly List<Unit> _units = [];
    readonly Dictionary<int, int> _unitAt = [];

    /// <summary>Largest first.</summary>
    public IReadOnlyList<Unit> Units => _units;
    /// <summary>The drive's Recycle Bin, which is shown in its own orbit. 0 when there is none.</summary>
    public int BinRow { get; private set; }

    public Picker(DriveIndex x, KnownPlaces known)
    {
        (_x, _known) = (x, known);
        // below this a container is kept whole: nobody looks for a 20 MB folder in the overview
        _speck = Math.Max(20L << 20, x.Size(0) / 2000);
        _split = Math.Max(600L << 20, x.Size(0) / 120);
        Mark();
        Visit(0, 0);
        _units.Sort((a, b) => b.Bytes.CompareTo(a.Bytes));
        for (int u = 0; u < _units.Count; u++) _unitAt[_units[u].Row] = u;
    }

    public bool IsUnit(int row) => _unitAt.ContainsKey(row);

    /// <summary>The unit a row belongs to, or null for a folder that is only a container.</summary>
    public Unit? UnitOf(int row)
    {
        for (int i = row; i > 0; i = _x.Parent(i)) if (_unitAt.TryGetValue(i, out int u)) return _units[u];
        return null;
    }

    void Mark()
    {
        void Set(string? path, Role r) { if (path is not null && _x.Find(path) is >= 0 and var i) _roles[i] = r; }
        _roles[0] = Role.Open;
        Set(System.IO.Path.GetDirectoryName(_known.Profile), Role.Open);
        if (_x.Find(System.IO.Path.GetDirectoryName(_known.Profile) ?? "") is > 0 and var users)
            for (int u = _x.FirstChild(users), end = u + _x.ChildCount(users); u < end; u++)
            {
                if (!_x.IsFolder(u)) continue;
                _roles[u] = Role.Open;
                string home = _x.Path(u);
                foreach (var f in new[] { "Desktop", "Documents", "Downloads", "Pictures", "Videos", "Music", "AppData", @"AppData\Local", @"AppData\Roaming", @"AppData\LocalLow", @"AppData\Local\Programs", @"AppData\Local\Packages" }) Set(System.IO.Path.Join(home, f), Role.Open);
                foreach (var f in new[] { @"AppData\Local", @"AppData\Roaming", @"AppData\LocalLow" })
                    if (_x.Find(System.IO.Path.Join(home, f)) is > 0 and var data)
                    {
                        _appData.Add(data);
                        SetVendors(data);
                    }
                if (_x.Find(System.IO.Path.Join(home, @"AppData\Local\Temp")) is > 0 and var temp) { _roles[temp] = Role.Whole; _names[temp] = "Temporary files"; }
                if (_x.Find(System.IO.Path.Join(home, @"AppData\Local\Packages")) is > 0 and var packages) _appData.Add(packages);
            }
        foreach (var f in _known.UserFolders) Set(f, Role.Open);
        foreach (var f in _known.ProgramFiles) { Set(f, Role.Open); Set(System.IO.Path.Join(f, "WindowsApps"), Role.Open); if (_x.Find(f) is > 0 and var pf) { _programs.Add(pf); SetVendors(pf); } }
        Set(_known.ProgramData, Role.Open);
        if (_x.Find(_known.ProgramData) is > 0 and var pd) { _appData.Add(pd); SetVendors(pd); }
        Set(_known.Windows, Role.Whole);
        foreach (var g in _known.GameLibraries) { Set(g, Role.Open); Set(System.IO.Path.GetDirectoryName(g), Role.Open); }
        for (int c = _x.FirstChild(0), end = c + _x.ChildCount(0); c < end; c++)
        {
            string name = _x.Name(c);
            if (name.Equals("$Recycle.Bin", StringComparison.OrdinalIgnoreCase)) { _roles[c] = Role.Skip; BinRow = c; }
            else if (name is "XboxGames" or "Games" or "SteamLibrary" or "Epic Games" or "GOG Games" or "Riot Games") _roles[c] = Role.Open;
        }
        foreach (var p in _known.Installed.Values)
        {
            if (_x.Find(p.Path) is not (> 0 and var row)) continue;
            _roles[row] = Role.Whole;
            _names[row] = p.Name;
            for (int up = _x.Parent(row); up > 0 && _above.Add(up); up = _x.Parent(up)) { }
        }
    }

    void SetVendors(int folder)
    {
        for (int c = _x.FirstChild(folder), end = c + _x.ChildCount(folder); c < end; c++)
            if (_x.IsFolder(c) && _x.Size(c) > _speck && Vendors.Contains(_x.Name(c))) _roles[c] = Role.Vendor;
    }

    void Visit(int i, int depth)
    {
        if (_x.Has(i, NodeFlags.Removed)) return;
        var role = _roles.GetValueOrDefault(i);
        if (role == Role.Skip) return;
        if (!_x.IsFolder(i)) { _units.Add(new Unit(i, _x.Size(i), NameOf(i), null)); return; }
        bool holds = _above.Contains(i);
        if (role == Role.Whole || role == Role.Auto && holds && _x.Size(i) < _speck)
        {
            // something installed, with other installed things inside: Steam and its games
            var inner = new List<int>();
            if (holds) Inner(i, inner);
            long bytes = _x.Size(i);
            foreach (int k in inner) bytes -= _x.Size(k);
            _units.Add(new Unit(i, Math.Max(0, bytes), NameOf(i), inner.Count > 0 ? [.. inner] : null));
            foreach (int k in inner) Visit(k, depth + 1);
            return;
        }
        if (role is Role.Open or Role.Vendor || holds || ShouldSplit(i, depth))
        {
            for (int c = _x.FirstChild(i), end = c + _x.ChildCount(i); c < end; c++) Visit(c, role == Role.Open ? 0 : depth + 1);
            return;
        }
        _units.Add(new Unit(i, _x.Size(i), NameOf(i), null));
    }

    void Inner(int folder, List<int> found)
    {
        for (int c = _x.FirstChild(folder), end = c + _x.ChildCount(folder); c < end; c++)
        {
            if (!_x.IsFolder(c) || _x.Has(c, NodeFlags.Removed)) continue;
            if (_roles.GetValueOrDefault(c) == Role.Whole) found.Add(c);
            else if (_above.Contains(c)) Inner(c, found);
        }
    }

    /// <summary>
    /// A person's own folder is opened when that shows more than it hides: a few things inside hold most of it, and they have
    /// names of their own rather than "data" or "2024".
    /// </summary>
    bool ShouldSplit(int i, int depth)
    {
        if (depth >= 3 || _x.Size(i) < _split || InsidePrograms(i) || LooksLikeWindows(i) || (Category)_x.Category(i) is Category.Games) return false;
        long floor = _split / 2, shown = 0;
        int big = 0, plain = 0;
        for (int c = _x.FirstChild(i), end = c + _x.ChildCount(i); c < end && _x.Size(c) >= floor; c++)
        {
            if (_x.Has(c, NodeFlags.Removed)) continue;
            big++;
            shown += _x.Size(c);
            if (PlainName().IsMatch(_x.Name(c))) plain++;
        }
        return big >= 1 && plain == 0 && shown > _x.Size(i) * 0.7;
    }

    bool InsidePrograms(int i)
    {
        for (; i > 0; i = _x.Parent(i)) if (_appData.Contains(i) || _programs.Contains(i) || _x.Name(i).StartsWith('.')) return true;
        return false;
    }

    /// <summary>A copy of Windows left by an upgrade or on an old disk. In pieces it means nothing.</summary>
    bool LooksLikeWindows(int i)
    {
        if (_x.Name(i).StartsWith("Windows.old", StringComparison.OrdinalIgnoreCase)) return true;
        for (int c = _x.FirstChild(i), end = c + Math.Min(12, _x.ChildCount(i)); c < end; c++)
            if (_x.Name(c).Equals("System32", StringComparison.OrdinalIgnoreCase) ) return true;
        return false;
    }

    public string NameOf(int i)
    {
        if (_names.TryGetValue(i, out var known)) return known;
        string name = _x.Name(i);
        if (i == 0) return name;
        int up = _x.Parent(i);
        string shown = Friendly.GetValueOrDefault(name) ?? name;
        if (_x.IsFolder(i) && _appData.Contains(up) && _x.Name(up).Equals("Packages", StringComparison.OrdinalIgnoreCase)) return _names[i] = (_known.StoreName(name) ?? KnownPlaces.PackageName(name)) + " data";
        if (name.StartsWith("Windows.old", StringComparison.OrdinalIgnoreCase)) return _names[i] = "Old copy of Windows";
        if (_roles.GetValueOrDefault(up) == Role.Vendor)
        {
            string vendor = _x.Name(up);
            if (!name.Contains(vendor, StringComparison.OrdinalIgnoreCase) && vendor != "Opera Software") shown = vendor + " " + shown;
            up = _x.Parent(up);
        }
        if (_x.IsFolder(i) && _appData.Contains(up) && !(Friendly.ContainsKey(name) && name.StartsWith('.')) && !shown.EndsWith("cache", StringComparison.OrdinalIgnoreCase) && !shown.EndsWith("data", StringComparison.OrdinalIgnoreCase)) shown += " data";
        return _names[i] = shown;
    }

    [GeneratedRegex(@"^(v?\d[\d._-]*|[0-9a-f]{8,}|bin|obj|data|lib|libs|src|res|resources|assets|cache|files?|content|contents|common|temp|tmp|x64|x86|win32|win64|build|dist|out|target|node_modules|\.git|packages|versions?)$", RegexOptions.IgnoreCase)]
    private static partial Regex PlainName();
}
