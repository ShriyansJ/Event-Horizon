using System.Text.RegularExpressions;
using EventHorizon.Core.Advice;
using EventHorizon.Core.Classify;
using EventHorizon.Core.Files;
using EventHorizon.Core.Index;
using EventHorizon.Core.Similar;
using EventHorizon.Core.Worlds;

namespace EventHorizon.Core;

/* The short version when the app opens, the drive at earlier moments, what is not used, what looks alike, and what has been cleaned up. */
public sealed partial class Library
{
    History? _history;
    LookSet? _looks;
    CancellationTokenSource? _looking;

    History Past_ => _history ??= new History(Path.Join(_folder, "history.json"));
    string LooksPath => Path.Join(_folder, "similar.json");
    LookSet Looks { get => _looks ??= LookSet.Load(LooksPath); set => _looks = value; }

    /* ---------- the short version ---------- */

    public Brief Brief(string root)
    {
        lock (_gate)
        {
            var d = Of(root);
            if (d.Index is not { } x) return new Brief(root, null, 0, [], 0, 0, null, null);
            uint now = Stamp.Now;
            var groups = AdviceFor(d);
            long safe = Planner.Choose(groups, long.MaxValue).Tiers.FirstOrDefault(t => t.Level == "safe")?.Items.Sum(i => i.Bytes) ?? 0;
            var (to, _, movable) = Movable(d);
            long move = to is null ? 0 : movable.Sum(s => s.Bytes);
            var earlier = Earlier(d);
            // about a month says most. With less behind it, whatever there is
            var with = earlier.Where(t => (x.ScannedUtc - t).TotalDays >= 20).OrderBy(t => Math.Abs((x.ScannedUtc - t).TotalDays - 30)).Select(t => (DateTime?)t).FirstOrDefault() ?? (earlier.Count > 0 ? earlier[^1] : null);
            if (with is not { } since || Snapshot.Load(d.File, since) is not { } then) return new Brief(root, null, 0, [], safe, move, to, null);
            long net = x.Size(0) - then.Used;
            var grew = Growth.Compare(x, then, d.Picker!, _known, Settings.Skip).Grew.Where(c => c.Row > 0 && !x.IsGone(c.Row) && c.Row != d.Picker!.BinRow && c.By >= 100L << 20).Take(3)
                .Select(c => Scenes.World(x, c.Row, c.Rest ? "Smaller things in " + c.Name : c.Name, x.Size(c.Row), _rules, now) with { By = c.By }).ToList();
            double days = (x.ScannedUtc - then.WhenUtc).TotalDays;
            int? full = null;
            // a few days say nothing about how fast a drive fills up
            if (days >= 7 && net > 1L << 30)
                try { double left = new DriveInfo(root).AvailableFreeSpace / (net / days); if (left < 730) full = (int)left; } catch (IOException) { /* it has just been taken out */ }
            return new Brief(root, then.WhenUtc, net, grew, safe, move, to, full);
        }
    }

    /* ---------- time travel ---------- */

    const int Frames = 40, Travellers = 24;

