using System.Buffers;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using EventHorizon.Core.Classify;
using EventHorizon.Core.Index;

namespace EventHorizon.Core.Duplicates;

/// <summary>
/// Finds identical files in three steps, each far cheaper than the next: the same length, then the same first and last 64 KB, then
/// the same SHA-256 of everything. Only a person's own files are compared. Online-only files are never opened, since that would
/// download them.
/// </summary>
public static partial class DuplicateFinder
{
    public const long Smallest = 1 << 20;
    const int Edge = 64 * 1024;

    sealed record Candidate(string Path, long Length, long Size, uint Modified, uint Touched);

    public static DuplicateSet Find(IReadOnlyList<DriveIndex> drives, DuplicateSet before, Action<long, long>? progress, CancellationToken cancel)
    {
        var sameLength = new Dictionary<long, List<Candidate>>();
        foreach (var x in drives)
        {
            // only lengths that occur twice are worth a path
            var seen = new Dictionary<long, int>();
            for (int i = 1; i < x.Length; i++) if (Worth(x, i)) seen[x.FileLength(i)] = seen.GetValueOrDefault(x.FileLength(i)) + 1;
            foreach (var other in drives) if (other != x) for (int i = 1; i < other.Length; i++) if (Worth(other, i) && seen.ContainsKey(other.FileLength(i))) seen[other.FileLength(i)]++;
            for (int i = 1; i < x.Length; i++)
                if (Worth(x, i) && seen[x.FileLength(i)] > 1)
                {
                    if (!sameLength.TryGetValue(x.FileLength(i), out var list)) sameLength[x.FileLength(i)] = list = [];
                    list.Add(new Candidate(x.Path(i), x.FileLength(i), x.Size(i), x.Modified(i), x.Touched(i)));
                }
        }

        var known = before.Notes.GroupBy(n => n.Path, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);
        var notes = new List<HashNote>();
        var groups = new List<DuplicateGroup>();
        long total = sameLength.Values.Where(l => l.Count > 1).Sum(l => l.Sum(c => c.Length)), done = 0;
        foreach (var list in sameLength.Values.Where(l => l.Count > 1).OrderByDescending(l => l[0].Length))
        {
            cancel.ThrowIfCancellationRequested();
            var quick = new List<(Candidate C, HashNote Note)>();
            foreach (var c in list)
            {
                var note = known.TryGetValue(c.Path, out var old) && old.Length == c.Length && old.Modified == c.Modified ? old : Quick(c) is { } q ? new HashNote(c.Path, c.Length, c.Modified, q, c.Length <= 2 * Edge ? q : null) : null;
                if (note is not null) quick.Add((c, note));
            }
            foreach (var close in quick.GroupBy(q => q.Note.Quick))
            {
                if (close.Count() < 2) { notes.AddRange(close.Select(q => q.Note)); continue; }
                var full = new List<(Candidate C, HashNote Note)>();
                foreach (var (c, note) in close)
                {
                    cancel.ThrowIfCancellationRequested();
                    var f = note.Full is not null ? note : Full(c, cancel) is { } h ? note with { Full = h } : null;
                    if (f is not null) { full.Add((c, f)); notes.Add(f); }
                }
                foreach (var same in full.GroupBy(f => f.Note.Full!))
                {
                    if (same.Count() < 2) continue;
                    var ranked = same.Select(s => s.C).OrderBy(Rank).ThenBy(c => c.Touched).ThenBy(c => c.Path.Length).ToArray();
                    groups.Add(new DuplicateGroup(same.Key, ranked[0].Length, ranked[0].Size, ranked[0].Path, [.. ranked[1..].Select(c => c.Path)]));
                }
            }
            done += list.Sum(c => c.Length);
            progress?.Invoke(done, total);
        }
        return new DuplicateSet { Checked = true, WhenUtc = DateTime.UtcNow, Groups = [.. groups.OrderByDescending(g => g.Size * g.Extra.Length)], Notes = [.. notes] };
    }

    static bool Worth(DriveIndex x, int i) =>
        x.FileLength(i) >= Smallest && (x.Flags(i) & (NodeFlags.Personal | NodeFlags.Folder | NodeFlags.OnlineOnly | NodeFlags.Link | NodeFlags.ExtraName | NodeFlags.Removed | NodeFlags.System)) == NodeFlags.Personal
        && !Parts.Contains(System.IO.Path.GetExtension(x.Name(i)));

