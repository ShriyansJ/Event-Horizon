using System.Text;
using EventHorizon.Core.Advice;
using EventHorizon.Core.Classify;
using EventHorizon.Core.Duplicates;
using EventHorizon.Core.Files;
using EventHorizon.Core.Index;
using EventHorizon.Core.Native;
using EventHorizon.Core.Scan;
using EventHorizon.Core.Search;
using EventHorizon.Core.Worlds;

namespace EventHorizon.Core;

/// <summary>
/// Everything the app knows, and the only thing the interface talks to. It keeps the last scan of every drive in memory, answers
/// questions about them, keeps them right while files are deleted and moved, and runs new scans in the background.
/// </summary>
public sealed partial class Library : IDisposable
{
    sealed class Drive(string root)
    {
        public readonly string Root = root;
        public string File = "";
        public DriveIndex? Index;
        public Picker? Picker;
        public List<SuggestionGroup>? Advice;
        /// <summary>The comparison with an earlier scan that was asked for last.</summary>
        public (DateTime With, long Used, List<Change> Grew, List<Change> Shrank)? Growth;
        public bool Unsaved;
        public (string Path, string Sort, bool Down, string Find, int[] Rows)? Sorted;
    }

    readonly Lock _gate = new();
    readonly Dictionary<string, Drive> _drives = new(StringComparer.OrdinalIgnoreCase);
    readonly string _folder;
    KnownPlaces _known;
    Protection _rules;
    DuplicateSet _copies;
    readonly FileActions _actions;

    public Settings Settings { get; private set; }
    /// <summary>Tells the interface that something happened: a name, and what goes with it.</summary>
    public event Action<string, object?>? Told;

    /// <param name="folder">Where the app keeps its own files.</param>
    /// <param name="own">The folder the app runs from, which it must not delete.</param>
    public Library(string folder, string? own, ScanClient? scanner)
    {
        (_folder, _scanner) = (folder, scanner);
        _later = new Timer(_ => SaveNow());
        Directory.CreateDirectory(folder);
        Settings = Settings.Load(Path.Join(folder, "settings.json"));
        _known = KnownPlaces.Read();
        _rules = new Protection(_known, own, new KeepList(Settings.Keep));
        _actions = new FileActions(_rules);
        _copies = DuplicateSet.Load(CopiesPath);
        foreach (var d in Present()) _drives[d.Name] = new Drive(d.Name) { File = FileOf(d.Name) };
        Parallel.ForEach(_drives.Values, d => { d.Index = Load(d); if (d.Index is not null) d.Picker = new Picker(d.Index, _known); });
    }

    string CopiesPath => Path.Join(_folder, "duplicates.json");
    string FileOf(string root) => Path.Join(_folder, $"{root[0]}-{ShellApi.SerialOf(root):X8}.ehx");
    static DriveIndex? Load(Drive d) => IndexFile.Load(d.File) is { } x && x.Root.Equals(d.Root, StringComparison.OrdinalIgnoreCase) ? x : null;

    /// <summary>Drives that are part of this PC or plugged into it. Network drives are left out: nothing on them can be undone.</summary>
    static IEnumerable<DriveInfo> Present() => DriveInfo.GetDrives().Where(d => { try { return d.DriveType is DriveType.Fixed or DriveType.Removable && d.IsReady && d.TotalSize > 0 && !ShellApi.IsOnlyAName(d.Name); } catch (IOException) { return false; } catch (UnauthorizedAccessException) { return false; } });

    Drive Of(string root) => _drives.TryGetValue(root, out var d) ? d : throw new ArgumentException($"There is no drive {root}.");
    Drive Holding(string path) => Of(Path.GetPathRoot(path) ?? path);

