using EventHorizon.Core.Classify;

namespace EventHorizon.Core.Worlds;

/// <summary>One planet: a file, a folder, or a group that stands for everything too small to draw on its own.</summary>
/// <param name="Key">The full path. For a group, a name starting with <c>~</c>.</param>
/// <param name="File">The real name on disk, where <paramref name="Name"/> is friendlier.</param>
/// <param name="In">The folder it is in.</param>
/// <param name="Days">Days since it last changed or arrived.</param>
public sealed record World(
    string Key, string Name, string File, string In, Category Cat, bool Folder, long Bytes, long Files, int Days)
{
    /// <summary>A group of smaller items rather than one thing on disk.</summary>
    public bool Group { get; init; }
    /// <summary>Why it cannot be deleted from here: <c>windows</c>, <c>program</c> or <c>place</c>. Null when it can.</summary>
    public string? Lock { get; init; }
    /// <summary>Deleting it is allowed but asks first, even when dragged: it belongs to a program that may miss it.</summary>
    public bool Care { get; init; }
    public bool Audio { get; init; }
    public bool Online { get; init; }
    public bool Hidden { get; init; }
    /// <summary>A few words about this one in particular, such as where its identical copy is.</summary>
    public string? Note { get; init; }
}

/// <summary>What is on the stage at one time: the worlds to draw, plus how much is not drawn.</summary>
public sealed record Scene(IReadOnlyList<World> Worlds, string Title, string Key, long Bytes, long Files);
