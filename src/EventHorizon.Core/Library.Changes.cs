using EventHorizon.Core.Classify;
using EventHorizon.Core.Duplicates;
using EventHorizon.Core.Files;
using EventHorizon.Core.Index;
using EventHorizon.Core.Scan;
using EventHorizon.Core.Worlds;

namespace EventHorizon.Core;

/* Changing files, and keeping what is on the screen true afterwards. */
public sealed partial class Library
{
    readonly ScanClient? _scanner;
    readonly CancellationTokenSource _closing = new();
    readonly SemaphoreSlim _oneScan = new(1);
    readonly Dictionary<string, CancellationTokenSource> _scans = new(StringComparer.OrdinalIgnoreCase);
    readonly HashSet<string> _running = new(StringComparer.OrdinalIgnoreCase);
    readonly HashSet<string> _again = new(StringComparer.OrdinalIgnoreCase);
    readonly Timer _later;
    CancellationTokenSource? _comparing;

    /// <summary>What a key stands for: itself, or every path behind a suggestion that covers several.</summary>
    List<Target> TargetsOf(IEnumerable<string> keys, out long bytes)
    {
        lock (_gate)
        {
            bytes = 0;
            var paths = new List<string>();
            foreach (var k in keys)
                if (!k.StartsWith('~')) paths.Add(k);
                else if (_drives.Values.SelectMany(d => d.Advice ?? []).SelectMany(g => g.Items).FirstOrDefault(i => i.Key == k) is { } s) paths.AddRange(s.Paths);
                else throw new InvalidOperationException("The list has changed since. Have another look at it.");
            var targets = new List<Target>();
            foreach (var p in paths.Distinct(StringComparer.OrdinalIgnoreCase))
            {
                var x = Holding(p).Index;
                int row = x?.Find(p) ?? -1;
                if (row > 0 && x!.IsGone(row)) continue;
                if (row > 0) { bytes += Math.Max(x!.Size(row), x.IsFolder(row) ? 0 : x.FileLength(row)); targets.Add(new Target(x.Path(row), x.IsFolder(row) ? -1 : x.FileLength(row), x.IsFolder(row) ? 0 : x.Modified(row))); }
                else targets.Add(new Target(p));
            }
            return targets;
        }
    }

    static Done Say(ActionResult r, long bytes) => new(r.Outcome.ToString(), r.Text, r.Gone, bytes);

    /// <param name="confirmed">The person has read and agreed to a question about exactly these items.</param>
    /// <param name="makeRoom">They have agreed that the oldest things in the bin may go to make room.</param>
    public async Task<Done> Recycle(string[] keys, bool confirmed, bool makeRoom, nint owner)
    {
        var targets = TargetsOf(keys, out long bytes);
        if (targets.Count == 0) return new(nameof(Outcome.Missing), "It is no longer there.", [], 0);
        return After(await _actions.Recycle(targets, bytes, confirmed, makeRoom, owner), bytes, "bin");
    }

    /// <summary>For identical files: each is compared, byte for byte, with one that is staying, right before it goes.</summary>
    public Task<Done> RecycleCopies(string[] paths, bool makeRoom, nint owner) => Copies(paths, "bin", (copy, keep) => _actions.RecycleCopy(copy, keep, makeRoom, owner));

    async Task<Done> Copies(string[] paths, string how, Func<Target, string, Task<ActionResult>> remove)
    {
        var gone = new List<string>();
        long bytes = 0;
        var leaving = paths.ToHashSet(StringComparer.OrdinalIgnoreCase);
        string text = "";
        foreach (var path in paths)
        {
            var target = TargetsOf([path], out long size).FirstOrDefault();
            if (target is null) continue;
            if (_copies.GroupOf(path)?.Paths.FirstOrDefault(p => !leaving.Contains(p) && File.Exists(p)) is not { } keep) { text = "At least one copy has to stay."; continue; }
            var r = await remove(target, keep);
            if (r.Outcome == Outcome.Done) { gone.AddRange(r.Gone); bytes += size; continue; }
            text = r.Text;
            if (r.Outcome is Outcome.TooBig or Outcome.BinFull) { After(new ActionResult(Outcome.Partly, text, gone), bytes, how); return new(r.Outcome.ToString(), text, gone, bytes); }
        }
        return After(new ActionResult(gone.Count == 0 ? Outcome.Failed : text.Length == 0 ? Outcome.Done : Outcome.Partly, text, gone), bytes, how);
    }