    public List<DriveCard> Drives()
    {
        lock (_gate)
        {
            var here = Present().ToList();
            foreach (var d in here)
            {
                string file = FileOf(d.Name);
                if (_drives.TryGetValue(d.Name, out var known) && known.File == file) continue;
                var fresh = _drives[d.Name] = new Drive(d.Name) { File = file };
                fresh.Index = Load(fresh);
                if (fresh.Index is not null) fresh.Picker = new Picker(fresh.Index, _known);
            }
            foreach (var gone in _drives.Keys.Except(here.Select(d => d.Name), StringComparer.OrdinalIgnoreCase).ToList()) _drives.Remove(gone);
            return [.. here.Select(d =>
            {
                var x = _drives[d.Name].Index;
                bool system = _known.Windows.StartsWith(d.Name, StringComparison.OrdinalIgnoreCase);
                string label = d.VolumeLabel is { Length: > 0 } l ? l : d.DriveType == DriveType.Removable ? "Removable" : system ? "Windows" : "Local disk";
                return new DriveCard(d.Name, label, d.TotalSize, d.TotalFreeSpace, system, d.DriveType == DriveType.Removable, x?.ScannedUtc, x?.Partial ?? false, x?.DeniedFolders ?? 0,
                    x?.Size(0) ?? 0, x?.FileLength(0) ?? 0, x is null ? 0 : Math.Max(0, x.Length - x.FileLength(0)), x?.ByCategory ?? new long[7]);
            })];
        }
    }

    List<SuggestionGroup> AdviceFor(Drive d)
    {
        if (d.Advice is not null || d.Index is null) return d.Advice ?? [];
        var others = Present().Where(o => !o.Name.Equals(d.Root, StringComparison.OrdinalIgnoreCase) && o.DriveType == DriveType.Fixed).Select(o => (o.Name, o.AvailableFreeSpace)).ToList();
        return d.Advice = new Advisor(d.Index, _known, d.Picker!, _rules, _copies).Suggest(others);
    }

    static World Draw(DriveIndex x, Suggestion s, Protection rules, uint now)
    {
        if (s.Key.StartsWith('~')) return new World(s.Key, s.Name, "", s.In, s.Cat, true, s.Bytes, s.Count, s.Days) { Note = s.Note };
        return Scenes.World(x, s.Row, s.Name, s.Bytes, rules, now) with { Note = s.Note };
    }

    static bool Leftover(SuggestionGroup g) => g.Id is "temp" or "cache" or "logs";

    /* ---------- one screen ---------- */