    /// <summary>The largest things on a drive at every scan that is still remembered, so that the page can go back and forth without asking again.</summary>
    public Past Past(string root)
    {
        lock (_gate)
        {
            var d = Of(root);
            if (d.Index is not { } x) return new Past(root, [], [], []);
            var times = Snapshot.All(d.File).Select(s => s.WhenUtc).Where(t => t < x.ScannedUtc && !Snapshot.Same(t, x.ScannedUtc)).Order().ToList();
            // with very many of them, evenly spread ones tell the same story. The first is always there
            if (times.Count > Frames) times = [.. Enumerable.Range(0, Frames).Select(i => times[i * (times.Count - 1) / (Frames - 1)]).Distinct()];
            var loaded = new Snapshot?[times.Count];
            Parallel.For(0, times.Count, i => loaded[i] = Snapshot.Load(d.File, times[i]));
            var then = loaded.OfType<Snapshot>().ToList();
            int n = then.Count + 1;
            uint now = Stamp.Now;
            var sizes = new Dictionary<string, (int Row, string Name, long[] Bytes)>(StringComparer.OrdinalIgnoreCase);
            string Rel(int row) => x.Path(row)[x.Root.Length..];
            foreach (var u in d.Picker!.Units)
            {
                if (u.Bytes < Snapshot.Least && u.Inner is null || !Settings.ShowHidden && x.Has(u.Row, NodeFlags.Hidden)) continue;
                var bytes = new long[n];
                string rel = Rel(u.Row);
                for (int i = 0; i < then.Count; i++) bytes[i] = Math.Max(0, then[i].Sizes.GetValueOrDefault(rel) - (u.Inner?.Sum(k => then[i].Sizes.GetValueOrDefault(Rel(k))) ?? 0));
                bytes[^1] = u.Bytes;
                sizes[rel] = (u.Row, u.Name, bytes);
            }
            // and what is no longer there: the topmost thing that went, unless it was only a part of something that is still there
            for (int i = 0; i < then.Count; i++)
                foreach (var (rel, size) in then[i].Sizes)
                {
                    if (sizes.TryGetValue(rel, out var known)) { if (known.Row < 0) known.Bytes[i] = size; continue; }
                    if (size < 50L << 20 || x.Find(x.Root + rel) is >= 0 and var row && !x.IsGone(row)) continue;
                    string up = Path.GetDirectoryName(rel) ?? "";
                    int above = up.Length == 0 ? 0 : x.Find(x.Root + up);
                    if (above < 0 || x.IsGone(above) || above > 0 && (d.Picker.UnitOf(above) is not null || Below(above, d.Picker.BinRow))) continue;
                    var bytes = new long[n];
                    bytes[i] = size;
                    sizes[rel] = (-1, Path.GetFileName(rel), bytes);
                }
            bool Below(int i, int bin) => bin > 0 && (i == bin || x.IsBelow(i, bin));
            var most = sizes.OrderByDescending(s => s.Value.Bytes.Max()).Take(Travellers).Select(s =>
            {
                var (row, name, bytes) = s.Value;
                if (row > 0) return new PastWorld(Scenes.World(x, row, name, bytes[^1], _rules, now), bytes);
                string path = x.Root + s.Key;
                int last = Array.FindLastIndex(bytes, b => b > 0);
                var kind = FileTypes.Of(Path.GetExtension(path));
                return new PastWorld(new World("gone:" + path, name, name, Path.GetDirectoryName(path) ?? x.Root, kind, kind == Category.Other, 0, 1, (int)(DateTime.UtcNow - then[last].WhenUtc).TotalDays) { Note = "No longer there" }, bytes);
            }).ToList();
            return new Past(root, [.. then.Select(t => t.WhenUtc), x.ScannedUtc], [.. then.Select(t => t.Used), x.Size(0)], most);
        }
    }

    /* ---------- what could live on another drive ---------- */

    (string? To, long Room, List<Suggestion> Items) Movable(Drive d)
    {
        // moving things onto the drive Windows is on would be the wrong way round
        if (d.Index is null || !_known.Windows.StartsWith(d.Root, StringComparison.OrdinalIgnoreCase)) return (null, 0, []);
        var other = Present().Where(o => o.DriveType == DriveType.Fixed && !o.Name.Equals(d.Root, StringComparison.OrdinalIgnoreCase)).OrderByDescending(o => o.AvailableFreeSpace).FirstOrDefault();
        if (other is null) return (null, 0, []);
        long room = other.AvailableFreeSpace;
        return (other.Name, room, new Advisor(d.Index, _known, d.Picker!, _rules, _copies).CouldMove(room));
    }

    View Moving(Drive d, uint now, int most)
    {
        var (to, room, items) = Movable(d);
        var bundles = items.Count == 0 ? new List<Bundle>() : [new Bundle("moveto", "", "", "moveto", items.Sum(i => i.Bytes), items.Count, [.. items.Select(i => Draw(d.Index!, i, _rules, now))])];
        return new View(d.Root, "moveto", "moveto", [.. bundles.SelectMany(b => b.Items).Take(most)]) { Bundles = bundles, Bytes = bundles.Sum(b => b.Bytes), Count = items.Count, Rows = bundles.SelectMany(b => b.Items).ToList(), To = to, Room = room };
    }

    /// <summary>The folder on the other drive that things from this one go to.</summary>
    static string PlaceFor(string root, string to) => Path.Join(to, $"Moved from {root[0]}");

