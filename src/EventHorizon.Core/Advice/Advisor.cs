using System.Text.RegularExpressions;
using EventHorizon.Core.Classify;
using EventHorizon.Core.Duplicates;
using EventHorizon.Core.Files;
using EventHorizon.Core.Index;
using EventHorizon.Core.Worlds;

namespace EventHorizon.Core.Advice;

/// <summary>
/// Finds what could go and says why, and answers "is this safe to delete?" for anything on the drive. It only ever reads the
/// index. Nothing it suggests is chosen for the person, and nothing is suggested twice.
/// </summary>
public sealed partial class Advisor(DriveIndex x, KnownPlaces known, Picker picker, Protection protection, DuplicateSet duplicates)
{
    const long MB = 1L << 20, GB = 1L << 30;
    static readonly HashSet<string> CacheNames = new(StringComparer.OrdinalIgnoreCase)
    {
        "Cache", "Caches", "Code Cache", "GPUCache", "CachedData", "CachedExtensionVSIXs", "cache2", "startupCache", "ShaderCache", "GrShaderCache", "DXCache", "DxCache", "DxcCache", "GLCache", "D3DSCache", "npm-cache", "v3-cache", "http-cache", "INetCache",
    };
    static readonly HashSet<string> LogNames = new(StringComparer.OrdinalIgnoreCase) { "logs", "log", "crash-reports", "crash_reports", "CrashDumps", "crashdumps", "Crashes", "Crashpad" };
    static readonly HashSet<string> PackageNames = new(StringComparer.OrdinalIgnoreCase) { "node_modules" };

    readonly uint _now = Stamp.Now;
    readonly HashSet<int> _taken = [];
    /// <summary>What the person wants to keep, and the folders that hold any of it.</summary>
    readonly HashSet<int> _kept = [.. protection.Keep.Paths.Select(x.Find).Where(r => r > 0)], _holdsKept = Above(x, protection.Keep);

    static HashSet<int> Above(DriveIndex x, KeepList keep)
    {
        var above = new HashSet<int>();
        foreach (var p in keep.Paths) if (x.Find(p) is > 0 and var row) for (int i = x.Parent(row); i > 0 && above.Add(i); i = x.Parent(i)) { }
        return above;
    }

    int Days(uint t) => Stamp.DaysAgo(t, _now);

    /// <summary>The latest change anywhere inside. Strict, unlike <see cref="DriveIndex.FolderTouched"/>: used to be sure nothing is in use.</summary>
    uint Newest(int row)
    {
        uint t = x.Touched(row);
        if (x.IsFolder(row)) foreach (int c in x.Below(row)) t = Math.Max(t, x.Touched(c));
        return t;
    }

    bool Free(int row)
    {
        if (x.IsGone(row) || x.Has(row, NodeFlags.Link) || _holdsKept.Contains(row)) return false;
        for (int i = row; i > 0; i = x.Parent(i)) if (_taken.Contains(i) || _kept.Contains(i)) return false;
        return true;
    }

    Suggestion One(int row, string? note = null)
    {
        _taken.Add(row);
        string path = x.Path(row);
        return new Suggestion(path, picker.NameOf(row), Path.GetDirectoryName(path) ?? x.Root, x.Size(row), Days(x.FolderTouched(row)), (Category)x.Category(row), x.IsFolder(row), row, note) { Paths = [path] };
    }

    Suggestion? Many(string id, string name, int folder, List<int> rows, Category cat, string? note = null)
    {
        rows.RemoveAll(r => !Free(r));
        if (rows.Count == 0) return null;
        long bytes = 0;
        uint t = 0;
        foreach (int r in rows) { _taken.Add(r); bytes += x.Size(r); t = Math.Max(t, x.Touched(r)); }
        return new Suggestion("~" + id, name, x.Path(folder), bytes, Days(t), cat, true, folder, note) { Paths = [.. rows.Select(x.Path)] };
    }

