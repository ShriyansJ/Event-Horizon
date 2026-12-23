using System.Text;
using System.Text.Unicode;

namespace EventHorizon.Core.Index;

/// <summary>
/// Everything known about one drive: one row for each file and folder, held as plain arrays. A million files fit in about 80 MB,
/// load in a fraction of a second and can be searched by reading straight through. Rows are in breadth-first order, so what is
/// inside a folder is always one unbroken run, largest first. Names are stored once each, since thousands of files share them.
/// </summary>
public sealed class DriveIndex
{
    internal int[] ParentOf = [], First = [], Count = [], NameOf = [], NameAt = [];
    internal long[] SizeOf = [], LengthOf = [];
    internal uint[] TouchedAt = [], ModifiedAt = [];
    internal NodeFlags[] FlagsOf = [];
    internal byte[] CategoryOf = [];
    internal byte[] Names = [];

    /// <summary>Bytes on disk for each <see cref="Classify.Category"/>.</summary>
    public long[] ByCategory { get; internal set; } = new long[7];

    /// <summary>For example <c>C:\</c>.</summary>
    public string Root { get; internal set; } = "";
    public DateTime ScannedUtc { get; internal set; }
    public bool Partial { get; internal set; }
    public long DeniedFolders { get; internal set; }
    public string[] DeniedPaths { get; internal set; } = [];

    public int Length => SizeOf.Length;
    public int Parent(int i) => ParentOf[i];
    internal ReadOnlySpan<byte> NameBytes(int i) { int n = NameOf[i]; return Names.AsSpan(NameAt[n], NameAt[n + 1] - NameAt[n]); }
    /// <summary>Compares without making a string. <paramref name="plain"/> must be ASCII.</summary>
    public bool NameIs(int i, ReadOnlySpan<byte> plain) => i != 0 && NameBytes(i) is var n && n.Length == plain.Length && Ascii.EqualsIgnoreCase(n, plain);
    public string Name(int i) => i == 0 ? Root : Encoding.UTF8.GetString(NameBytes(i));
    /// <summary>Bytes on disk. For a folder, of everything in it.</summary>
    public long Size(int i) => SizeOf[i];
    /// <summary>Bytes in the file. For a folder, how many files it holds.</summary>
    public long FileLength(int i) => LengthOf[i];
    public long FilesIn(int i) => IsFolder(i) ? LengthOf[i] : 1;
    /// <summary>When it last changed or arrived on this drive, whichever is later. A download keeps its old date but is still new here.</summary>
    public uint Touched(int i) => TouchedAt[i];
    public uint Modified(int i) => ModifiedAt[i];
    public NodeFlags Flags(int i) => FlagsOf[i];
    public bool Has(int i, NodeFlags f) => (FlagsOf[i] & f) != 0;
    public bool IsFolder(int i) => (FlagsOf[i] & NodeFlags.Folder) != 0;
    public byte Category(int i) => CategoryOf[i];
    public int FirstChild(int i) => First[i];
    public int ChildCount(int i) => Count[i];

    public string Path(int i)
    {
        if (i == 0) return Root;
        var parts = new Stack<string>();
        for (; i != 0; i = ParentOf[i]) parts.Push(Name(i));
        return Root + string.Join('\\', parts);
    }

    /// <returns>The row for a full path, or -1.</returns>
    public int Find(string path)
    {
        if (!path.StartsWith(Root, StringComparison.OrdinalIgnoreCase)) return path.TrimEnd('\\').Equals(Root.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase) ? 0 : -1;
        int at = 0;
        Span<byte> want = stackalloc byte[1024];
        foreach (var part in path.AsSpan(Root.Length).Split('\\'))
        {
            var name = path.AsSpan(Root.Length)[part];
            if (name.IsEmpty) continue;
            if (Utf8.FromUtf16(name, want, out _, out int bytes) != System.Buffers.OperationStatus.Done || (at = Child(at, name, want[..bytes])) < 0) return -1;
        }
        return at;
    }