    /// <param name="cat">Only this category.</param>
    /// <param name="folder">The folder to look inside, or null for the whole drive.</param>
    /// <param name="skip">How many of the largest to pass over: opening "smaller items" shows the next ones.</param>
    /// <param name="since">Which earlier scan What Grew compares with, or null for the usual one.</param>
    public View Open(string root, string section, int? cat = null, string? folder = null, int skip = 0, int most = Scenes.Most, DateTime? since = null)
    {
        most = Math.Clamp(most, 3, Scenes.Most);
        lock (_gate)
        {
            var d = Of(root);
            if (d.Index is not { } x) return new View(root, section, "none", []);
            uint now = Stamp.Now;
            if (folder is not null)
            {
                int row = x.Find(folder);
                if (row < 0 || x.IsGone(row)) row = 0;
                var inside = Scenes.Folder(x, row, d.Picker!, _rules, Settings.ShowHidden, skip, most);
                return new View(root, section, "folder:" + x.Path(row) + ":" + skip, inside.Worlds) { Bytes = inside.Bytes, Count = inside.Files, Crumbs = CrumbsTo(d, row) };
            }
            var bin = BinWorlds(d);
            switch (section)
            {
                case "large":
                    var big = Largest(x, 100).Select(r => Scenes.World(x, r, d.Picker!.NameOf(r), x.Size(r), _rules, now)).ToList();
                    long atLeast = 1L << 30, count = 0, bytes = 0;
                    for (int i = 1; i < x.Length; i++) if (x.Size(i) >= atLeast && !x.IsFolder(i) && !x.IsGone(i) && !InBin(x, i)) { count++; bytes += x.Size(i); }
                    return new View(root, section, "large", big.Take(most).ToList()) { Rows = big, Count = count, Bytes = bytes };
                case "apps":
                    var scene = Scenes.Drive(x, d.Picker!, _known, _rules, Settings.ShowHidden, skip, Category.Apps, most);
                    var rows = d.Picker!.Units.Where(u => (Category)x.Category(u.Row) == Category.Apps && u.Bytes > 1 << 20).Take(150).Select(u => Scenes.World(x, u.Row, u.Name, u.Bytes, _rules, now) with { Note = _known.Installed.TryGetValue(x.Path(u.Row), out var p) ? p.Source : null }).ToList();
                    return new View(root, section, "apps:" + skip, scene.Worlds) { Rows = rows, Count = scene.Files, Bytes = scene.Bytes };
                case "dup":
                    return Copies(d, now, most);
                case "grew":
                    return Grown(d, since, now, Math.Min(most, 9));
                case "similar":
                    return Similar(d, now, most);
                case "unused":
                    return Unused(d, now, most);
                case "moveto":
                    return Moving(d, now, most);
                case "temp":
                    var left = AdviceFor(d).Where(Leftover).ToList();
                    return Suggested(d, section, left, now, most);
                case "well":
                    return Suggested(d, section, AdviceFor(d), now, most);
                case "bin":
                    var deleted = RecycleBin.List(root).OrderByDescending(b => b.WhenUtc).Take(300).Select(b => Thrown(d, b)).ToList();
                    return new View(root, section, "bin", []) { Bin = bin, Rows = deleted, Count = RecycleBin.List(root).Count, Bytes = deleted.Sum(b => b.Bytes) };
                default:
                    var all = Scenes.Drive(x, d.Picker!, _known, _rules, Settings.ShowHidden, skip, (Category?)cat, most);
                    return new View(root, section, $"drive:{cat}:{skip}", all.Worlds) { Bytes = all.Bytes, Count = all.Files, Bin = skip == 0 && cat is null ? bin : [] };
            }
        }
    }

    static List<int> Largest(DriveIndex x, int most)
    {
        var best = new PriorityQueue<int, long>();
        for (int i = 1; i < x.Length; i++)
        {
            if (x.IsFolder(i) || best.Count == most && best.TryPeek(out _, out long least) && x.Size(i) <= least || x.Size(i) == 0 || x.IsGone(i) || InBin(x, i)) continue;
            if (best.Count == most) best.Dequeue();
            best.Enqueue(i, x.Size(i));
        }
        var rows = new List<int>();
        while (best.TryDequeue(out int r, out _)) rows.Add(r);
        rows.Reverse();
        return rows;
    }

    static bool InBin(DriveIndex x, int i) { while (x.Parent(i) != 0) i = x.Parent(i); return x.NameIs(i, "$Recycle.Bin"u8); }

    View Suggested(Drive d, string section, List<SuggestionGroup> groups, uint now, int most)
    {
        var bundles = groups.Select(g => new Bundle(g.Id, g.Title, g.Text, g.Act, g.Bytes, g.Items.Count, g.Items.Select(i => Draw(d.Index!, i, _rules, now)).ToList())).ToList();
        var top = bundles.SelectMany(b => b.Items).OrderByDescending(w => w.Bytes).DistinctBy(w => w.Key).Take(most).ToList();
        return new View(d.Root, section, section, top) { Bundles = bundles, Bytes = bundles.Where(b => b.Act == "recycle").Sum(b => b.Bytes), Count = bundles.Sum(b => b.Count), Compared = _copies.Checked };
    }