    /// <summary>Moves things to the drive that has more room, into a folder that says where they came from.</summary>
    public async Task<Done> MoveAcross(string[] keys, nint owner)
    {
        if (keys.Length == 0) return new(nameof(Outcome.Missing), "It is no longer there.", [], 0);
        string root = Path.GetPathRoot(keys[0]) ?? "", folder;
        long room;
        lock (_gate)
        {
            var (to, free, _) = Movable(Of(root));
            if (to is null) throw new InvalidOperationException("There is no other drive to move it to.");
            (folder, room) = (PlaceFor(root, to), free);
        }
        TargetsOf(keys, out long bytes);
        if (bytes * 1.02 > room) return new(nameof(Outcome.Refused), $"{folder[..2]} does not have enough room for that.", [], 0);
        bool made = !Directory.Exists(folder);
        Directory.CreateDirectory(folder);
        try { return await Move(keys, folder, owner); }
        finally { if (made) try { Directory.Delete(folder); } catch (IOException) { /* something is in it now, as it should be */ } catch (UnauthorizedAccessException) { } }
    }

    /* ---------- what is not used ---------- */

    const int Idle = 90;

    View Unused(Drive d, uint now, int most)
    {
        var x = d.Index!;
        var use = LastUse.Read();
        var known = new List<World>();
        var silent = new List<World>();
        // a link opens a browser without Windows noting it, but what a program keeps for itself changes whenever it is used
        var busy = d.Picker!.Units.Where(u => u.Name.EndsWith(" data", StringComparison.OrdinalIgnoreCase) && Stamp.DaysAgo(x.FolderTouched(u.Row), now) < Idle).Select(u => u.Name[..^5]).ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var u in d.Picker!.Units)
        {
            if (u.Bytes < 50L << 20 || !_known.Installed.TryGetValue(x.Path(u.Row), out var p) || Support().IsMatch(p.Name) || x.IsGone(u.Row) || busy.Contains(p.Name) || busy.Contains(u.Name)) continue;
            var last = use.Of(p);
            int days = last is { } t ? Math.Max(0, (int)(DateTime.UtcNow - t).TotalDays) : Stamp.DaysAgo(x.FolderTouched(u.Row), now);
            if (days < Idle) continue;
            var w = Scenes.World(x, u.Row, u.Name, u.Bytes, _rules, now) with { Days = days, Note = last is null ? null : "opened", UsedUtc = last };
            (last is null ? silent : known).Add(w);
        }
        var bundles = new List<Bundle>();
        if (known.Count > 0) bundles.Add(new Bundle("idle", "Not opened in a while", "", "uninstall", known.Sum(w => w.Bytes), known.Count, [.. known.OrderByDescending(w => w.Bytes)]));
        if (silent.Count > 0 && use.Knows) bundles.Add(new Bundle("silent", "No sign of being opened", "", "uninstall", silent.Sum(w => w.Bytes), silent.Count, [.. silent.OrderByDescending(w => w.Bytes)]));
        var all = bundles.SelectMany(b => b.Items).OrderByDescending(w => w.Bytes).ToList();
        return new View(d.Root, "unused", "unused", [.. all.Take(most)]) { Bundles = bundles, Rows = all, Bytes = all.Sum(w => w.Bytes), Count = all.Count, Compared = use.Knows };
    }

    /// <summary>What other programs or the PC itself need. Nobody opens these, and that says nothing.</summary>
    [GeneratedRegex(@"redistributable|runtime|driver|\bsdk\b|updat|\.net\b|visual c\+\+|webview|helper|framework|service|chipset|firmware|\bcodec|extension|toolkit|build tools|update health|language pack|gaming ?services|\bfonts?\b|directx|speech pack|media ?engine|add-on|command center|cinemacolor|microsoft (store|edge)|remediation|device support|connector|documents$|installer$|install manager|antivirus|mcafee|norton|\bjdk\b|\bjre\b|^java\b|^python\b", RegexOptions.IgnoreCase)]
    private static partial Regex Support();

    /* ---------- what looks alike ---------- */

    View Similar(Drive d, uint now, int most)
    {
        var bundles = new List<Bundle>();
        var links = new List<string[]>();
        var top = new List<World>();
        foreach (var g in Looks.Groups)
        {
            var items = new List<World>();
            foreach (var path in g.Paths)
                if (_drives.TryGetValue(Path.GetPathRoot(path) ?? "", out var on) && on.Index is { } x && x.Find(path) is > 0 and var row && !x.IsGone(row))
                    items.Add(Scenes.World(x, row, x.Name(row), x.Size(row), _rules, now) with { Note = Looks.Of(path) is { Width: > 0 } l ? $"{l.Width} × {l.Height}" : null });
            if (items.Count < 2 || !items.Any(i => i.Key.StartsWith(d.Root, StringComparison.OrdinalIgnoreCase))) continue;
            bundles.Add(new Bundle("look:" + g.Paths[0], items[0].Name, g.Film ? "film" : "photo", "similar", items.Skip(1).Sum(i => i.Bytes), items.Count, items));
        }
        bundles.Sort((a, b) => b.Bytes.CompareTo(a.Bytes));
        foreach (var b in bundles)
            if (top.Count + b.Items.Count <= most) { top.AddRange(b.Items); links.AddRange(b.Items.Skip(1).Select(i => new[] { b.Items[0].Key, i.Key })); }
        return new View(d.Root, "similar", "similar", top) { Bundles = [.. bundles.Take(150)], Links = links, Bytes = bundles.Sum(b => b.Bytes), Count = bundles.Count, Compared = Looks.Checked, LookedUtc = Looks.Checked ? Looks.WhenUtc : null };
    }

    /// <summary>Looks at every photo and film for ones that are nearly the same. Only when it is asked for, because the first time can take a while.</summary>
    public async Task LookAlike()
    {
        if (_scanner is null) return;
        string[] files;
        CancellationTokenSource cancel;
        lock (_gate)
        {
            if (_looking is not null || _closing.IsCancellationRequested) return;
            files = [.. _drives.Values.Where(d => d.Index is not null).Select(d => d.File)];
            _looking = cancel = CancellationTokenSource.CreateLinkedTokenSource(_closing.Token);
        }
        Told?.Invoke("look", new { done = 0L, total = 0L });
        Scan.ScanLine end;
        bool held = false;
        try
        {
            await _oneScan.WaitAsync(cancel.Token);
            held = true;
            SaveNow();
            end = await _scanner.Run("--similar", new LookOrder(files, LooksPath, CopiesPath), l => Told?.Invoke("look", new { done = l.Bytes, total = l.Total }), cancel.Token);
        }
        catch (OperationCanceledException) { end = new Scan.ScanLine("cancelled"); }
        catch (Exception e) when (e is IOException or System.ComponentModel.Win32Exception or InvalidOperationException) { end = new Scan.ScanLine("failed") { Text = e.Message }; }
        finally
        {
            if (held) _oneScan.Release();
            lock (_gate) { _looking = null; if (!_closing.IsCancellationRequested) _looks = null; }
            cancel.Dispose();
        }
        if (!_closing.IsCancellationRequested) Told?.Invoke("looked", new { how = end.T, text = end.Text });
    }

    public void StopLooking() { lock (_gate) try { _looking?.Cancel(); } catch (ObjectDisposedException) { /* it has just finished */ } }

    /* ---------- looking through a folder ---------- */

    static readonly HashSet<string> Raw = new(StringComparer.OrdinalIgnoreCase) { ".heic", ".heif", ".tif", ".tiff", ".dng", ".cr2", ".cr3", ".nef", ".arw" };

    /// <summary>The photos and films in a folder and in the folders in it, for leafing through before anything goes.</summary>
    public Shots Shots(string folder, int most = 600)
    {
        lock (_gate)
        {
            var d = Holding(folder);
            if (d.Index is not { } x || x.Find(folder) is not (>= 0 and var row) || x.IsGone(row) || !x.IsFolder(row)) return new Shots(0, []);
            bool Shown(int c) => !x.IsFolder(c) && !x.Has(c, NodeFlags.OnlineOnly) && x.FileLength(c) > 8 << 10 && Path.GetExtension(x.Name(c)) is var e && (Pictures.Contains(e) && e is not (".ico" or ".svg") || Films.Contains(e) || Raw.Contains(e));
            var found = x.Below(row).Where(Shown).Take(20000).ToList();
            uint now = Stamp.Now;
            return new Shots(found.Count, [.. found.Take(most).Select(c => (Path: x.Path(c), Row: c)).OrderBy(c => c.Path, StringComparer.CurrentCultureIgnoreCase).Select(c => Scenes.World(x, c.Row, x.Name(c.Row), x.Size(c.Row), _rules, now))]);
        }
    }

    /* ---------- what has been cleaned up ---------- */

    public HistoryPage Cleaned() => Past_.Page(DateTime.UtcNow);
    public HistoryPage ForgetCleaned() { Past_.Clear(); return Cleaned(); }
}
