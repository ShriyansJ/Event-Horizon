using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.Json.Serialization;
using EventHorizon.Core.Duplicates;
using EventHorizon.Core.Index;
using EventHorizon.Core.Native;

namespace EventHorizon.Core.Similar;

public sealed record LookOrder(string[] IndexPaths, string ResultPath, string CopiesPath);

/// <summary>One picture or film, and what it looks like. Kept, so that the next search only opens what is new.</summary>
/// <param name="Look">Null when Windows has no picture of it.</param>
public sealed record Look(string Path, long Length, uint Modified, bool Film, int Width, int Height, double Seconds, DateTime? TakenUtc, byte[]? Print)
{
    [JsonIgnore] public long Pixels => (long)Width * Height;
}

/// <param name="Paths">The best one first: the most pixels, and then the most bytes.</param>
public sealed record LookGroup(bool Film, string[] Paths);

/// <summary>The result of the last search for shots that look alike.</summary>
public sealed class LookSet
{
    public bool Checked { get; init; }
    public DateTime WhenUtc { get; init; }
    public LookGroup[] Groups { get; init; } = [];
    public Look[] Looks { get; init; } = [];

    Dictionary<string, Look>? _byPath;
    public Look? Of(string path) => (_byPath ??= Looks.GroupBy(l => l.Path, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase)).GetValueOrDefault(path);

    public void Save(string path)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllBytes(path + ".new", JsonSerializer.SerializeToUtf8Bytes(this));
        File.Move(path + ".new", path, true);
    }

    public static LookSet Load(string path)
    {
        try { return JsonSerializer.Deserialize<LookSet>(File.ReadAllBytes(path)) ?? new(); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException) { return new(); }
    }
}

/// <summary>
/// Finds photos and films that look alike without being the same file: a burst, a smaller copy, one that was saved again. It works
/// on the small pictures Windows makes, so no photo is read by anything but Windows itself. It only finds; a person chooses.
/// </summary>
public static class LookFinder
{
    const long LeastPhoto = 60 << 10, LeastFilm = 1 << 20;
    static readonly HashSet<string> Photos = new(StringComparer.OrdinalIgnoreCase) { ".jpg", ".jpeg", ".jfif", ".png", ".heic", ".heif", ".webp", ".bmp", ".tif", ".tiff", ".avif", ".dng", ".cr2", ".cr3", ".nef", ".arw" };
    static readonly HashSet<string> Films = new(StringComparer.OrdinalIgnoreCase) { ".mp4", ".mov", ".m4v", ".avi", ".mkv", ".wmv", ".webm" };

    static bool Worth(DriveIndex x, int i, out bool film)
    {
        film = false;
        if ((x.Flags(i) & (NodeFlags.Personal | NodeFlags.Folder | NodeFlags.OnlineOnly | NodeFlags.Link | NodeFlags.ExtraName | NodeFlags.Removed | NodeFlags.System | NodeFlags.Hidden)) != NodeFlags.Personal) return false;
        string ext = Path.GetExtension(x.Name(i));
        film = Films.Contains(ext);
        return film ? x.FileLength(i) >= LeastFilm : Photos.Contains(ext) && x.FileLength(i) >= LeastPhoto;
    }

    public static LookSet Find(IReadOnlyList<DriveIndex> drives, LookSet before, DuplicateSet copies, Action<long, long>? progress, CancellationToken cancel)
    {
        // identical files have a page of their own: only the one that stays takes part
        var spare = copies.Groups.SelectMany(g => g.Extra).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var todo = new List<(string Path, long Length, uint Modified, bool Film)>();
        foreach (var x in drives)
            for (int i = 1; i < x.Length; i++)
                if (Worth(x, i, out bool film) && x.Path(i) is var path && !spare.Contains(path)) todo.Add((path, x.FileLength(i), x.Modified(i), film));
        var looks = new ConcurrentBag<Look>();
        long done = 0;
        var queue = new ConcurrentQueue<(string Path, long Length, uint Modified, bool Film)>();
        foreach (var f in todo)
            if (before.Of(f.Path) is { } old && old.Length == f.Length && old.Modified == f.Modified) { looks.Add(old); done++; } else queue.Enqueue(f);
        progress?.Invoke(done, todo.Count);
        // the shell wants threads of its own kind. A few at a time keep the PC free for other things
        var threads = Enumerable.Range(0, Math.Clamp(Environment.ProcessorCount / 3, 1, 4)).Select(_ =>
        {
            var t = new Thread(() =>
            {
                while (!cancel.IsCancellationRequested && queue.TryDequeue(out var f))
                {
                    if (See(f.Path, f.Length, f.Modified, f.Film) is { } look) looks.Add(look);
                    progress?.Invoke(Interlocked.Increment(ref done), todo.Count);
                }
            }) { IsBackground = true, Priority = ThreadPriority.BelowNormal };
            t.SetApartmentState(ApartmentState.STA);
            t.Start();
            return t;
        }).ToList();
        foreach (var t in threads) t.Join();
        // what has been seen so far is not lost when it is stopped
        var all = looks.ToArray();
        return new LookSet { Checked = !cancel.IsCancellationRequested, WhenUtc = DateTime.UtcNow, Looks = all, Groups = Group(all, CancellationToken.None) };
    }