    View Copies(Drive d, uint now, int most)
    {
        var bundles = new List<Bundle>();
        var links = new List<string[]>();
        var top = new List<World>();
        foreach (var g in _copies.Groups.OrderByDescending(g => g.Size * g.Extra.Length))
        {
            var items = new List<World>();
            foreach (var path in g.Paths)
                if (_drives.TryGetValue(Path.GetPathRoot(path) ?? "", out var on) && on.Index is { } x && x.Find(path) is > 0 and var row && !x.IsGone(row))
                    items.Add(Scenes.World(x, row, x.Name(row), x.Size(row), _rules, now) with { Note = path == g.Keep ? "Oldest copy" : null });
            if (items.Count < 2 || !items.Any(i => i.Key.StartsWith(d.Root, StringComparison.OrdinalIgnoreCase))) continue;
            if (bundles.Count < 80) bundles.Add(new Bundle(g.Hash, items[0].Name, "", "copies", items.Skip(1).Sum(i => i.Bytes), items.Count, items));
            if (top.Count + items.Count <= most) { top.AddRange(items); links.AddRange(items.Skip(1).Select(i => new[] { items[0].Key, i.Key })); }
        }
        return new View(d.Root, "dup", "dup", top) { Bundles = bundles, Links = links, Bytes = bundles.Sum(b => b.Bytes), Count = bundles.Count, Compared = _copies.Checked };
    }

    /* ---------- the bin ---------- */

    World Thrown(Drive d, Deleted b)
    {
        int row = d.Index?.Find(b.Path) ?? -1;
        var cat = row > 0 ? (Category)d.Index!.Category(row) : b.Folder ? Category.Other : FileTypes.Of(Path.GetExtension(b.Name));
        return new World("bin:" + b.Id, b.Name, b.Name, b.From, cat, b.Folder, b.Bytes, 1, Math.Max(0, (int)(DateTime.UtcNow - b.WhenUtc).TotalDays));
    }

    List<World> BinWorlds(Drive d)
    {
        var all = RecycleBin.List(d.Root).OrderByDescending(b => b.Bytes).ToList();
        var shown = all.Take(all.Count <= 9 ? 9 : 8).Select(b => Thrown(d, b)).ToList();
        var rest = all.Skip(shown.Count).ToList();
        if (rest.Count > 0) shown.Add(new World("~bin", $"{rest.Count:N0} more deleted items", "", "", Category.Other, true, rest.Sum(b => b.Bytes), rest.Count, 0) { Group = true });
        return shown;
    }

    public Facts Facts(string root)
    {
        lock (_gate)
        {
            var d = Of(root);
            var bin = RecycleBin.List(root);
            if (d.Index is not { } x) return new Facts(root, 0, 0, 0, 0, bin.Sum(b => b.Bytes), bin.Count, RecycleBin.Space(root).Limit, 0, 0, _copies.Checked);
            int large = 0;
            for (int i = 1; i < x.Length; i++) if (x.Size(i) >= 1L << 30 && !x.IsFolder(i) && !x.IsGone(i) && !InBin(x, i)) large++;
            var advice = AdviceFor(d);
            long copies = _copies.Groups.Sum(g => g.Extra.Where(p => p.StartsWith(root, StringComparison.OrdinalIgnoreCase)).Select(x.Find).Where(r => r > 0 && !x.IsGone(r)).Sum(x.Size));
            return new Facts(root, large, x.ByCategory[(int)Category.Apps], copies, advice.Where(Leftover).Sum(g => g.Bytes), bin.Sum(b => b.Bytes), bin.Count, RecycleBin.Space(root).Limit, advice.Where(g => g.Act == "recycle").Sum(g => g.Bytes), NetGrowth(d), _copies.Checked);
        }
    }

    /// <summary>The treemap: for every category its largest items, so that the whole drive is on one screen.</summary>
    public List<MapPart> Map(string root)
    {
        lock (_gate)
        {
            var d = Of(root);
            if (d.Index is not { } x) return [];
            uint now = Stamp.Now;
            long least = x.Size(0) / 700;
            return [.. Enumerable.Range(0, 7).Select(c =>
            {
                var units = d.Picker!.Units.Where(u => x.Category(u.Row) == c && (Settings.ShowHidden || !x.Has(u.Row, NodeFlags.Hidden))).ToList();
                return new MapPart(c, units.Sum(u => u.Bytes), [.. units.Where(u => u.Bytes >= least).Take(24).Select(u => Scenes.World(x, u.Row, u.Name, u.Bytes, _rules, now))]);
            })];
        }
    }

    /* ---------- folders ---------- */