    /// <param name="copies">Of identical files, which are compared once more like on the way to the bin.</param>
    public async Task<Done> DeleteForGood(string[] keys, string[] copies, nint owner)
    {
        var done = new Done(nameof(Outcome.Done), "", [], 0);
        if (keys.Length > 0)
        {
            var targets = TargetsOf(keys, out long bytes);
            done = After(await _actions.DeleteForGood(targets, owner), bytes, "gone");
        }
        if (copies.Length == 0 || done.Outcome != nameof(Outcome.Done)) return done;
        var also = await Copies(copies, "gone", (copy, keep) => _actions.DeleteCopyForGood(copy, keep, owner));
        return also with { Gone = [.. done.Gone, .. also.Gone], Bytes = done.Bytes + also.Bytes };
    }

    public async Task<Done> Move(string[] keys, string folder, nint owner)
    {
        var targets = TargetsOf(keys, out long bytes);
        // on the same drive nothing is gained by it, so that is not worth remembering
        bool across = targets.Count > 0 && !string.Equals(Path.GetPathRoot(targets[0].Path), Path.GetPathRoot(folder), StringComparison.OrdinalIgnoreCase);
        var done = After(await _actions.Move(targets, folder, owner), bytes, across ? "moved" : null, folder);
        if (done.Gone.Count > 0)
        {
            ScanSoon(Path.GetPathRoot(folder)!);
            // the keep list is about the things on it, not about where they were
            string Now(string kept) => done.Gone.FirstOrDefault(g => kept.Equals(g, StringComparison.OrdinalIgnoreCase) || kept.StartsWith(g + "\\", StringComparison.OrdinalIgnoreCase)) is { } g ? Path.Join(folder, Path.GetFileName(g)) + kept[g.Length..] : kept;
            string[] kept = [.. Settings.Keep.Select(Now)];
            if (!kept.SequenceEqual(Settings.Keep)) Change(Settings with { Keep = kept });
        }
        return done;
    }

    /// <param name="how">What this is called in the history, or null when it does not belong there.</param>
    Done After(ActionResult r, long bytes, string? how, string? to = null)
    {
        if (r.Gone.Count == 0) return Say(r, 0);
        long moved = 0;
        lock (_gate)
        {
            foreach (var p in r.Gone)
            {
                var d = Holding(p);
                if (d.Index?.Find(p) is > 0 and var row && !d.Index.IsGone(row)) { moved += d.Index.Size(row); d.Index.Remove(row); }
                Stale(d);
            }
            bool Gone(string path) => _drives.TryGetValue(Path.GetPathRoot(path) ?? "", out var d) && d.Index is { } x && x.Find(path) is > 0 and var row && x.IsGone(row);
            _copies = _copies.Without(Gone);
        }
        SaveLater();
        if (how is not null) Past_.Add(how, Path.GetPathRoot(r.Gone[0]) ?? "", moved > 0 ? moved : bytes, r.Gone, to);
        return Say(r, moved > 0 ? moved : bytes);
    }

    /// <summary>What was worked out from the index no longer holds. The index itself does.</summary>
    void Stale(Drive d)
    {
        d.Unsaved = true;
        d.Advice = null;
        d.Sorted = null;
        d.Growth = null;
        if (d.Index is not null) d.Picker = new Picker(d.Index, _known);
    }

    /// <returns>Where it is now.</returns>
    public string Restore(string id)
    {
        long bytes = RecycleBin.List(Path.GetPathRoot(id) ?? "").FirstOrDefault(b => b.Id.Equals(id, StringComparison.OrdinalIgnoreCase))?.Bytes ?? 0;
        string to = Return(id);
        Past_.Add("back", Path.GetPathRoot(to) ?? "", bytes, [to]);
        return to;
    }

    string Return(string id)
    {
        string to = RecycleBin.Restore(id);
        lock (_gate)
        {
            var d = Holding(to);
            if (d.Index?.Find(to) is > 0 and var row && d.Index.Has(row, NodeFlags.Removed)) { d.Index.PutBack(row); Stale(d); }
            else ScanSoon(d.Root); // deleted before the last scan, so nothing is known about what is in it
        }
        SaveLater();
        return to;
    }

