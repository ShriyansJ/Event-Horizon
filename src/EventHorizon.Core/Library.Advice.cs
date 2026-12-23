using EventHorizon.Core.Advice;
using EventHorizon.Core.Classify;
using EventHorizon.Core.Files;
using EventHorizon.Core.Index;
using EventHorizon.Core.Worlds;

namespace EventHorizon.Core;

/* Help with deciding: how to free a certain amount, what grew, and what is to be left alone. */
public sealed partial class Library
{
    /* ---------- "I need 50 GB" ---------- */

    public Plan Plan(string root, long goal)
    {
        lock (_gate)
        {
            var d = Of(root);
            long bin = RecycleBin.List(root).Sum(b => b.Bytes);
            if (d.Index is not { } x) return new Plan(root, goal, bin, 0, [], []);
            uint now = Stamp.Now;
            var groups = AdviceFor(d);
            var c = Planner.Choose(groups, Math.Max(0, goal - bin));
            var from = groups.SelectMany(g => g.Items.Select(i => (i.Key, g.Title))).GroupBy(t => t.Key).ToDictionary(t => t.Key, t => t.First().Title);
            // each tier mixes several kinds, so every item says which kind it is
            var tiers = c.Tiers.Select(t => new Bundle(t.Level, "", "", "recycle", t.Items.Sum(i => i.Bytes), t.Items.Count, [.. t.Items.Select(i => Draw(x, i, _rules, now) is var w && w.Note is null ? w with { Note = from[i.Key] } : w)])).ToList();
            // things that take more than a click, for when the rest is not enough
            tiers.AddRange(groups.Where(g => g.Act is "uninstall" or "move" or "windows").Select(g => new Bundle(g.Id, g.Title, g.Text, g.Act, g.Bytes, g.Items.Count, [.. g.Items.Select(i => Draw(x, i, _rules, now))])));
            return new Plan(root, goal, bin, c.Found, [.. c.Chosen], tiers);
        }
    }

    /* ---------- what grew ---------- */

    /// <summary>The scans worth comparing with: the one before this, and about a week, a month and as long ago as there is.</summary>
    static List<DateTime> Earlier(Drive d)
    {
        if (d.Index is not { } x) return [];
        var all = Snapshot.All(d.File).Select(s => s.WhenUtc).Where(t => !Snapshot.Same(t, x.ScannedUtc) && t < x.ScannedUtc).ToList();
        if (all.Count == 0) return [];
        double Days(DateTime t) => (x.ScannedUtc - t).TotalDays;
        var pick = new List<DateTime> { all[0] };
        foreach (var (about, atLeast) in new[] { (1.0, 0.6), (7.0, 4.0), (30.0, 20.0) })
            if (all.Where(t => Days(t) >= atLeast).OrderBy(t => Math.Abs(Days(t) - about)).Select(t => (DateTime?)t).FirstOrDefault() is { } t) pick.Add(t);
        pick.Add(all[^1]);
        return [.. pick.Distinct().OrderByDescending(t => t)];
    }

    /// <summary>A week tells more than ten minutes, so the usual one is the latest that is at least five days old, or else the oldest.</summary>
    static DateTime Usual(List<DateTime> earlier, DateTime scanned) => earlier.Where(t => (scanned - t).TotalDays >= 5).DefaultIfEmpty(earlier[^1]).First();

    /// <summary>Compares with an earlier scan. Kept until something changes.</summary>
    bool Compare(Drive d, DateTime with)
    {
        if (d.Growth is { } g && Snapshot.Same(g.With, with)) return true;
        if (d.Index is null || Snapshot.Load(d.File, with) is not { } then) return false;
        var (grew, shrank) = Growth.Compare(d.Index, then, d.Picker!, _known, Settings.Skip);
        d.Growth = (then.WhenUtc, then.Used, grew, shrank);
        return true;
    }

    long NetGrowth(Drive d)
    {
        var earlier = Earlier(d);
        if (earlier.Count == 0 || !(d.Growth is not null || Compare(d, Usual(earlier, d.Index!.ScannedUtc)))) return 0;
        return d.Index!.Size(0) - d.Growth!.Value.Used;
    }

    View Grown(Drive d, DateTime? since, uint now, int most)
    {
        var x = d.Index!;
        var earlier = Earlier(d);
        if (earlier.Count == 0) return new View(d.Root, "grew", "grew", []);
        var with = since is { } s && earlier.FirstOrDefault(t => Snapshot.Same(t, s)) is { Ticks: > 0 } asked ? asked : Usual(earlier, x.ScannedUtc);
        if (!Compare(d, with)) return new View(d.Root, "grew", "grew", []) { Difference = new Difference(with, 0, earlier, []) };
        var g = d.Growth!.Value;
        World Draw(Change c)
        {
            string was = c.Then == 0 ? $"New, or under {Snapshot.Least >> 20} MB before" : "";
            if (c.Row > 0) return Scenes.World(x, c.Row, c.Rest ? "Smaller things in " + c.Name : c.Name, x.Size(c.Row), _rules, now) with { By = c.By, Note = c.Rest ? "Many small changes" : was };
            return new World("gone:" + c.Path, c.Name, "", Path.GetDirectoryName(c.Path) ?? d.Root, Category.Other, false, c.Then, 0, 0) { By = c.By };
        }
        var grew = g.Grew.Where(c => c.Row != 0 && !x.IsGone(c.Row)).Take(60).Select(Draw).ToList();
        return new View(d.Root, "grew", "grew:" + g.With.Ticks, [.. grew.Where(w => d.Picker!.BinRow == 0 || w.Key != x.Path(d.Picker.BinRow)).DistinctBy(w => w.Key).Take(most)])
        {
            Rows = grew, Count = grew.Count, Bytes = grew.Sum(w => w.By ?? 0),
            Difference = new Difference(g.With, x.Size(0) - g.Used, earlier, [.. g.Shrank.Take(40).Select(Draw)]),
        };
    }

    /* ---------- the keep list ---------- */

    /// <summary>Puts things on the keep list, or takes them off.</summary>
    public Settings Keep(string[] paths, bool on)
    {
        lock (_gate)
        {
            var list = Settings.Keep.ToList();
            foreach (var p in paths.Where(p => Path.IsPathFullyQualified(p) && p.TrimEnd('\\').Length > 2).Select(p => p.TrimEnd('\\')))
            {
                list.RemoveAll(k => k.Equals(p, StringComparison.OrdinalIgnoreCase) || on && k.StartsWith(p + "\\", StringComparison.OrdinalIgnoreCase));
                if (on && !new KeepList(list).Has(p)) list.Add(p);
            }
            Change(Settings with { Keep = [.. list] });
            return Settings;
        }
    }
}
