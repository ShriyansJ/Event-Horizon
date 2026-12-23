using System.Numerics;
using System.Text;
using EventHorizon.Core.Classify;
using EventHorizon.Core.Duplicates;
using EventHorizon.Core.Index;

namespace EventHorizon.Core.Search;

public readonly record struct Hit(DriveIndex Drive, int Row, double Score);

public sealed record Found(IReadOnlyList<Hit> Hits, long Count, long Bytes);

/// <summary>
/// Looks through every file and folder on every scanned drive. Each different name is read once, however many files share it,
/// then one pass over the rows applies the rest. About 30 ms for two million files.
/// </summary>
public static class Searcher
{
    public static Found Run(Query q, IReadOnlyList<DriveIndex> drives, KnownPlaces known, DuplicateSet duplicates, int most, Func<DriveIndex, int, bool>? isUnit = null)
    {
        if (q.IsEmpty) return new Found([], 0, 0);
        var best = new PriorityQueue<Hit, double>();
        long count = 0, bytes = 0;
        uint now = Stamp.Now;
        foreach (var x in drives)
        {
            if (q.Drive is { } d && !d.Equals(x.Root, StringComparison.OrdinalIgnoreCase)) continue;
            int place = 0;
            if (q.Place is not null && (place = PlaceRow(x, known, q.Place)) <= 0) continue;
            var twins = q.Duplicates ? duplicates.Groups.SelectMany(g => g.Paths).Select(x.Find).Where(r => r > 0).ToHashSet() : null;
            int terms = Math.Min(8, q.Terms.Count);
            byte all = (byte)((1 << terms) - 1);
            var inName = terms > 0 ? NamesWith(x, q.Terms, terms) : null;
            var typed = q.Extensions is not null ? NamesEnding(x, q.Extensions) : null;
            // "games" on its own means the games, not the hundred thousand files they are made of
            bool units = isUnit is not null && terms == 0 && q.Kind is Category.Games or Category.Apps && q.Folders is null && typed is null;
            // a term may also be the name of a folder above, as long as one of them is in the name itself
            var above = terms > 1 ? new byte[x.Length] : null;
            var below = place > 0 ? new bool[x.Length] : null;
            // what is inside a folder that matches is already in the size of that folder
            var counted = new bool[x.Length];
            if (below is not null) below[place] = true;
            for (int i = 1; i < x.Length; i++)
            {
                int parent = x.ParentOf[i];
                var flags = x.FlagsOf[i];
                counted[i] = counted[parent];
                if ((flags & NodeFlags.Removed) != 0) continue;
                if (typed is not null && !typed[x.NameOf[i]] || units && !isUnit!(x, i)) continue;
                byte mask = 0, own = 0;
                if (inName is not null)
                {
                    own = inName[x.NameOf[i]];
                    mask = own;
                    if (above is not null) { mask |= above[parent]; above[i] = mask; }
                }
                if (below is not null && !(below[i] = below[parent] || i == place) || i == place) continue;
                if (mask != all || all != 0 && own == 0) continue;
                bool folder = (flags & NodeFlags.Folder) != 0;
                if (q.Folders is { } wantFolder && wantFolder != folder) continue;
                long size = x.SizeOf[i];
                // an online-only file takes no space here, but someone searching by size means the file
                long measure = (flags & NodeFlags.OnlineOnly) != 0 ? x.LengthOf[i] : size;
                if (measure < q.Least || measure > q.Most) continue;
                if (q.Kind is { } k && (x.CategoryOf[i] != (byte)k || folder && k is not (Category.Games or Category.Apps) && q.Folders is null)) continue;
                int days = Stamp.DaysAgo(x.TouchedAt[i], now);
                if (days < q.Older || days > q.Newer) continue;
                if (folder && q.Older > 0 && q.Folders is null && q.Kind is null && terms == 0) continue;
                if (twins is not null && !twins.Contains(i)) continue;
                if (x.IsGone(i)) continue;

                count++;
                if (!counted[i]) { bytes += size; counted[i] = true; }
                double score = Math.Log2(size + 2) / 11;
                if (terms > 0)
                {
                    score += 2.2 * BitOperations.PopCount(own) / terms;
                    if (folder) score += 0.3;
                    if ((flags & NodeFlags.Personal) != 0) score += 0.8;
                    // working out how well the name fits is the slow part, so only for those that could still make the list
                    if (best.Count < most || !best.TryPeek(out _, out double least) || score + 1.5 > least) score += Closeness(x.Name(i), q.Terms[0]);
                }
                if (best.Count < most) best.Enqueue(new Hit(x, i, score), score);
                else if (best.TryPeek(out _, out double worst) && score > worst) best.DequeueEnqueue(new Hit(x, i, score), score);
            }
        }
        var hits = new Hit[best.Count];
        for (int i = hits.Length - 1; i >= 0; i--) hits[i] = best.Dequeue();
        return new Found(hits, count, bytes);
    }