    static List<Crumb> CrumbsTo(Drive d, int row)
    {
        var list = new List<Crumb>();
        for (int i = row; ; i = d.Index!.Parent(i))
        {
            list.Add(new Crumb(i == 0 ? d.Root[..2] : d.Index!.Name(i), d.Index!.Path(i)));
            if (i == 0) break;
        }
        list.Reverse();
        return list;
    }

    /// <summary>What a folder really holds, a stretch at a time: some hold a hundred thousand files.</summary>
    /// <param name="sort"><c>size</c>, <c>name</c>, <c>age</c> or <c>type</c>.</param>
    public Listing List(string path, string sort, bool down, int from, int count, string? find)
    {
        lock (_gate)
        {
            var d = Holding(path);
            if (d.Index is not { } x) return new Listing(path, [], 0, 0, 0, 0, []);
            int folder = Math.Max(0, x.Find(path));
            while (folder > 0 && (x.IsGone(folder) || !x.IsFolder(folder))) folder = x.Parent(folder);
            string at = x.Path(folder), want = find?.Trim() ?? "";
            if (d.Sorted is not { } s || s.Path != at || s.Sort != sort || s.Down != down || s.Find != want)
            {
                var rows = Enumerable.Range(x.FirstChild(folder), x.ChildCount(folder)).Where(c => !x.Has(c, NodeFlags.Removed) && (Settings.ShowHidden || !x.Has(c, NodeFlags.Hidden)) && (want.Length == 0 || x.Name(c).Contains(want, StringComparison.OrdinalIgnoreCase)));
                var names = StringComparer.CurrentCultureIgnoreCase;
                var sorted = sort switch
                {
                    "name" => down ? rows.OrderBy(x.IsFolder).ThenByDescending(x.Name, names) : rows.OrderByDescending(x.IsFolder).ThenBy(x.Name, names),
                    "age" => down ? rows.OrderByDescending(x.FolderTouched) : rows.OrderBy(x.FolderTouched),
                    "type" => down ? rows.OrderByDescending(r => TypeKey(x, r), names).ThenBy(x.Name, names) : rows.OrderBy(r => TypeKey(x, r), names).ThenBy(x.Name, names),
                    _ => down ? rows.OrderByDescending(x.Size).ThenBy(x.Name, names) : rows.OrderBy(x.Size).ThenBy(x.Name, names),
                };
                d.Sorted = s = (at, sort, down, want, [.. sorted]);
            }
            uint now = Stamp.Now;
            long largest = 0;
            foreach (int r in s.Rows) largest = Math.Max(largest, x.Size(r));
            return new Listing(at, CrumbsTo(d, folder), s.Rows.Length, x.Size(folder), largest, from,
                [.. s.Rows.Skip(from).Take(Math.Clamp(count, 0, 400)).Select(r => Scenes.World(x, r, x.Name(r), x.Size(r), _rules, now) with { Note = ShellApi.TypeName(x.Name(r), x.IsFolder(r)) })]);
        }
    }

    static string TypeKey(DriveIndex x, int r) => x.IsFolder(r) ? "" : Path.GetExtension(x.Name(r));

    /* ---------- one thing ---------- */

    static readonly HashSet<string> Pictures = new(StringComparer.OrdinalIgnoreCase) { ".png", ".jpg", ".jpeg", ".jfif", ".gif", ".webp", ".bmp", ".avif", ".ico", ".svg" };
    static readonly HashSet<string> Films = new(StringComparer.OrdinalIgnoreCase) { ".mp4", ".m4v", ".mov", ".webm", ".mkv" };
    static readonly HashSet<string> Sounds = new(StringComparer.OrdinalIgnoreCase) { ".mp3", ".wav", ".flac", ".ogg", ".opus", ".m4a", ".aac" };
    static readonly HashSet<string> Texts = new(StringComparer.OrdinalIgnoreCase) { ".txt", ".log", ".md", ".json", ".xml", ".ini", ".cfg", ".csv", ".yml", ".yaml", ".toml", ".cs", ".js", ".ts", ".py", ".java", ".html", ".css", ".bat", ".ps1", ".sh" };

