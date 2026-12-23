using EventHorizon.Core.Classify;
using EventHorizon.Core.Index;

namespace EventHorizon.Core.Worlds;

/// <param name="Path">The full path. It may no longer exist.</param>
/// <param name="Row">Its row, or -1 when it is gone.</param>
/// <param name="Rest">Not the thing itself, but everything in it that is too small to name.</param>
public sealed record Change(string Path, int Row, string Name, long Then, long Now, bool Rest = false)
{
    public long By => Now - Then;
}

/// <summary>
/// Says where the space went between two scans. It goes down from the top, and keeps going for as long as a few things inside a
/// folder explain most of the difference, so it names the recording that is new and not "Users".
/// </summary>
public static class Growth
{
    /// <summary>Less than this is not why a drive is full.</summary>
    public const long Least = 25L << 20;

    public static (List<Change> Grew, List<Change> Shrank) Compare(DriveIndex x, Snapshot then, Picker picker, KnownPlaces known, IEnumerable<string> skipped)
    {
        var grew = new List<Change>();
        var shrank = new List<Change>();
        // a folder that one of the two scans left out has not changed, it was only not looked at
        var blind = skipped.Concat(then.Skipped).Select(p => p.TrimEnd('\\')).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        bool Blind(string path) => blind.Any(b => path.Equals(b, StringComparison.OrdinalIgnoreCase) || path.StartsWith(b + "\\", StringComparison.OrdinalIgnoreCase));
        bool HoldsBlind(string path) => blind.Any(b => b.StartsWith(path + "\\", StringComparison.OrdinalIgnoreCase));

        // a program, a game and Windows are one thing each, however many files an update has touched
        bool Whole(int row) => row > 0 && (row == picker.BinRow || known.Installed.ContainsKey(x.Path(row)) || picker.IsUnit(row) && !x.Has(row, NodeFlags.Personal) && picker.UnitOf(row)!.Value.Inner is null);

        string NameOf(int row) => row == picker.BinRow ? "Recycle Bin" : picker.NameOf(row);

        void Up(int row, string rel, long was, bool seen)
        {
            long now = x.Size(row), by = now - was;
            if (!x.IsFolder(row) || row != 0 && !seen && picker.UnitOf(row) is not null && !HoldsBlind(x.Path(row)) || Whole(row)) { grew.Add(new Change(x.Path(row), row, NameOf(row), was, now)); return; }
            var inside = new List<(int Row, string Rel, long Was, bool Seen)>();
            long sum = 0;
            for (int c = x.FirstChild(row), end = c + x.ChildCount(row); c < end; c++)
            {
                if (x.Size(c) < Least || x.Has(c, NodeFlags.Removed)) continue;
                string at = rel.Length == 0 ? x.Name(c) : rel + "\\" + x.Name(c);
                bool known_ = then.Sizes.TryGetValue(at, out long before);
                if (x.Size(c) - before < Least || Blind(x.Root + at)) continue;
                inside.Add((c, at, before, known_));
                sum += x.Size(c) - before;
            }
            if (row != 0 && !HoldsBlind(x.Path(row)) && sum < by * 0.6) { grew.Add(new Change(x.Path(row), row, NameOf(row), was, now)); return; }
            foreach (var c in inside) Up(c.Row, c.Rel, c.Was, c.Seen);
            if (row != 0 && !HoldsBlind(x.Path(row)) && by - sum >= Math.Max(Least, by / 4)) grew.Add(new Change(x.Path(row), row, NameOf(row), was, now - sum, Rest: true));
        }
        Up(0, "", then.Used, true);

        // the other way round starts from what there was, because what is gone is no longer in the index
        var lost = new Dictionary<string, (long Was, long Now, int Row)>(StringComparer.OrdinalIgnoreCase);
        foreach (var (rel, was) in then.Sizes)
        {
            if (was < Least) continue;
            string path = x.Root + rel;
            int row = x.Find(path);
            if (row > 0 && x.IsGone(row)) row = -1;
            long now = row > 0 ? x.Size(row) : 0;
            if (was - now >= Least && !Blind(path)) lost[rel] = (was, now, row);
        }
        var inFolder = lost.Keys.ToLookup(k => k.LastIndexOf('\\') is > 0 and var i ? k[..i] : "", StringComparer.OrdinalIgnoreCase);
        void Down(string rel)
        {
            var (was, now, row) = lost[rel];
            var inside = inFolder[rel].ToList();
            long sum = inside.Sum(k => lost[k].Was - lost[k].Now);
            if (HoldsBlind(x.Root + rel) || row > 0 && !Whole(row) && inside.Count > 0 && sum >= (was - now) * 0.6) { foreach (var k in inside) Down(k); return; }
            shrank.Add(new Change(x.Root + rel, row, row > 0 ? NameOf(row) : rel[(rel.LastIndexOf('\\') + 1)..], was, now));
        }
        foreach (var k in inFolder[""]) Down(k);
        return ([.. grew.OrderByDescending(c => c.By)], [.. shrank.OrderBy(c => c.By)]);
    }
}