    static double Closeness(string name, string term)
    {
        int at = name.IndexOf(term, StringComparison.OrdinalIgnoreCase);
        if (at < 0) return 0;
        if (at == 1 && name[0] == '.') return name.Length == term.Length + 1 ? 1.5 : 0.8;
        if (name.Length == term.Length) return 1.5;
        if (at == 0) return System.IO.Path.GetFileNameWithoutExtension(name).Length == term.Length ? 1.4 : 0.8;
        return char.IsLetterOrDigit(name[at - 1]) ? 0 : 0.5;
    }

    static int PlaceRow(DriveIndex x, KnownPlaces known, string place) => x.Find(place switch
    {
        "downloads" => known.Downloads,
        "documents" => Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
        "desktop" => Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
        "pictures" => Environment.GetFolderPath(Environment.SpecialFolder.MyPictures),
        "videos" => Environment.GetFolderPath(Environment.SpecialFolder.MyVideos),
        "music" => Environment.GetFolderPath(Environment.SpecialFolder.MyMusic),
        "onedrive" => known.OneDrive ?? "?",
        "temp" => known.Temp,
        _ => System.IO.Path.GetDirectoryName(known.Local) ?? "?",
    });

    /// <summary>For each different name, one bit for each term it contains.</summary>
    static byte[] NamesWith(DriveIndex x, List<string> terms, int n)
    {
        var mask = new byte[x.NameAt.Length];
        var plain = new byte[n][];
        for (int t = 0; t < n; t++) plain[t] = Ascii.IsValid(terms[t]) ? Encoding.ASCII.GetBytes(terms[t].ToLowerInvariant()) : [];
        Parallel.For(0, (x.NameAt.Length - 1 + 8191) / 8192, block =>
        {
            for (int id = block * 8192, end = Math.Min(x.NameAt.Length - 1, id + 8192); id < end; id++)
            {
                var name = x.Names.AsSpan(x.NameAt[id], x.NameAt[id + 1] - x.NameAt[id]);
                byte m = 0;
                for (int t = 0; t < n; t++)
                    if (plain[t].Length > 0 ? Contains(name, plain[t]) : name.Length > 0 && Encoding.UTF8.GetString(name).Contains(terms[t], StringComparison.OrdinalIgnoreCase)) m |= (byte)(1 << t);
                mask[id] = m;
            }
        });
        return mask;
    }

    static bool[] NamesEnding(DriveIndex x, HashSet<string> extensions)
    {
        var ok = new bool[x.NameAt.Length];
        var ends = extensions.Select(e => Encoding.UTF8.GetBytes("." + e.ToLowerInvariant())).ToArray();
        Parallel.For(0, (x.NameAt.Length - 1 + 8191) / 8192, block =>
        {
            for (int id = block * 8192, end = Math.Min(x.NameAt.Length - 1, id + 8192); id < end; id++)
            {
                var name = x.Names.AsSpan(x.NameAt[id], x.NameAt[id + 1] - x.NameAt[id]);
                foreach (var e in ends) if (name.Length > e.Length && Ascii.EqualsIgnoreCase(name[^e.Length..], e)) { ok[id] = true; break; }
            }
        });
        return ok;
    }

    /// <summary>Case-insensitive search for plain letters in UTF-8. <paramref name="lower"/> is already lower case.</summary>
    static bool Contains(ReadOnlySpan<byte> text, ReadOnlySpan<byte> lower)
    {
        byte a = lower[0], b = a is >= (byte)'a' and <= (byte)'z' ? (byte)(a - 32) : a;
        while (text.Length >= lower.Length)
        {
            int at = text[..(text.Length - lower.Length + 1)].IndexOfAny(a, b);
            if (at < 0) return false;
            if (Ascii.EqualsIgnoreCase(text.Slice(at, lower.Length), lower)) return true;
            text = text[(at + 1)..];
        }
        return false;
    }
}