    public Detail Describe(string key)
    {
        lock (_gate)
        {
            uint now = Stamp.Now;
            if (key.StartsWith('~'))
            {
                foreach (var d in _drives.Values)
                    foreach (var s in (d.Advice ?? []).SelectMany(g => g.Items).Where(i => i.Key == key))
                    {
                        var parts = s.Paths.Select(d.Index!.Find).Where(r => r > 0 && !d.Index.IsGone(r)).OrderByDescending(d.Index.Size).ToList();
                        return new Detail(Draw(d.Index, s, _rules, now), "Several items")
                        {
                            Verdict = parts.Count > 0 ? new Advisor(d.Index, _known, d.Picker!, _rules, _copies).Judge(parts[0]) : null,
                            Contents = [.. parts.Take(8).Select(r => Scenes.World(d.Index, r, d.Index.Name(r), d.Index.Size(r), _rules, now))], Inside = parts.Count, Length = s.Bytes,
                        };
                    }
                throw new FileNotFoundException("That is no longer in the list.");
            }
            var on = Holding(key);
            var x = on.Index ?? throw new InvalidOperationException("This drive has not been scanned yet.");
            int row = x.Find(key);
            if (row <= 0 || x.IsGone(row)) throw new FileNotFoundException("It is no longer there.");
            string path = x.Path(row), name = x.Name(row);
            bool folder = x.IsFolder(row), online = x.Has(row, NodeFlags.OnlineOnly);
            var unit = on.Picker!.IsUnit(row) ? on.Picker.UnitOf(row) : null;
            var world = Scenes.World(x, row, on.Picker.NameOf(row), unit?.Bytes ?? x.Size(row), _rules, now);
            DateTime? created = null, modified = null;
            bool missing = true;
            try
            {
                FileSystemInfo f = folder ? new DirectoryInfo(path) : new FileInfo(path);
                if (missing = !f.Exists) { } else (created, modified) = (f.CreationTimeUtc, f.LastWriteTimeUtc);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { missing = false; }
            long length = 0, folders = 0;
            if (folder) foreach (int c in x.Below(row)) { if (x.IsFolder(c)) folders++; else length += x.FileLength(c); }
            else length = x.FileLength(row);
            var rule = _rules.Check(path);
            string ext = Path.GetExtension(name);
            string? preview = folder ? null : Pictures.Contains(ext) && length < 80 << 20 ? "image" : Films.Contains(ext) ? "video" : Sounds.Contains(ext) ? "audio" : Texts.Contains(ext) ? "text" : "thumb";
            // opening a file that is only online would download it, so ask Windows for the small picture it already has
            if (online && preview is not null) preview = "thumb";
            var inside = Enumerable.Range(x.FirstChild(row), x.ChildCount(row)).Where(c => !x.Has(c, NodeFlags.Removed)).ToList();
            return new Detail(world, ShellApi.TypeName(name, folder))
            {
                Length = length, Folders = folders, CreatedUtc = created, ModifiedUtc = modified, Missing = missing,
                Verdict = new Advisor(x, _known, on.Picker, _rules, _copies).Judge(row),
                Guard = rule.Guard.ToString().ToLowerInvariant(), GuardText = rule.Text,
                Preview = preview, Text = preview == "text" ? Beginning(path) : null,
                Contents = [.. inside.OrderByDescending(x.Size).Take(8).Where(c => x.Size(c) > 0).Select(c => Scenes.World(x, c, x.Name(c), x.Size(c), _rules, now))], Inside = inside.Count,
                Uninstall = _known.Installed.TryGetValue(path, out var place) ? Uninstaller.KindOf(place) == "shop" ? place.Source : Uninstaller.KindOf(place) : null,
                Copies = [.. (_copies.GroupOf(path)?.Paths ?? []).Where(p => !p.Equals(path, StringComparison.OrdinalIgnoreCase) && File.Exists(p))],
            };
        }
    }

    static string? Beginning(string path)
    {
        try
        {
            using var f = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            var b = new byte[3000];
            int n = f.ReadAtLeast(b, b.Length, throwOnEndOfStream: false);
            if (b.AsSpan(0, n).Contains((byte)0) && !(n > 1 && b[0] == 0xFF && b[1] == 0xFE)) return null;
            using var r = new StreamReader(new MemoryStream(b, 0, n), Encoding.UTF8, detectEncodingFromByteOrderMarks: true);
            return r.ReadToEnd().TrimEnd('\uFFFD');
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; }
    }

    /// <summary>True for a file the app has shown and may show a picture of.</summary>
    public bool MayShow(string path, out bool online)
    {
        lock (_gate)
        {
            online = false;
            if (!Path.IsPathFullyQualified(path) || !_drives.TryGetValue(Path.GetPathRoot(path) ?? "", out var d) || d.Index is not { } x || x.Find(path) is not (> 0 and var row) || x.IsFolder(row)) return false;
            online = x.Has(row, NodeFlags.OnlineOnly);
            return true;
        }
    }

    public (string File, string Arguments, string Name) UninstallerOf(string path)
    {
        lock (_gate)
        {
            if (!_known.Installed.TryGetValue(path, out var p)) throw new InvalidOperationException("That is not an installed program.");
            var (file, arguments) = Uninstaller.Start(p);
            return (file, arguments, p.Name);
        }
    }

    /* ---------- searching ---------- */

    public Answers Search(string text, string[] literal, int most)
    {
        lock (_gate)
        {
            var q = Query.Parse(text, literal, Settings.ExplorerUnits ? 1024 : 1000);
            var drives = _drives.Values.Where(d => d.Index is not null).ToList();
            Found Run(Query what) => Searcher.Run(what, [.. drives.Select(d => d.Index!)], _known, _copies, most, (x, r) => drives.First(d => d.Index == x).Picker!.IsUnit(r));
            var found = Run(q);
            // "holiday photos" can mean pictures of a holiday, but also the folder that is called exactly that
            if (q.Chips.Count > 0 && q.Terms.Count > 0 && !text.Contains('"'))
            {
                var called = Run(Query.Parse($"\"{text.Trim()}\""));
                if (found.Count == 0 && called.Count > 0) { found = called; q.Chips.Clear(); }
                else
                {
                    var exact = called.Hits.Where(h => Path.GetFileNameWithoutExtension(h.Drive.Name(h.Row)).Equals(text.Trim(), StringComparison.OrdinalIgnoreCase)).Take(2).ToList();
                    var rest = found.Hits.Where(h => !exact.Exists(e => e.Drive == h.Drive && e.Row == h.Row)).ToList();
                    int more = exact.Count + rest.Count - found.Hits.Count;
                    found = new Found([.. exact.Concat(rest).Take(most)], found.Count + more, found.Bytes);
                }
            }
            uint now = Stamp.Now;
            return new Answers(q.Chips, found.Count, found.Bytes, [.. found.Hits.Select(h => { var p = drives.First(d => d.Index == h.Drive).Picker!; return Scenes.World(h.Drive, h.Row, p.IsUnit(h.Row) ? p.NameOf(h.Row) : h.Drive.Name(h.Row), p.IsUnit(h.Row) ? p.UnitOf(h.Row)!.Value.Bytes : h.Drive.Size(h.Row), _rules, now); })]);
        }
    }

    public void Change(Settings settings)
    {
        lock (_gate)
        {
            bool kept = !settings.Keep.SequenceEqual(Settings.Keep);
            Settings = settings;
            settings.Save(Path.Join(_folder, "settings.json"));
            foreach (var d in _drives.Values) { d.Sorted = null; if (kept) d.Advice = null; }
            if (kept) _actions.Rules = _rules = _rules.With(new KeepList(settings.Keep));
        }
    }

    public void Dispose()
    {
        _closing.Cancel();
        SaveNow();
        _actions.Dispose();
        _later.Dispose();
    }
}