    int Child(int folder, ReadOnlySpan<char> name, ReadOnlySpan<byte> utf8)
    {
        bool plain = Ascii.IsValid(utf8);
        for (int c = First[folder], end = c + Count[folder]; c < end; c++)
        {
            var n = NameBytes(c);
            if (plain ? n.Length == utf8.Length && Ascii.EqualsIgnoreCase(n, utf8) : Name(c).AsSpan().Equals(name, StringComparison.OrdinalIgnoreCase)) return c;
        }
        return -1;
    }

    /// <summary>Every row below a folder (not itself). Whole runs at a time, so it is quick even for a drive.</summary>
    public IEnumerable<int> Below(int folder)
    {
        var todo = new Stack<int>();
        todo.Push(folder);
        while (todo.TryPop(out int f))
            for (int c = First[f], end = c + Count[f]; c < end; c++)
            {
                if ((FlagsOf[c] & NodeFlags.Removed) != 0) continue;
                yield return c;
                if (Count[c] > 0) todo.Push(c);
            }
    }

    public bool IsBelow(int i, int folder)
    {
        for (; i > folder; i = ParentOf[i]) { }
        return i == folder;
    }

    /// <summary>
    /// When a folder last changed in a way that matters: the latest day by which at least 1% of it had changed. Otherwise one small
    /// log file would make a 60 GB game nobody has opened in years look new.
    /// </summary>
    public uint FolderTouched(int folder)
    {
        if (!IsFolder(folder)) return TouchedAt[folder];
        uint now = Stamp.Now, newest = 0;
        long total = 0;
        Span<long> weeks = stackalloc long[1600];
        weeks.Clear();
        var todo = new Stack<int>();
        todo.Push(folder);
        while (todo.TryPop(out int f))
            for (int c = First[f], end = c + Count[f]; c < end; c++)
            {
                if (Count[c] > 0) todo.Push(c);
                if ((FlagsOf[c] & (NodeFlags.Folder | NodeFlags.Removed)) != 0) continue;
                uint t = TouchedAt[c];
                if (t > newest && t <= now) newest = t;
                weeks[Math.Min(Stamp.DaysAgo(t, now) / 2, 1599)] += SizeOf[c];
                total += SizeOf[c];
            }
        if (total == 0) return newest != 0 ? newest : TouchedAt[folder];
        long sum = 0;
        for (int w = 0; w < weeks.Length; w++)
            if ((sum += weeks[w]) >= total / 100 + 1)
            {
                uint at = now - (uint)(w * 2 * 86400);
                return Math.Min(at, newest == 0 ? at : newest);
            }
        return newest;
    }

    /// <summary>Takes something out after it has been recycled or moved, so every total is right without another scan.</summary>
    public void Remove(int i)
    {
        if (i <= 0 || Has(i, NodeFlags.Removed)) return;
        long size = SizeOf[i], files = FilesIn(i);
        Tally(i, -1);
        FlagsOf[i] |= NodeFlags.Removed;
        for (int p = ParentOf[i]; ; p = ParentOf[p]) { SizeOf[p] -= size; LengthOf[p] -= files; if (p == 0) break; }
    }

    public void PutBack(int i)
    {
        if (i <= 0 || !Has(i, NodeFlags.Removed)) return;
        long size = SizeOf[i], files = FilesIn(i);
        FlagsOf[i] &= ~NodeFlags.Removed;
        Tally(i, 1);
        for (int p = ParentOf[i]; ; p = ParentOf[p]) { SizeOf[p] += size; LengthOf[p] += files; if (p == 0) break; }
    }

    public bool IsGone(int i)
    {
        for (; i > 0; i = ParentOf[i]) if (Has(i, NodeFlags.Removed)) return true;
        return false;
    }

    void Tally(int i, int sign)
    {
        if (!IsFolder(i)) { ByCategory[CategoryOf[i]] += sign * SizeOf[i]; return; }
        foreach (int c in Below(i)) if (!IsFolder(c)) ByCategory[CategoryOf[c]] += sign * SizeOf[c];
    }
}
