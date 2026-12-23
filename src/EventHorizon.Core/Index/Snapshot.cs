using System.IO.Compression;
using System.Text;

namespace EventHorizon.Core.Index;

/// <summary>How large the large things on a drive were at one moment. Small enough to keep one for every day.</summary>
public sealed class Snapshot
{
    /// <summary>Anything smaller is left out, and counts as part of the folder it is in.</summary>
    public const long Least = 10L << 20;
    const uint Magic = 0x31504845; // "EHP1"

    public DateTime WhenUtc { get; init; }
    /// <summary>Everything the scan counted.</summary>
    public long Used { get; init; }
    /// <summary>Folders that scan was told to leave out. What is in them says nothing about growth.</summary>
    public string[] Skipped { get; init; } = [];
    /// <summary>Bytes by path, without the drive.</summary>
    public Dictionary<string, long> Sizes { get; init; } = [];

    public static Snapshot Of(DriveIndex x, string[] skipped)
    {
        var sizes = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
        void Visit(int folder, string at)
        {
            for (int c = x.FirstChild(folder), end = c + x.ChildCount(folder); c < end; c++)
            {
                if (x.Size(c) < Least || x.Has(c, NodeFlags.Removed)) continue;
                string path = at + x.Name(c);
                sizes[path] = x.Size(c);
                if (x.IsFolder(c)) Visit(c, path + "\\");
            }
        }
        Visit(0, "");
        return new Snapshot { WhenUtc = x.ScannedUtc, Used = x.Size(0), Skipped = skipped, Sizes = sizes };
    }

    void Save(string path)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        using (var w = new BinaryWriter(new GZipStream(File.Create(path + ".new"), CompressionLevel.Optimal), Encoding.UTF8))
        {
            w.Write(Magic); w.Write(WhenUtc.Ticks); w.Write(Used); w.Write(Skipped.Length);
            foreach (var s in Skipped) w.Write(s);
            w.Write(Sizes.Count);
            foreach (var (p, b) in Sizes) { w.Write(p); w.Write(b); }
        }
        File.Move(path + ".new", path, overwrite: true);
    }

    static Snapshot? Load(string path)
    {
        try
        {
            using var r = new BinaryReader(new GZipStream(File.OpenRead(path), CompressionMode.Decompress), Encoding.UTF8);
            if (r.ReadUInt32() != Magic) return null;
            var when = new DateTime(r.ReadInt64(), DateTimeKind.Utc);
            long used = r.ReadInt64();
            var skipped = new string[r.ReadInt32()];
            for (int i = 0; i < skipped.Length; i++) skipped[i] = r.ReadString();
            int n = r.ReadInt32();
            var sizes = new Dictionary<string, long>(n, StringComparer.OrdinalIgnoreCase);
            while (n-- > 0) { string p = r.ReadString(); sizes[p] = r.ReadInt64(); }
            return new Snapshot { WhenUtc = when, Used = used, Skipped = skipped, Sizes = sizes };
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidDataException or ArgumentException or OverflowException or OutOfMemoryException) { return null; }
    }

    /* ---------- the ones that are kept ---------- */

    const string Form = "yyyyMMddHHmmss";

    /// <summary>Every snapshot of a drive, the newest first.</summary>
    /// <param name="index">The drive's index file: they are kept beside it, under the same name.</param>
    public static List<(DateTime WhenUtc, string File)> All(string index)
    {
        string stem = Path.GetFileNameWithoutExtension(index);
        var list = new List<(DateTime, string)>();
        try
        {
            foreach (var f in Directory.EnumerateFiles(Path.GetDirectoryName(index)!, stem + ".*.past"))
                if (DateTime.TryParseExact(Path.GetFileName(f)[(stem.Length + 1)..^5], Form, null, System.Globalization.DateTimeStyles.AssumeUniversal | System.Globalization.DateTimeStyles.AdjustToUniversal, out var t)) list.Add((t, f));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        return [.. list.OrderByDescending(s => s.Item1)];
    }

    public static Snapshot? Load(string index, DateTime when) => All(index).FirstOrDefault(s => Same(s.WhenUtc, when)) is { File: { } f } ? Load(f) : null;
    /// <summary>File names only have whole seconds.</summary>
    public static bool Same(DateTime a, DateTime b) => Math.Abs((a - b).TotalSeconds) < 1.5;

    /// <summary>Adds one, and lets go of those that no longer say anything the others do not.</summary>
    public static void Keep(string index, Snapshot s)
    {
        s.Save(Path.Join(Path.GetDirectoryName(index), $"{Path.GetFileNameWithoutExtension(index)}.{s.WhenUtc.ToString(Form)}.past"));
        foreach (var f in Spare(All(index), s.WhenUtc)) try { File.Delete(f); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { /* the next scan tries again */ }
    }

    /// <summary>The newest two stay, then the first of each day for a month, then the first of each week for a year.</summary>
    internal static IEnumerable<string> Spare(List<(DateTime WhenUtc, string File)> newestFirst, DateTime now)
    {
        var slots = new HashSet<string>();
        foreach (var (when, file) in newestFirst.Skip(2).Reverse())
        {
            double days = (now - when).TotalDays;
            string slot = days < 31 ? "d" + when.ToLocalTime().ToString("yyyyMMdd") : "w" + (int)(when.Ticks / TimeSpan.TicksPerDay / 7);
            if (days > 366 || !slots.Add(slot)) yield return file;
        }
    }
}