    IEnumerable<int> Children(int folder)
    {
        for (int c = x.FirstChild(folder), end = c + x.ChildCount(folder); c < end; c++) if (!x.Has(c, NodeFlags.Removed)) yield return c;
    }

    /// <summary>
    /// What is old enough inside a folder of leftovers. When all of it is, that is the folder itself: some games write a hundred
    /// thousand crash reports, and each one would become its own entry in the Recycle Bin.
    /// </summary>
    IEnumerable<int> Aged(int folder, int days)
    {
        if (Days(Newest(folder)) >= days && !_holdsKept.Contains(folder)) return [folder];
        return Children(folder).Take(4000).Where(c => Days(Newest(c)) >= days).Take(400);
    }

    static string Labelled(string owner, string kind) => LogNames.Contains(owner) ? "Other logs" : owner.Contains(kind, StringComparison.OrdinalIgnoreCase) || owner.Contains("CrashDumps", StringComparison.OrdinalIgnoreCase) ? owner.Replace("CrashDumps", "Crash dumps") : $"{owner} {kind}";

    string OwnerName(int row)
    {
        string n = picker.UnitOf(row) is { } u ? u.Name : x.Name(x.Parent(row));
        return n.EndsWith(" data", StringComparison.Ordinal) ? n[..^5] : n;
    }

    public List<SuggestionGroup> Suggest(IReadOnlyList<(string Root, long Free)> otherDrives)
    {
        _taken.Clear();
        var groups = new List<SuggestionGroup>();
        void Add(string id, string title, string text, string act, IEnumerable<Suggestion?> items, int most = 40)
        {
            var list = items.OfType<Suggestion>().Where(i => i.Bytes > 0).OrderByDescending(i => i.Bytes).Take(most).ToList();
            if (list.Count > 0) groups.Add(new SuggestionGroup(id, title, text, act, list));
        }

        Add("temp", "Temporary files", "Programs left these behind and have not touched them for two weeks.", "recycle", Temporary());
        var (caches, logs) = CachesAndLogs();
        Add("cache", "Caches", "Copies that programs keep to save time. They make them again when they need them. Close the program first.", "recycle", caches);
        Add("logs", "Old logs", "Records of what programs did, more than two weeks old.", "recycle", logs);
        Add("dup", "Identical copies", "Each of these matches another file byte for byte. The other copy stays.", "recycle", Copies());
        Add("downloads", "Forgotten downloads", "In your Downloads folder and not changed for six months.", "recycle", Downloads());
        Add("unpacked", "Already unpacked", "These archives have a folder of the same name beside them.", "recycle", Unpacked());
        Add("installers", "Installers", "You only need these once, and can download them again.", "recycle", Installers());
        Add("packages", "Project packages", "Downloaded code for projects you have not touched in three months. Installing the project’s packages brings it back.", "recycle", Packages());
        Add("old", "Left alone for years", "Your own files and folders, not changed in over two years. Look before you choose.", "recycle", Old());
        Add("games", "Games you have not touched for a year", "You can install them again later. They are removed by the shop they came from, not from here.", "uninstall", Games());
        // moving things onto the drive Windows is on would be the wrong way round
        if (known.Windows.StartsWith(x.Root, StringComparison.OrdinalIgnoreCase) && otherDrives.Where(d => !d.Root.Equals(x.Root, StringComparison.OrdinalIgnoreCase)).OrderByDescending(d => d.Free).FirstOrDefault() is { Root: { } to, Free: > 0 and var room })
            Add("move", $"Could live on {to.TrimEnd('\\')}", $"Large and unchanged for a year. {to.TrimEnd('\\')} has room, and moving keeps them.", "move", Movable(room));
        Add("windows", "Windows can clear these", "They belong to Windows, so its own cleanup removes them safely.", "windows", Assisted());
        return groups;
    }

