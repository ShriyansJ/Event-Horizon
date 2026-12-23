using EventHorizon.Core.Classify;
using EventHorizon.Core.Files;
using EventHorizon.Core.Index;

namespace EventHorizon.Core.Worlds;

/// <summary>Turns rows of the index into the planets for one view: the biggest few, and one more that stands for all the rest.</summary>
public static class Scenes
{
    /// <summary>More than this and the names start to cover each other. A narrow window asks for fewer.</summary>
    public const int Most = 17;

    public static World World(DriveIndex x, int row, string name, long bytes, Protection? rules, uint now)
    {
        string path = x.Path(row), file = x.Name(row);
        var rule = rules?.Check(path) ?? Ruling.Free;
        return new World(path, name, file, System.IO.Path.GetDirectoryName(path) ?? x.Root, (Category)x.Category(row), x.IsFolder(row), bytes, x.FilesIn(row), Stamp.DaysAgo(x.FolderTouched(row), now))
        {
            Lock = rule.Guard == Guard.No ? rule.Why : null,
            Care = rule.Guard == Guard.Ask,
            Kept = rules is null || rules.Keep.Paths.Count == 0 ? null : rules.Keep.Has(path) ? "yes" : rules.Keep.Inside(path) is null ? null : "holds",
            Audio = !x.IsFolder(row) && FileTypes.IsAudio(System.IO.Path.GetExtension(file)),
            Online = x.Has(row, NodeFlags.OnlineOnly),
            Hidden = x.Has(row, NodeFlags.Hidden),
        };
    }

    /// <param name="kind">Only this category, or null for everything.</param>
    /// <param name="skip">How many of the largest have been shown already: opening the last planet shows the next ones.</param>
    public static Scene Drive(DriveIndex x, Picker picker, KnownPlaces known, Protection? rules, bool hidden, int skip, Category? kind = null, int most = Most)
    {
        var units = picker.Units.Where(u => u.Bytes > 0 && (hidden || !x.Has(u.Row, NodeFlags.Hidden)) && (kind is null || (Category)x.Category(u.Row) == kind)).Select(u => (u.Row, u.Name, u.Bytes)).ToList();
        return Make(x, units, rules, skip, most, kind is null ? "drive" : "kind:" + (int)kind);
    }

    public static Scene Folder(DriveIndex x, int folder, Picker picker, Protection? rules, bool hidden, int skip, int most = Most)
    {
        var rows = new List<(int, string, long)>();
        for (int c = x.FirstChild(folder), end = c + x.ChildCount(folder); c < end; c++)
            if (!x.Has(c, NodeFlags.Removed) && (hidden || !x.Has(c, NodeFlags.Hidden)) && (x.Size(c) > 0 || x.FileLength(c) > 0 && !x.Has(c, NodeFlags.ExtraName | NodeFlags.Link)))
                rows.Add((c, folder == 0 ? picker.NameOf(c) : x.Name(c), x.Size(c)));
        // sizes change when things inside are deleted, so the order in the index may be out of date
        rows.Sort((a, b) => b.Item3.CompareTo(a.Item3));
        return Make(x, rows, rules, skip, most, "folder");
    }

    static Scene Make(DriveIndex x, List<(int Row, string Name, long Bytes)> all, Protection? rules, int skip, int most, string key)
    {
        uint now = Stamp.Now;
        var rest = all.Skip(skip).ToList();
        // a group of one or two would be sillier than showing them
        int take = rest.Count <= most + 2 ? rest.Count : most;
        var worlds = rest.Take(take).Select(r => World(x, r.Row, r.Name, r.Bytes, rules, now)).ToList();
        rest = rest.Skip(take).ToList();
        long bytes = rest.Sum(r => r.Bytes);
        if (rest.Count > 0)
        {
            // half of the group's bytes are newer than this, which places it fairly among the rest
            long half = 0;
            int days = 0;
            foreach (var r in rest.Take(300).Select(r => (r.Bytes, Days: Stamp.DaysAgo(x.Touched(r.Row), now))).OrderBy(r => r.Days)) { days = r.Days; if ((half += r.Bytes) * 2 >= bytes) break; }
            worlds.Add(new World("~more:" + (skip + take), $"{rest.Count:N0} smaller items", "", "", Category.Other, true, bytes, rest.Sum(r => x.FilesIn(r.Row)), days) { Group = true });
        }
        return new Scene(worlds, "", key, all.Sum(r => r.Bytes), all.Count);
    }
}
