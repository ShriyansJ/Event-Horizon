using System.Text.Json;
using System.Text.Json.Serialization;

namespace EventHorizon.Core.Duplicates;

/// <summary>Files with exactly the same contents.</summary>
public sealed record DuplicateGroup(string Hash, long Length, long Size, string Keep, string[] Extra)
{
    [JsonIgnore] public IEnumerable<string> Paths => Extra.Prepend(Keep);
}

public sealed record HashNote(string Path, long Length, uint Modified, string Quick, string? Full);

/// <summary>The result of the last search for duplicates, kept between runs. The notes let the next search skip files that have not changed.</summary>
public sealed class DuplicateSet
{
    public bool Checked { get; init; }
    public DateTime WhenUtc { get; init; }
    public DuplicateGroup[] Groups { get; init; } = [];
    public HashNote[] Notes { get; init; } = [];

    Dictionary<string, DuplicateGroup>? _byPath;

    public DuplicateGroup? GroupOf(string path)
    {
        _byPath ??= Groups.SelectMany(g => g.Paths.Select(p => (p, g))).GroupBy(p => p.p, StringComparer.OrdinalIgnoreCase).ToDictionary(p => p.Key, p => p.First().g, StringComparer.OrdinalIgnoreCase);
        return _byPath.GetValueOrDefault(path);
    }

    /// <summary>What is left after a file has gone. A group with one copy is no longer a duplicate.</summary>
    public DuplicateSet Without(Func<string, bool> gone) => new()
    {
        Checked = Checked, WhenUtc = WhenUtc, Notes = Notes,
        Groups = [.. Groups.Select(g => (g, left: g.Paths.Where(p => !gone(p)).ToArray())).Where(t => t.left.Length > 1).Select(t => t.left.Length == t.g.Extra.Length + 1 ? t.g : t.g with { Keep = t.left[0], Extra = t.left[1..] })],
    };

    public void Save(string path)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllBytes(path + ".new", JsonSerializer.SerializeToUtf8Bytes(this));
        File.Move(path + ".new", path, true);
    }

    public static DuplicateSet Load(string path)
    {
        try { return JsonSerializer.Deserialize<DuplicateSet>(File.ReadAllBytes(path)) ?? new(); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException) { return new(); }
    }
}