    /// <summary>Undoes a deletion: whatever was last thrown away from these places comes back.</summary>
    /// <returns>How many came back.</returns>
    public int PutBack(string[] paths)
    {
        int n = 0;
        foreach (var on in paths.GroupBy(p => Path.GetPathRoot(p) ?? "", StringComparer.OrdinalIgnoreCase))
        {
            var last = RecycleBin.List(on.Key).GroupBy(b => b.Path, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.MaxBy(b => b.WhenUtc)!, StringComparer.OrdinalIgnoreCase);
            var back = new List<string>();
            long bytes = 0;
            foreach (var p in on)
                if (last.TryGetValue(p, out var it))
                    try { back.Add(Return(it.Id)); bytes += it.Bytes; n++; } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { /* it is counted as not restored */ }
            Past_.Add("back", on.Key, bytes, back);
        }
        return n;
    }

    public void EmptyBin(string root, nint owner)
    {
        var before = RecycleBin.List(root);
        RecycleBin.Empty(root, owner);
        var left = RecycleBin.List(root);
        Past_.Add("emptied", root, before.Sum(b => b.Bytes) - left.Sum(b => b.Bytes), [.. before.ExceptBy(left.Select(b => b.Id), b => b.Id).OrderByDescending(b => b.Bytes).Select(b => b.Path)]);
        lock (_gate)
        {
            // what the scan counted inside the bin is gone too
            var d = Of(root);
            if (d.Index is not { } x || d.Picker!.BinRow is not (> 0 and var bin)) return;
            foreach (int c in Enumerable.Range(x.FirstChild(bin), x.ChildCount(bin)).ToList()) x.Remove(c);
            Stale(d);
        }
        SaveLater();
    }

    void SaveLater() => _later.Change(3000, Timeout.Infinite);

