using System.Diagnostics;
using System.Runtime;
using System.Text;
using EventHorizon.Core.Classify;
using EventHorizon.Core.Duplicates;
using EventHorizon.Core.Index;
using EventHorizon.Core.Similar;
using EventHorizon.Core.Worlds;

namespace EventHorizon.Core.Scan;

public sealed record ScanOrder(string Root, string IndexPath, string[] Skip, bool Live, bool KeepPartial);
public sealed record DuplicateOrder(string[] IndexPaths, string ResultPath);

/// <summary>One line from the scanner. <c>T</c> says which kind: tick, worlds, saved, cancelled, compare, done or failed.</summary>
public sealed record ScanLine(string T)
{
    public long Files { get; init; }
    public long Folders { get; init; }
    public long Bytes { get; init; }
    public string? At { get; init; }
    public List<World>? Worlds { get; init; }
    public long Total { get; init; }
    public string? Text { get; init; }
}

/// <summary>
/// The scanner's own process. It reads one order from its input, writes one line of JSON at a time to its output and ends. If the
/// app closes or says "cancel", it stops. Nothing in here can change a file apart from the index it was told to write.
/// </summary>
public static class ScanHost
{
    public static int Run(string kind)
    {
        Process.GetCurrentProcess().PriorityClass = ProcessPriorityClass.BelowNormal;
        GCSettings.LatencyMode = GCLatencyMode.Batch;
        using var output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };
        using var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
        void Say(ScanLine l) { lock (output) try { output.WriteLine(Json.Write(l)); } catch (IOException) { /* the app has gone; the watcher below ends this */ } }
        using var cancel = new CancellationTokenSource();
        try
        {
            string order = input.ReadLine() ?? "";
            new Thread(() => { try { while (input.ReadLine() is { } line && line != "cancel") { } } catch (IOException) { } try { cancel.Cancel(); } catch (ObjectDisposedException) { } }) { IsBackground = true }.Start();
            if (kind == "--compare") Compare(System.Text.Json.JsonSerializer.Deserialize<DuplicateOrder>(order, Json.Options)!, Say, cancel.Token);
            else if (kind == "--similar") Similar(System.Text.Json.JsonSerializer.Deserialize<LookOrder>(order, Json.Options)!, Say, cancel.Token);
            else Scan(System.Text.Json.JsonSerializer.Deserialize<ScanOrder>(order, Json.Options)!, Say, cancel.Token);
            return 0;
        }
        catch (OperationCanceledException) { Say(new("cancelled")); return 0; }
        catch (Exception e) { Say(new("failed") { Text = e.Message }); return 1; }
    }

    static void Scan(ScanOrder o, Action<ScanLine> say, CancellationToken cancel)
    {
        if (o.Root is null || o.IndexPath is null || !Path.IsPathFullyQualified(o.Root) || !Path.IsPathFullyQualified(o.IndexPath)) throw new ArgumentException("The scanner was not told what to scan.");
        if (!Directory.Exists(o.Root)) throw new IOException($"{o.Root[..2]} is not there.");
        var known = KnownPlaces.Read();
        var w = new Walker(o.Root, o.Skip, known.HiddenFolders());
        var walk = Task.Run(() => w.Run(Math.Clamp(Environment.ProcessorCount / 2, 2, 8), cancel), CancellationToken.None);
        var looks = Stopwatch.StartNew();
        Task look = Task.CompletedTask;
        while (Task.WaitAny([walk], 100) < 0)
        {
            say(new("tick") { Files = w.Files, Folders = w.Folders, Bytes = w.Bytes, At = w.At });
            if (!o.Live || looks.ElapsedMilliseconds < 900 || !look.IsCompleted || cancel.IsCancellationRequested) continue;
            looks.Restart();
            // the biggest things so far, so the first planets can arrive while the rest is still being read
            look = Task.Run(() =>
            {
                var x = IndexBuilder.Build(w.Root, smallest: 4 << 20);
                Classifier.Assign(x, known);
                say(new("worlds") { Worlds = Scenes.Drive(x, new Picker(x, known), known, null, hidden: true, 0).Worlds.ToList() });
            }, CancellationToken.None);
        }
        look.Wait(CancellationToken.None);
        // a drive that was unplugged halfway looks like a drive with little on it. The last good scan is worth more than that
        if (walk.IsFaulted || w.Root.Denied || !Directory.Exists(o.Root)) throw walk.Exception?.InnerException ?? new IOException($"{o.Root[..2]} stopped answering.");
        if (cancel.IsCancellationRequested && !o.KeepPartial) throw new OperationCanceledException();
        say(new("tick") { Files = w.Files, Folders = w.Folders, Bytes = w.Bytes });
        var done = IndexBuilder.Build(w.Root);
        Classifier.Assign(done, known);
        done.Partial = cancel.IsCancellationRequested;
        done.DeniedFolders = w.Denied;
        done.DeniedPaths = [.. w.DeniedPaths.Order(StringComparer.OrdinalIgnoreCase).Take(200)];
        IndexFile.Save(done, o.IndexPath);
        say(new("saved") { Files = w.Files, Folders = w.Folders, Bytes = w.Bytes });
    }

    static void Compare(DuplicateOrder o, Action<ScanLine> say, CancellationToken cancel)
    {
        var drives = o.IndexPaths.Select(IndexFile.Load).OfType<DriveIndex>().ToList();
        var since = Stopwatch.StartNew();
        var found = DuplicateFinder.Find(drives, DuplicateSet.Load(o.ResultPath), (done, total) =>
        {
            if (since.ElapsedMilliseconds < 200) return;
            since.Restart();
            say(new("compare") { Bytes = done, Total = total });
        }, cancel);
        found.Save(o.ResultPath);
        say(new("done"));
    }

    static void Similar(LookOrder o, Action<ScanLine> say, CancellationToken cancel)
    {
        var drives = o.IndexPaths.Select(IndexFile.Load).OfType<DriveIndex>().ToList();
        long since = 0;
        var clock = Stopwatch.StartNew();
        var found = LookFinder.Find(drives, LookSet.Load(o.ResultPath), DuplicateSet.Load(o.CopiesPath), (done, total) =>
        {
            long now = clock.ElapsedMilliseconds, was = Interlocked.Read(ref since);
            if (now - was < 200 || Interlocked.CompareExchange(ref since, now, was) != was) return;
            say(new("look") { Bytes = done, Total = total });
        }, cancel);
        found.Save(o.ResultPath);
        say(new(found.Checked ? "done" : "cancelled"));
    }
}