    IEnumerable<Suggestion?> Temporary()
    {
        if (x.Find(known.Temp) is > 0 and var temp)
            yield return Many("temp:" + x.Root, "Temporary files", temp, [.. Children(temp).Where(c => Days(Newest(c)) >= 14).Take(1500)], Category.Other);
        // some installers unpack into a folder with a random name at the top of the drive and never clean up
        foreach (int c in Children(0))
            if (x.IsFolder(c) && RandomName().IsMatch(x.Name(c)) && Free(c) && Days(Newest(c)) >= 60) yield return One(c, "An installer unpacked here and never cleaned up");
    }

    (List<Suggestion?> Caches, List<Suggestion?> Logs) CachesAndLogs()
    {
        var caches = new Dictionary<string, (int Folder, List<int> Rows)>();
        var logs = new Dictionary<string, (int Folder, List<int> Rows)>();
        var inside = new HashSet<int>();
        foreach (var area in new[] { known.Local, known.Roaming, known.Local + "Low" }) if (x.Find(area) is > 0 and var a) inside.Add(a);
        if (x.Find(known.Profile) is > 0 and var home) foreach (int c in Children(home)) if (x.IsFolder(c) && !x.Has(c, NodeFlags.Personal) && !x.Name(c).Equals("AppData", StringComparison.OrdinalIgnoreCase)) inside.Add(c);
        var todo = new Stack<int>(inside);
        while (todo.TryPop(out int f))
            foreach (int c in Children(f))
            {
                if (!x.IsFolder(c)) continue;
                // children are sorted, so the rest of this folder is smaller still
                if (x.Size(c) < 4 * MB) break;
                string name = x.Name(c);
                // a browser's "storage" is what websites saved, not a cache, even where a folder in it is called one
                if (name.Equals("storage", StringComparison.OrdinalIgnoreCase) || x.Path(c).Equals(known.Temp, StringComparison.OrdinalIgnoreCase)) continue;
                bool cache = CacheNames.Contains(name), log = !cache && LogNames.Contains(name);
                if (!cache && !log) { todo.Push(c); continue; }
                string owner = OwnerName(c);
                var to = cache ? caches : logs;
                if (!to.TryGetValue(owner, out var g)) to[owner] = g = (picker.UnitOf(c)?.Row ?? c, []);
                if (cache) g.Rows.Add(c); else g.Rows.AddRange(Aged(c, 14));
            }
        List<Suggestion?> Make(Dictionary<string, (int Folder, List<int> Rows)> from, string kind) =>
            [.. from.Select(g => Many(kind + ":" + g.Key + ":" + x.Root, Labelled(g.Key, kind == "cache" ? "cache" : "logs"), g.Value.Folder, g.Value.Rows, Category.Other)).Where(s => s is { Bytes: > 30 * MB })];
        return (Make(caches, "cache"), Make(logs, "logs"));
    }

    IEnumerable<Suggestion?> Copies()
    {
        foreach (var g in duplicates.Groups)
            foreach (var path in g.Extra)
                if (x.Find(path) is > 0 and var row && Free(row) && protection.Check(path).Guard == Guard.Free) yield return One(row, "Also in " + (Path.GetDirectoryName(g.Keep) ?? g.Keep)) with { Unsure = !DuplicateFinder.Careless(path, g.Keep, known) };
    }

    IEnumerable<Suggestion?> Downloads()
    {
        if (x.Find(known.Downloads) is not (> 0 and var d)) yield break;
        var small = new List<int>();
        foreach (int c in Children(d))
        {
            if (!Free(c) || x.Name(c).Equals("desktop.ini", StringComparison.OrdinalIgnoreCase) || x.Has(c, NodeFlags.OnlineOnly) || Days(Newest(c)) < 182) continue;
            if (x.Size(c) >= 25 * MB) yield return One(c); else small.Add(c);
        }
        yield return Many("downloads:" + x.Root, $"{small.Count} smaller downloads", d, small, Category.Other);
    }

