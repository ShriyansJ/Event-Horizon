using EventHorizon.Core.Advice;
using EventHorizon.Core.Search;
using EventHorizon.Core.Worlds;

namespace EventHorizon.Core;

/* What the library answers with. Each of these goes to the interface as JSON. */

/// <summary>One drive as Windows and the last scan describe it.</summary>
/// <param name="Read">Bytes the scan could account for. The rest of what is used is in folders Windows keeps to itself.</param>
public sealed record DriveCard(string Root, string Label, long Total, long Free, bool System, bool Removable, DateTime? ScannedUtc, bool Partial, long Denied, long Read, long Files, long Folders, long[] ByCategory);

public sealed record Crumb(string Name, string Path);

/// <summary>A heading with items under it: a set of identical files, or one kind of suggestion.</summary>
/// <param name="Act"><c>recycle</c>, <c>uninstall</c>, <c>move</c>, <c>windows</c> or <c>copies</c>.</param>
public sealed record Bundle(string Id, string Title, string Text, string Act, long Bytes, int Count, IReadOnlyList<World> Items);

/// <summary>Everything one screen needs: what is in orbit, and what the panel beside it lists.</summary>
public sealed record View(string Drive, string Section, string Key, IReadOnlyList<World> Worlds)
{
    public long Bytes { get; init; }
    public long Count { get; init; }
    public IReadOnlyList<World> Bin { get; init; } = [];
    public IReadOnlyList<World> Rows { get; init; } = [];
    public IReadOnlyList<Bundle> Bundles { get; init; } = [];
    public IReadOnlyList<Crumb> Crumbs { get; init; } = [];
    public IReadOnlyList<string[]> Links { get; init; } = [];
    /// <summary>False until the drives have been searched for duplicates once.</summary>
    public bool Compared { get; init; }
    public Difference? Difference { get; init; }
    /// <summary>The drive that things could move to, and how much room it has.</summary>
    public string? To { get; init; }
    public long Room { get; init; }
    /// <summary>When the photos were last looked at for ones that are alike.</summary>
    public DateTime? LookedUtc { get; init; }
}

/// <summary>The state of a drive in a few words.</summary>
/// <param name="With">The scan it is compared with, or null when there is no earlier one.</param>
/// <param name="Net">How much more there is since then, or less.</param>
/// <param name="Grew">What gained the most, at most three.</param>
/// <param name="Safe">What could go without a second thought.</param>
/// <param name="Movable">What could live on <paramref name="To"/> instead.</param>
/// <param name="FullIn">Days until it is full, if it goes on like this. Null when that cannot be said.</param>
public sealed record Brief(string Drive, DateTime? With, long Net, IReadOnlyList<World> Grew, long Safe, long Movable, string? To, int? FullIn);

/// <summary>A drive at every moment that is remembered, the oldest first and now at the end.</summary>
public sealed record Past(string Drive, IReadOnlyList<DateTime> Times, IReadOnlyList<long> Used, IReadOnlyList<PastWorld> Worlds);
/// <param name="Bytes">How large it was at each of those moments. 0 when it was not there, or too small to be remembered.</param>
public sealed record PastWorld(World World, IReadOnlyList<long> Bytes);

/// <param name="Count">How many there are. Of very many only the first few hundred are listed.</param>
public sealed record Shots(int Count, IReadOnlyList<World> Items);

/// <summary>What changed since an earlier scan. What grew is in <see cref="View.Rows"/>.</summary>
/// <param name="With">The scan it was compared with.</param>
/// <param name="Net">How much more there is on the drive now, or less.</param>
/// <param name="Others">The earlier scans there are to choose from, the latest first.</param>
/// <param name="Shrank">What got smaller. A key that starts with <c>gone:</c> is no longer there at all.</param>
public sealed record Difference(DateTime With, long Net, IReadOnlyList<DateTime> Others, IReadOnlyList<World> Shrank);

/// <summary>A list that would free a certain amount.</summary>
/// <param name="Goal">What was asked for.</param>
/// <param name="Bin">What waits in the Recycle Bin already, which counts.</param>
/// <param name="Found">The most that can be suggested without touching anything of the person's own.</param>
/// <param name="Chosen">The keys that together are enough.</param>
public sealed record Plan(string Drive, long Goal, long Bin, long Found, IReadOnlyList<string> Chosen, IReadOnlyList<Bundle> Tiers);

/// <summary>The figures beside the sections in the sidebar.</summary>
/// <param name="BinLimit">The most the Recycle Bin may hold.</param>
/// <param name="Grew">How much more there is than at the scan What Grew compares with. 0 when there is nothing to compare.</param>
public sealed record Facts(string Drive, int Large, long Apps, long Copies, long Temporary, long Bin, int BinCount, long BinLimit, long Well, long Grew, bool Compared);

/// <summary>A part of the treemap: one category, its largest items, and how much more there is of it.</summary>
public sealed record MapPart(int Cat, long Bytes, IReadOnlyList<World> Items);

public sealed record Detail(World World, string Kind)
{
    /// <summary>Bytes in the file, or in all the files of a folder, as opposed to the space they take on disk.</summary>
    public long Length { get; init; }
    public long Folders { get; init; }
    public DateTime? CreatedUtc { get; init; }
    public DateTime? ModifiedUtc { get; init; }
    public Verdict? Verdict { get; init; }
    /// <summary><c>free</c>, <c>ask</c> or <c>no</c>.</summary>
    public string Guard { get; init; } = "free";
    public string GuardText { get; init; } = "";
    /// <summary><c>image</c>, <c>video</c>, <c>audio</c>, <c>thumb</c> or <c>text</c>.</summary>
    public string? Preview { get; init; }
    public string? Text { get; init; }
    public IReadOnlyList<World> Contents { get; init; } = [];
    public int Inside { get; init; }
    public string? Uninstall { get; init; }
    public IReadOnlyList<string> Copies { get; init; } = [];
    public bool Missing { get; init; }
}

public sealed record Listing(string Path, IReadOnlyList<Crumb> Crumbs, int Count, long Bytes, long Largest, int From, IReadOnlyList<World> Rows);

public sealed record Answers(IReadOnlyList<Chip> Chips, long Count, long Bytes, IReadOnlyList<World> Hits);

/// <summary>How a request to change files went.</summary>
/// <param name="Bytes">How much moved.</param>
public sealed record Done(string Outcome, string Text, IReadOnlyList<string> Gone, long Bytes);
