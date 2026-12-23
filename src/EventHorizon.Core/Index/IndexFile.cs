using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;

namespace EventHorizon.Core.Index;

/// <summary>Saves and loads a <see cref="DriveIndex"/> as one file. Written beside the old one and swapped in, so a crash never leaves half a file.</summary>
public static class IndexFile
{
    const uint Magic = 0x31584845; // "EHX1"
    const int Version = 1;

    sealed record Head(string Root, DateTime ScannedUtc, bool Partial, long DeniedFolders, string[] DeniedPaths, long[] ByCategory);

    public static void Save(DriveIndex x, string path)
    {
        Directory.CreateDirectory(System.IO.Path.GetDirectoryName(path)!);
        string draft = path + ".new";
        using (var s = new FileStream(draft, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 20))
        {
            using var w = new BinaryWriter(s, Encoding.UTF8, leaveOpen: true);
            var head = JsonSerializer.SerializeToUtf8Bytes(new Head(x.Root, x.ScannedUtc, x.Partial, x.DeniedFolders, x.DeniedPaths, x.ByCategory));
            w.Write(Magic); w.Write(Version); w.Write(x.Length); w.Write(x.NameAt.Length); w.Write(x.Names.Length); w.Write(head.Length); w.Write(head);
            Put(w, x.ParentOf); Put(w, x.First); Put(w, x.Count); Put(w, x.NameOf); Put(w, x.NameAt); Put(w, x.SizeOf); Put(w, x.LengthOf);
            Put(w, x.TouchedAt); Put(w, x.ModifiedAt); Put(w, x.FlagsOf); Put(w, x.CategoryOf); Put(w, x.Names);
            w.Write(Magic);
        }
        File.Move(draft, path, overwrite: true);
    }

    /// <returns>Null when there is no file or it cannot be trusted. The answer to both is a new scan.</returns>
    public static DriveIndex? Load(string path)
    {
        try
        {
            using var s = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete, 1 << 20, FileOptions.SequentialScan);
            using var r = new BinaryReader(s, Encoding.UTF8);
            if (r.ReadUInt32() != Magic || r.ReadInt32() != Version) return null;
            int rows = r.ReadInt32(), names = r.ReadInt32(), chars = r.ReadInt32(), headBytes = r.ReadInt32();
            if (rows < 1 || names < 2 || chars < 0 || headBytes is < 2 or > 1 << 22) return null;
            var h = JsonSerializer.Deserialize<Head>(r.ReadBytes(headBytes));
            if (h?.ByCategory is not { Length: 7 }) return null;
            var x = new DriveIndex
            {
                Root = h.Root, ScannedUtc = h.ScannedUtc, Partial = h.Partial, DeniedFolders = h.DeniedFolders, DeniedPaths = h.DeniedPaths, ByCategory = h.ByCategory,
                ParentOf = Get<int>(s, rows), First = Get<int>(s, rows), Count = Get<int>(s, rows), NameOf = Get<int>(s, rows), NameAt = Get<int>(s, names),
                SizeOf = Get<long>(s, rows), LengthOf = Get<long>(s, rows), TouchedAt = Get<uint>(s, rows), ModifiedAt = Get<uint>(s, rows),
                FlagsOf = Get<NodeFlags>(s, rows), CategoryOf = Get<byte>(s, rows), Names = Get<byte>(s, chars),
            };
            return r.ReadUInt32() == Magic && x.NameAt[^1] == chars ? x : null;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException or OutOfMemoryException) { return null; }
    }

    static void Put<T>(BinaryWriter w, T[] a) where T : unmanaged => w.Write(MemoryMarshal.AsBytes(a.AsSpan()));

    static T[] Get<T>(Stream s, int n) where T : unmanaged
    {
        var a = GC.AllocateUninitializedArray<T>(n);
        s.ReadExactly(MemoryMarshal.AsBytes(a.AsSpan()));
        return a;
    }
}