    IEnumerable<int> PersonalFiles(long atLeast)
    {
        for (int i = 1; i < x.Length; i++)
            if ((x.Flags(i) & (NodeFlags.Folder | NodeFlags.Personal | NodeFlags.Removed | NodeFlags.OnlineOnly | NodeFlags.Link)) == NodeFlags.Personal && x.Size(i) >= atLeast) yield return i;
    }

    IEnumerable<Suggestion?> Unpacked() =>
        from i in PersonalFiles(10 * MB)
        where (Category)x.Category(i) == Category.Archive && UnpackedBeside(i) && Free(i) && protection.Check(x.Path(i)).Guard == Guard.Free
        select One(i);

    bool UnpackedBeside(int file)
    {
        string name = x.Name(file);
        if (Path.GetExtension(name).ToLowerInvariant() is not (".zip" or ".rar" or ".7z")) return false;
        string bare = Path.GetFileNameWithoutExtension(name);
        // the folder must hold about as much as the archive, or it is something else with the same name
        return Children(x.Parent(file)).Any(c => x.IsFolder(c) && x.Name(c).Equals(bare, StringComparison.OrdinalIgnoreCase) && x.Size(c) >= x.Size(file) * 0.9);
    }

    IEnumerable<Suggestion?> Installers() =>
        from i in PersonalFiles(10 * MB)
        where IsInstaller(x.Name(i)) && Days(x.Touched(i)) >= 30 && Free(i) && protection.Check(x.Path(i)).Guard == Guard.Free
        select One(i);

    static bool IsInstaller(string name) => Path.GetExtension(name).ToLowerInvariant() is ".msi" or ".msixbundle" or ".appxbundle" || Path.GetExtension(name).Equals(".exe", StringComparison.OrdinalIgnoreCase) && InstallerName().IsMatch(name);

    IEnumerable<Suggestion?> Packages()
    {
        for (int i = 1; i < x.Length; i++)
            if ((x.Flags(i) & (NodeFlags.Folder | NodeFlags.Personal | NodeFlags.Removed)) == (NodeFlags.Folder | NodeFlags.Personal) && x.Size(i) >= 20 * MB && PackageNames.Contains(x.Name(i)) && Free(i)
                && !PackageNames.Contains(x.Name(x.Parent(i))) && Children(x.Parent(i)).Where(c => c != i).Select(c => Days(x.Touched(c))).DefaultIfEmpty(0).Min() >= 90)
            {
                var s = One(i);
                yield return s with { Name = x.Name(x.Parent(i)) + " packages" };
            }
    }

    IEnumerable<Suggestion?> Old() =>
        from u in picker.Units
        where u.Bytes >= 50 * MB && (x.Has(u.Row, NodeFlags.Personal) && (Category)x.Category(u.Row) != Category.Apps || x.Name(u.Row).StartsWith("Windows.old", StringComparison.OrdinalIgnoreCase)) && !x.Has(u.Row, NodeFlags.OnlineOnly) && Free(u.Row) && !HoldsTaken(u.Row) && Days(x.FolderTouched(u.Row)) >= 730 && protection.Check(x.Path(u.Row)).Guard == Guard.Free
        select One(u.Row);

    bool HoldsTaken(int folder) => x.IsFolder(folder) && _taken.Any(t => t > folder && x.IsBelow(t, folder));

    IEnumerable<Suggestion?> Games() =>
        from u in picker.Units
        where u.Bytes >= 300 * MB && known.Installed.TryGetValue(x.Path(u.Row), out var p) && p.Kind == PlaceKind.Game && Free(u.Row) && Days(x.FolderTouched(u.Row)) >= 365
        select One(u.Row, known.Installed[x.Path(u.Row)].Source);

    IEnumerable<Suggestion?> Movable(long room) =>
        from u in picker.Units
        where u.Bytes >= GB / 2 && u.Bytes * 1.2 < room && x.Has(u.Row, NodeFlags.Personal) && (Category)x.Category(u.Row) != Category.Apps && !InOneDrive(x.Path(u.Row)) && Free(u.Row) && Days(x.FolderTouched(u.Row)) >= 365 && protection.Check(x.Path(u.Row)).Guard == Guard.Free
        select One(u.Row);

