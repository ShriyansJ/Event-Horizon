using System.Text.Json;

namespace EventHorizon.Core;

/// <summary>One time something was cleaned up from inside the app.</summary>
/// <param name="How"><c>bin</c> (to the Recycle Bin), <c>back</c> (put back from it), <c>emptied</c>, <c>gone</c> (deleted for good) or <c>moved</c> (to another drive).</param>
/// <param name="Names">The first few names, for recognising it later.</param>
public sealed record Cleanup(DateTime WhenUtc, string How, string Drive, long Bytes, int Count, string[] Names, string? To = null)
{
    /// <summary>Whether the drive really has this much more room. What waits in the Recycle Bin still takes up space.</summary>
    [System.Text.Json.Serialization.JsonIgnore] public bool Freed => How is "emptied" or "gone" or "moved";
}

public sealed record HistoryMonth(string Month, long Freed);

/// <param name="Freed">Everything that was really got back, on every drive.</param>
/// <param name="Best">The most in one go.</param>
public sealed record HistoryPage(long Freed, long ThisMonth, long Best, int Times, DateTime? SinceUtc, IReadOnlyList<HistoryMonth> Months, IReadOnlyList<Cleanup> Entries);

/// <summary>What has been cleaned up so far. It is kept in one small file on this PC and nowhere else.</summary>
public sealed class History(string file)
{
    const int Most = 2000, Named = 4;
    readonly Lock _gate = new();
    List<Cleanup>? _all;

    List<Cleanup> All
    {
        get
        {
            if (_all is not null) return _all;
            try { return _all = JsonSerializer.Deserialize<List<Cleanup>>(File.ReadAllBytes(file), Json.Options) ?? []; }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException) { return _all = []; }
        }
    }

    public void Add(string how, string drive, long bytes, IReadOnlyCollection<string> paths, string? to = null, int? count = null)
    {
        if (paths.Count == 0 && count is null or 0) return;
        lock (_gate)
        {
            All.Add(new Cleanup(DateTime.UtcNow, how, drive, Math.Max(0, bytes), count ?? paths.Count, [.. paths.Take(Named).Select(p => Path.GetFileName(p.TrimEnd('\\')))], to));
            if (All.Count > Most) All.RemoveRange(0, All.Count - Most);
            Save();
        }
    }

    public void Clear() { lock (_gate) { _all = []; Save(); } }

    void Save()
    {
        try
        {
            File.WriteAllBytes(file + ".new", JsonSerializer.SerializeToUtf8Bytes(All, Json.Options));
            File.Move(file + ".new", file, overwrite: true);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { /* the files themselves matter more than the note about them */ }
    }

    /// <param name="months">How many months the little chart covers, this one included.</param>
    public HistoryPage Page(DateTime now, int months = 6, int entries = 200)
    {
        lock (_gate)
        {
            var freed = All.Where(c => c.Freed).ToList();
            static string Key(DateTime utc) => utc.ToLocalTime().ToString("yyyy-MM", System.Globalization.CultureInfo.InvariantCulture);
            var by = freed.GroupBy(c => Key(c.WhenUtc)).ToDictionary(g => g.Key, g => g.Sum(c => c.Bytes));
            var local = now.ToLocalTime();
            var first = new DateTime(local.Year, local.Month, 1, 0, 0, 0, DateTimeKind.Local);
            var list = Enumerable.Range(0, months).Select(i => first.AddMonths(i - months + 1).ToString("yyyy-MM", System.Globalization.CultureInfo.InvariantCulture)).Select(k => new HistoryMonth(k, by.GetValueOrDefault(k))).ToList();
            return new HistoryPage(freed.Sum(c => c.Bytes), list[^1].Freed, freed.Select(c => c.Bytes).DefaultIfEmpty().Max(), freed.Count, All.Count > 0 ? All[0].WhenUtc : null, list, [.. All.AsEnumerable().Reverse().Take(entries)]);
        }
    }
}