    void SaveNow()
    {
        lock (_gate)
        {
            // while a drive is being scanned its file belongs to the scanner
            var write = _drives.Values.Where(d => d is { Unsaved: true, Index: not null } && (_closing.IsCancellationRequested || !_running.Contains(d.Root))).ToList();
            try
            {
                foreach (var d in write) { IndexFile.Save(d.Index!, d.File); d.Unsaved = false; }
                if (write.Count > 0 && _copies.Checked) _copies.Save(CopiesPath);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { /* the disk is full or busy: the next scan writes it again */ }
        }
    }

    /* ---------- scanning ---------- */

    public bool Scanning { get { lock (_gate) return _scans.Count > 0; } }

    void ScanSoon(string root) { lock (_gate) _again.Add(root); }

    /// <summary>Starts anything that has to be looked at again because of a change. Called by the interface once things are calm.</summary>
    public void CatchUp()
    {
        string[] roots;
        lock (_gate) { roots = [.. _again]; _again.Clear(); }
        foreach (var r in roots) _ = Scan(r);
    }

    /// <summary>Drives whose last scan is older than this are scanned again, one after the other, and then compared for duplicates.</summary>
    public async Task Refresh(TimeSpan older, string? first)
    {
        List<string> roots;
        lock (_gate) roots = [.. _drives.Values.Where(d => d.Index is null || d.Index.Partial || DateTime.UtcNow - d.Index.ScannedUtc > older).Select(d => d.Root).OrderByDescending(r => r.Equals(first, StringComparison.OrdinalIgnoreCase)).ThenBy(r => r)];
        foreach (var r in roots) await Scan(r, compare: false);
        if (roots.Count > 0 || !_copies.Checked) await Compare();
    }

    public async Task Scan(string root, bool compare = true)
    {
        if (_scanner is null) return;
        CancellationTokenSource cancel;
        Drive d;
        lock (_gate)
        {
            if (_scans.ContainsKey(root) || _closing.IsCancellationRequested || !_drives.TryGetValue(root, out d!)) return;
            _scans[root] = cancel = CancellationTokenSource.CreateLinkedTokenSource(_closing.Token);
            _comparing?.Cancel();
        }
        ScanLine end;
        bool first = d.Index is null;
        Told?.Invoke("scan", new { drive = root, files = 0L, folders = 0L, bytes = 0L, at = root, first });
        await _oneScan.WaitAsync(CancellationToken.None);
        try
        {
            SaveNow();
            lock (_gate) _running.Add(root);
            end = cancel.IsCancellationRequested ? new ScanLine("cancelled") : await _scanner.Run("--scan", new ScanOrder(root, d.File, Settings.Skip, Live: first, KeepPartial: first), l =>
            {
                if (l.T == "worlds") Told?.Invoke("worlds", new { drive = root, worlds = l.Worlds });
                else Told?.Invoke("scan", new { drive = root, files = l.Files, folders = l.Folders, bytes = l.Bytes, at = l.At, first });
            }, cancel.Token);
            if (end.T == "saved")
            {
                // installed programs may have changed since the app started
                var known = KnownPlaces.Read();
                var x = IndexFile.Load(d.File);
                var picker = x is null ? null : new Picker(x, known);
                // the scan before this one, from a version that kept no history yet, is the first thing to compare with
                if (d.Index is { Partial: false } was && Snapshot.All(d.File).Count == 0) Remember(was, d.File);
                if (x is { Partial: false }) Remember(x, d.File);
                lock (_gate)
                {
                    _known = known;
                    _actions.Rules = _rules = _rules.With(known);
                    if (x is not null)
                    {
                        // anything deleted while the scan was running may have been read before it went
                        bool changed = d.Index is { } old && CarryOver(old, x);
                        (d.Index, d.Picker, d.Advice, d.Sorted, d.Growth) = (x, picker, null, null, null);
                        d.Unsaved = false;
                        if (changed) Stale(d);
                    }
                }
            }
        }
        catch (Exception e) when (e is IOException or System.ComponentModel.Win32Exception or InvalidOperationException) { end = new ScanLine("failed") { Text = e.Message }; }
        finally
        {
            _oneScan.Release();
            lock (_gate) { _scans.Remove(root); _running.Remove(root); }
            cancel.Dispose();
            if (!_closing.IsCancellationRequested) SaveLater();
        }
        if (_closing.IsCancellationRequested) return;
        Told?.Invoke("scanned", new { drive = root, how = end.T, text = end.Text, partial = d.Index?.Partial ?? false });
        if (compare && end.T == "saved") await Compare();
    }

    void Remember(DriveIndex x, string file)
    {
        try { Snapshot.Keep(file, Snapshot.Of(x, Settings.Skip)); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { /* What Grew has one scan less to compare with */ }
    }

    static bool CarryOver(DriveIndex old, DriveIndex fresh)
    {
        bool any = false;
        for (int i = 1; i < old.Length; i++)
            if (old.Has(i, NodeFlags.Removed) && old.Path(i) is var path && fresh.Find(path) is > 0 and var row && !File.Exists(path) && !Directory.Exists(path)) { fresh.Remove(row); any = true; }
        return any;
    }

    public void Cancel(string? root) { lock (_gate) foreach (var (r, c) in _scans) if (root is null || r.Equals(root, StringComparison.OrdinalIgnoreCase)) c.Cancel(); }

    public async Task Compare()
    {
        if (_scanner is null || !Settings.FindDuplicates) return;
        string[] files;
        CancellationTokenSource cancel;
        lock (_gate)
        {
            if (_scans.Count > 0 || _closing.IsCancellationRequested) return;
            files = [.. _drives.Values.Where(d => d.Index is not null).Select(d => d.File)];
            _comparing?.Cancel();
            _comparing = cancel = CancellationTokenSource.CreateLinkedTokenSource(_closing.Token);
        }
        await _oneScan.WaitAsync(CancellationToken.None);
        ScanLine end;
        try
        {
            if (cancel.IsCancellationRequested) return;
            SaveNow();
            end = await _scanner.Run("--compare", new DuplicateOrder(files, CopiesPath), l => Told?.Invoke("compare", new { done = l.Bytes, total = l.Total }), cancel.Token);
        }
        catch (Exception e) when (e is IOException or System.ComponentModel.Win32Exception or InvalidOperationException) { end = new ScanLine("failed") { Text = e.Message }; }
        finally { _oneScan.Release(); }
        if (_closing.IsCancellationRequested) return;
        if (end.T == "done")
            lock (_gate)
            {
                _copies = DuplicateSet.Load(CopiesPath);
                foreach (var d in _drives.Values) d.Advice = null;
            }
        Told?.Invoke("compared", new { how = end.T });
    }
}
