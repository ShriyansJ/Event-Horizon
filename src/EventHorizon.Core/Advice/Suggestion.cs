using EventHorizon.Core.Classify;

namespace EventHorizon.Core.Advice;

/// <summary>One thing Gravity Well suggests. It can stand for several paths, such as everything old in the Temp folder.</summary>
/// <param name="Key">The path, or a name starting with <c>~</c> when it stands for more than one.</param>
/// <param name="Row">The row it is drawn from: the item itself, or the folder its parts are in.</param>
public sealed record Suggestion(string Key, string Name, string In, long Bytes, int Days, Category Cat, bool Folder, int Row, string? Note = null)
{
    [System.Text.Json.Serialization.JsonIgnore] public IReadOnlyList<string> Paths { get; init; } = [];
    public int Count => Paths.Count;
    /// <summary>Only the person can tell whether this one is needed, whatever kind of suggestion it is.</summary>
    [System.Text.Json.Serialization.JsonIgnore] public bool Unsure { get; init; }
}

/// <param name="Act">What the button does: <c>recycle</c>, <c>uninstall</c>, <c>move</c> or <c>windows</c>.</param>
public sealed record SuggestionGroup(string Id, string Title, string Text, string Act, IReadOnlyList<Suggestion> Items)
{
    public long Bytes => Items.Sum(i => i.Bytes);
}

/// <param name="Level"><c>safe</c>, <c>likely</c>, <c>think</c> or <c>keep</c>.</param>
public sealed record Verdict(string Level, string Title, string Text);