    /// <summary>Pieces of programs. They are often the same in two places because both places need them.</summary>
    static readonly HashSet<string> Parts = new(StringComparer.OrdinalIgnoreCase) { ".dll", ".pdb", ".lib", ".sys", ".so", ".dylib", ".node", ".pyd", ".winmd", ".ocx", ".mui", ".appx", ".pak", ".bin", ".dat", ".pack", ".idx" };

    /// <summary>Which copy to keep: one without "copy" in its name, not in Downloads, and the oldest.</summary>
    static int Rank(Candidate c) => (CopyName().IsMatch(System.IO.Path.GetFileNameWithoutExtension(c.Path)) ? 2 : 0) + (c.Path.Contains(@"\Downloads\", StringComparison.OrdinalIgnoreCase) ? 1 : 0);

    /// <summary>
    /// A copy nobody meant to make: the same download twice, or a "(1)" beside the original. Copies anywhere else may both be needed,
    /// by a project or by a program that lives outside the usual folders.
    /// </summary>
    public static bool Careless(string path, string keep, KnownPlaces known)
    {
        string at = System.IO.Path.GetDirectoryName(path) ?? "";
        bool In(string? folder) => at.Equals(folder?.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase);
        return In(known.Downloads) || In(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory)) || In(System.IO.Path.GetDirectoryName(keep)) && CopyName().IsMatch(System.IO.Path.GetFileNameWithoutExtension(path));
    }

    static string? Quick(Candidate c)
    {
        try
        {
            using var f = File.OpenHandle(c.Path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            if (RandomAccess.GetLength(f) != c.Length) return null;
            var buffer = ArrayPool<byte>.Shared.Rent(2 * Edge);
            try
            {
                int head = Fill(f, buffer.AsSpan(0, Edge), 0), tail = Fill(f, buffer.AsSpan(head, Edge), Math.Max(head, c.Length - Edge));
                return Convert.ToHexStringLower(SHA256.HashData(buffer.AsSpan(0, head + tail)));
            }
            finally { ArrayPool<byte>.Shared.Return(buffer); }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; }
    }

    static int Fill(Microsoft.Win32.SafeHandles.SafeFileHandle f, Span<byte> to, long at)
    {
        int n = 0;
        while (n < to.Length && RandomAccess.Read(f, to[n..], at + n) is > 0 and var got) n += got;
        return n;
    }

    static string? Full(Candidate c, CancellationToken cancel)
    {
        try
        {
            using var s = new FileStream(c.Path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1, FileOptions.SequentialScan);
            using var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            var buffer = ArrayPool<byte>.Shared.Rent(1 << 20);
            try
            {
                for (int n; (n = s.Read(buffer)) > 0;) { cancel.ThrowIfCancellationRequested(); sha.AppendData(buffer, 0, n); }
                return Convert.ToHexStringLower(sha.GetHashAndReset());
            }
            finally { ArrayPool<byte>.Shared.Return(buffer); }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; }
    }

    /// <summary>Compares two files byte for byte. Used right before one of them is deleted, however recently they were hashed.</summary>
    public static bool Identical(string a, string b)
    {
        if (System.IO.Path.GetFullPath(a).Equals(System.IO.Path.GetFullPath(b), StringComparison.OrdinalIgnoreCase)) return false;
        using var x = new FileStream(a, FileMode.Open, FileAccess.Read, FileShare.Read, 1, FileOptions.SequentialScan);
        using var y = new FileStream(b, FileMode.Open, FileAccess.Read, FileShare.Read, 1, FileOptions.SequentialScan);
        if (x.Length != y.Length) return false;
        byte[] p = new byte[1 << 20], q = new byte[1 << 20];
        while (true)
        {
            int n = x.ReadAtLeast(p, p.Length, false), m = y.ReadAtLeast(q, q.Length, false);
            if (n != m || !p.AsSpan(0, n).SequenceEqual(q.AsSpan(0, m))) return false;
            if (n == 0) return true;
        }
    }

    [GeneratedRegex(@"\(\d+\)$|\bcopy\b|\bkopie\b| - \d+$", RegexOptions.IgnoreCase)] private static partial Regex CopyName();
}