    /// <summary>Everything of the person's own that is large, has not changed for three months and would fit on another drive. The largest first.</summary>
    /// <remarks>A folder at the top of a drive with a long number for a name was left by an installer, and is nobody's own.</remarks>
    public List<Suggestion> CouldMove(long room)
    {
        _taken.Clear();
        return [.. (from u in picker.Units
                    where u.Bytes >= GB / 4 && u.Bytes * 1.1 < room && !(x.Parent(u.Row) == 0 && x.Name(u.Row) is { Length: >= 16 } n && n.All(char.IsAsciiHexDigit)) && x.Has(u.Row, NodeFlags.Personal) && (Category)x.Category(u.Row) != Category.Apps && !InOneDrive(x.Path(u.Row)) && Free(u.Row) && Days(x.FolderTouched(u.Row)) >= 90 && protection.Check(x.Path(u.Row)).Guard == Guard.Free
                    select One(u.Row)).Take(60)];
    }

    IEnumerable<Suggestion?> Assisted()
    {
        foreach (var (path, name, note) in new[] { (@"Windows\SoftwareDistribution\Download", "Downloaded updates", "Already installed"), ("Windows.old", "Previous version of Windows", "Lets you go back to it"), ("$Windows.~BT", "Upgrade files", "Left by a Windows upgrade"), ("$Windows.~WS", "Upgrade files", "Left by a Windows upgrade"), (@"Windows\Temp", "Windows’ own temporary files", (string?)null) })
            if (x.Find(x.Root + path) is > 0 and var row && x.Size(row) >= 100 * MB && Free(row)) yield return One(row, note) with { Name = name };
    }

    /* ---------- is it safe to delete? ---------- */