    static Look? See(string path, long length, uint modified, bool film)
    {
        try
        {
            if (!File.Exists(path)) return null;
            var small = Pictures.Of(path, 96);
            var facts = small is null ? default : Pictures.About(path, film);
            return new Look(path, length, modified, film, facts.Width, facts.Height, facts.Seconds, facts.TakenUtc, small is null ? null : Print.Of(small.Width, small.Height, small.Pixels).Bytes);
        }
        catch (Exception e) when (e is System.Runtime.InteropServices.ExternalException or IOException or UnauthorizedAccessException or InvalidCastException or ArgumentException) { return null; }
    }

    /// <summary>Puts what looks alike together. Everything in a group looks like the first one in it, so a long row of small steps never ends up as one group.</summary>
    public static LookGroup[] Group(IReadOnlyList<Look> looks, CancellationToken cancel)
    {
        var all = looks.Where(l => l.Print is not null).Select(l => (L: l, P: new Print(l.Print!), When: l.TakenUtc ?? Stamp.ToUtc(l.Modified))).Where(l => l.P.Contrast >= 7)
            .OrderByDescending(l => l.L.Pixels).ThenByDescending(l => l.L.Length).ThenBy(l => l.L.Path, StringComparer.OrdinalIgnoreCase).ToArray();
        var taken = new bool[all.Length];
        var groups = new List<LookGroup>();
        for (int i = 0; i < all.Length && !cancel.IsCancellationRequested; i++)
        {
            if (taken[i]) continue;
            var (first, print, when) = all[i];
            var with = new ConcurrentBag<int>();
            void Try(int j)
            {
                if (taken[j] || all[j].L.Film != first.Film) return;
                bool together = Math.Abs((all[j].When - when).TotalSeconds) <= 120;
                float like = print.Like(all[j].P, together ? 22 : 12);
                if (like > 0 && Alike(first, all[j].L, like, print.Colour(all[j].P), together)) with.Add(j);
            }
            if (all.Length - i > 4000) Parallel.For(i + 1, all.Length, Try); else for (int j = i + 1; j < all.Length; j++) Try(j);
            if (with.IsEmpty) continue;
            foreach (int j in with) taken[j] = true;
            groups.Add(new LookGroup(first.Film, [first.Path, .. with.Order().Select(j => all[j].L.Path)]));
        }
        return [.. groups];
    }

    static bool Alike(Look a, Look b, float like, float colour, bool together)
    {
        // the same picture has the same shape, also when it is smaller
        if (a.Pixels > 0 && b.Pixels > 0 && Math.Abs((double)a.Width / a.Height / ((double)b.Width / b.Height) - 1) > .03) return false;
        // films may well begin with the same picture. Then they also have to be as long as each other
        if (a.Film) return a.Seconds > 0 && Math.Abs(a.Seconds - b.Seconds) <= 1 + a.Seconds * .005 && like >= .97f && colour <= 14;
        // pictures of a screen look alike as soon as they show the same program, so for those it has to be nearly everything
        bool screen = a.TakenUtc is null && b.TakenUtc is null && Path.GetExtension(a.Path).Equals(".png", StringComparison.OrdinalIgnoreCase) && Path.GetExtension(b.Path).Equals(".png", StringComparison.OrdinalIgnoreCase);
        return screen ? like >= .996f && colour <= 4 : together ? like >= .93f && colour <= 18 : like >= .985f && colour <= 12;
    }
}
