namespace EventHorizon.Core.Files;

/// <summary>
/// What the person has said they never want suggested. It covers everything inside a folder that is on it, and it speaks up for the
/// folders around it too: deleting one of those would take the kept thing along.
/// </summary>
public sealed class KeepList
{
    public static readonly KeepList Empty = new([]);
    readonly string[] _paths;

    public KeepList(IEnumerable<string> paths) => _paths = [.. paths.Where(Path.IsPathFullyQualified).Select(p => p.TrimEnd('\\')).Where(p => p.Length > 2)];

    public IReadOnlyList<string> Paths => _paths;

    static bool Under(string path, string folder) => path.Length > folder.Length && path[folder.Length] == '\\' && path.StartsWith(folder, StringComparison.OrdinalIgnoreCase);

    /// <summary>It is on the list, or in a folder that is.</summary>
    public bool Has(string path) { foreach (var k in _paths) if (path.Equals(k, StringComparison.OrdinalIgnoreCase) || Under(path, k)) return true; return false; }

    /// <summary>Something inside it is on the list.</summary>
    /// <returns>What, or null.</returns>
    public string? Inside(string path) { path = path.TrimEnd('\\'); foreach (var k in _paths) if (Under(k, path)) return k; return null; }
}