    public Verdict Judge(int row)
    {
        string path = x.Path(row), name = x.Name(row);
        bool folder = x.IsFolder(row);
        if (name.ToLowerInvariant() is var n && x.Parent(row) == 0)
        {
            if (n == "pagefile.sys") return new("keep", "Keep it", "Windows uses this as extra memory and manages its size by itself.");
            if (n == "hiberfil.sys") return new("keep", "Keep it", "Windows saves your open work here when the PC hibernates and for a fast start.");
            if (n == "swapfile.sys") return new("keep", "Keep it", "Windows uses this for Store apps that are not in use.");
        }
        var rule = protection.Check(path);
        if (rule.Why == "windows") return new("keep", "Keep it", path.Contains(@"\SoftwareDistribution\Download", StringComparison.OrdinalIgnoreCase) || name.StartsWith("Windows.old", StringComparison.OrdinalIgnoreCase)
            ? "Windows made this, and its own cleanup can remove it: Settings, System, Storage." : "This is part of Windows, so the app leaves it alone.");
        if (rule.Why == "self") return new("keep", "Keep it", rule.Text);
        if (protection.Keep.Has(path)) return new("keep", "Keep it", "You put this on your keep list, so the app never suggests it.");
        if (protection.Keep.Inside(path) is { } kept) return new("think", "Think first", $"{Path.GetFileName(kept)}, which is on your keep list, is inside this folder.");
        var owner = known.Owner(path);
        if (owner is { Kind: PlaceKind.Game }) return new("uninstall", "Uninstall it instead", $"You can download {owner.Name} again{(owner.Source is "Windows" ? "" : " from " + owner.Source)}. Uninstalling it properly leaves nothing behind.");

        // the nearest folder that says what this is
        for (int i = row; i > 0; i = x.Parent(i))
        {
            string at = x.Name(i);
            if (!x.IsFolder(i)) continue;
            if (x.Path(i).Equals(known.Temp, StringComparison.OrdinalIgnoreCase)) return Days(Newest(row)) >= 14 ? new("safe", "Safe to delete", "A program left this here and has not touched it for two weeks.") : new("likely", "Probably safe", "This is temporary, but something used it in the last two weeks. Close your programs first.");
            if (x.Has(i, NodeFlags.Personal)) { if (PackageNames.Contains(at)) return new("safe", "Safe to delete", "Downloaded code for a project. Installing the project’s packages brings it back."); continue; }
            if (CacheNames.Contains(at)) return new("safe", "Safe to delete", $"A cache. {OwnerName(i)} makes it again when it needs it, and may be slower the first time.");
            if (LogNames.Contains(at)) return new("safe", "Safe to delete", "Records of what a program did. Only useful for finding out why it went wrong.");
        }
        if (rule.Guard == Guard.No)
            return owner is null || rule.Why != "program" ? new("keep", "Keep it", rule.Text)
                : new("uninstall", "Uninstall it instead", known.Installed.ContainsKey(path) ? "This is an installed program. Its own uninstaller removes it properly." : $"This is part of {owner.Name}. Uninstalling that removes it.");
        if (duplicates.GroupOf(path) is { } g && g.Paths.FirstOrDefault(p => !p.Equals(path, StringComparison.OrdinalIgnoreCase)) is { } twin)
            return DuplicateFinder.Careless(path, twin, known) || known.UserFolders.Any(f => path.StartsWith(f + "\\", StringComparison.OrdinalIgnoreCase)) ? new("safe", "Safe to delete", $"An identical copy is in {Path.GetDirectoryName(twin)}.")
                : new("think", "Think first", $"An identical copy is in {Path.GetDirectoryName(twin)}, but a program or a project may need it in both places.");
        if (x.Has(row, NodeFlags.OnlineOnly)) return new("think", "Think first", "This is only in OneDrive and takes no space on this PC. Deleting it deletes it everywhere.");
        if (rule.Guard == Guard.Ask)
            return new("think", "Think first", (Category)x.Category(row) == Category.Games ? $"{OwnerName(row)} keeps saves, worlds or settings here. Your progress could go with it." : owner is not null ? rule.Text : $"{OwnerName(row)} keeps settings and saved data here. Without it, it may reset or sign you out.");
        if (x.Parent(row) == 0 && folder && RandomName().IsMatch(name)) return new("likely", "Probably safe", "An installer unpacked its files here and never cleaned up.");
        if (name.StartsWith("Windows.old", StringComparison.OrdinalIgnoreCase)) return new("likely", "Probably safe", "An old copy of Windows. Check the Users folder inside for files you still want.");
        if (!folder && IsInstaller(name)) return new("likely", "Probably safe", "An installer. You only need it once, and can download it again.");
        if (!folder && UnpackedBeside(row)) return new("likely", "Probably safe", "There is a folder of the same name beside it, so it looks already unpacked.");
        if (InOneDrive(path)) return new("think", "Think first", "This is kept in OneDrive. Deleting it here deletes it from your other devices as well.");
        if (folder) return new("think", "Think first", x.Has(row, NodeFlags.Personal) ? "This is your own folder. Look inside before it goes." : (Category)x.Category(row) == Category.Games ? "A game keeps this here. Check for saves before it goes." : "Not one of your own folders. A program may still need it.");
        return new("think", "Think first", duplicates.Checked && x.FileLength(row) >= DuplicateFinder.Smallest && x.Has(row, NodeFlags.Personal)
            ? "This is your own file, and no identical copy was found on this PC." : "This is your own file. Check it before it goes.");
    }

    bool InOneDrive(string path) => known.OneDrive is { } o && path.StartsWith(o + "\\", StringComparison.OrdinalIgnoreCase);

    [GeneratedRegex("^[0-9a-f]{16,40}$", RegexOptions.IgnoreCase)] private static partial Regex RandomName();
    [GeneratedRegex(@"setup|install|redist|update|x64|x86|win(32|64|dows)", RegexOptions.IgnoreCase)] private static partial Regex InstallerName();
}
