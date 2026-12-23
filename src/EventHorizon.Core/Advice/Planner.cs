namespace EventHorizon.Core.Advice;

/// <summary>How sure the app is about one kind of suggestion, and what is on offer of that kind.</summary>
/// <param name="Level"><c>safe</c>, <c>likely</c> or <c>yours</c>.</param>
public sealed record PlanTier(string Level, IReadOnlyList<Suggestion> Items);

/// <param name="Chosen">The keys of what would be enough, safest first. Never anything of the person's own.</param>
/// <param name="Found">How much could be chosen at most.</param>
public sealed record Choice(IReadOnlyList<PlanTier> Tiers, IReadOnlySet<string> Chosen, long Found)
{
    public long Bytes => Tiers.SelectMany(t => t.Items).Where(i => Chosen.Contains(i.Key)).Sum(i => i.Bytes);
}

/// <summary>Answers "I need 50 GB". It works out a list to look at. It deletes nothing.</summary>
public static class Planner
{
    /// <summary>What programs make again, or what exists twice.</summary>
    static readonly HashSet<string> Safe = ["temp", "logs", "cache", "dup", "packages"];
    /// <summary>What has very likely done its work.</summary>
    static readonly HashSet<string> Likely = ["installers", "unpacked"];

    public static Choice Choose(IEnumerable<SuggestionGroup> groups, long need)
    {
        var all = groups.Where(g => g.Act == "recycle").SelectMany(g => g.Items.Select(i => (Tier: i.Unsure ? 2 : Safe.Contains(g.Id) ? 0 : Likely.Contains(g.Id) ? 1 : 2, Item: i))).ToList();
        var chosen = new List<(int Tier, Suggestion Item)>();
        long sum = 0;
        foreach (var c in all.Where(c => c.Tier < 2).OrderBy(c => c.Tier).ThenByDescending(c => c.Item.Bytes))
        {
            if (sum >= need) break;
            chosen.Add(c);
            sum += c.Item.Bytes;
        }
        // the last one in may have made some of the others unnecessary: the least certain and the smallest go back first
        foreach (var c in chosen.OrderByDescending(c => c.Tier).ThenBy(c => c.Item.Bytes).ToList())
            if (sum - c.Item.Bytes >= need) { chosen.Remove(c); sum -= c.Item.Bytes; }
        var keys = chosen.Select(c => c.Item.Key).ToHashSet(StringComparer.OrdinalIgnoreCase);
        PlanTier Tier(int n, string level) => new(level, [.. all.Where(c => c.Tier == n).Select(c => c.Item).OrderByDescending(i => keys.Contains(i.Key)).ThenByDescending(i => i.Bytes)]);
        return new Choice([.. new[] { Tier(0, "safe"), Tier(1, "likely"), Tier(2, "yours") }.Where(t => t.Items.Count > 0)], keys, all.Where(c => c.Tier < 2).Sum(c => c.Item.Bytes));
    }
}
