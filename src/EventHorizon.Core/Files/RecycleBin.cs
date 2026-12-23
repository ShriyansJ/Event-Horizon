using System.Buffers.Binary;
using System.Security.Principal;
using System.Text;
using EventHorizon.Core.Native;
using Microsoft.Win32;

namespace EventHorizon.Core.Files;

/// <param name="Id">The record Windows keeps beside each deleted item. It is what identifies one.</param>
public sealed record Deleted(string Id, string Name, string From, long Bytes, DateTime WhenUtc, bool Folder)
{
    public string Path => System.IO.Path.Join(From, Name);
}

/// <param name="Limit">The most the bin may hold, in bytes.</param>
/// <param name="Off">Windows is set to delete straight away on this drive.</param>
public readonly record struct BinSpace(long Limit, long Used, bool Off);

/// <summary>
/// The Windows Recycle Bin, read directly. Every deleted item is two files: <c>$R…</c> is the item, <c>$I…</c> says where it came
/// from, how big it is and when it went.
/// </summary>
public static class RecycleBin
{
    static readonly string Me = WindowsIdentity.GetCurrent().User?.Value ?? "";

    static string FolderOn(string root) => Path.Join(root, "$Recycle.Bin", Me);

    public static List<Deleted> List(string root)
    {
        var found = new List<Deleted>();
        try
        {
            foreach (var record in Directory.EnumerateFiles(FolderOn(root), "$I*", new EnumerationOptions { AttributesToSkip = 0, IgnoreInaccessible = true }))
                if (Read(record) is { } d) found.Add(d);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        return found;
    }

    static Deleted? Read(string record)
    {
        try
        {
            var b = File.ReadAllBytes(record);
            if (b.Length < 28) return null;
            long version = BinaryPrimitives.ReadInt64LittleEndian(b), size = BinaryPrimitives.ReadInt64LittleEndian(b.AsSpan(8)), when = BinaryPrimitives.ReadInt64LittleEndian(b.AsSpan(16));
            string from = version == 2 ? Encoding.Unicode.GetString(b, 28, Math.Min(BinaryPrimitives.ReadInt32LittleEndian(b.AsSpan(24)) * 2, b.Length - 28)) : Encoding.Unicode.GetString(b, 24, b.Length - 24);
            from = from.TrimEnd('\0');
            if (from.IndexOf('\0') is > 0 and var end) from = from[..end];
            string item = ItemOf(record);
            bool folder = Directory.Exists(item);
            if (!folder && !File.Exists(item) || Path.GetDirectoryName(from) is not { } dir) return null; // restored or emptied, with its record left behind
            return new Deleted(record, Path.GetFileName(from), dir, size, DateTime.FromFileTimeUtc(when), folder);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException) { return null; }
    }

    static string ItemOf(string record) => Path.Join(Path.GetDirectoryName(record), "$R" + Path.GetFileName(record)[2..]);

    /// <summary>Puts one item back where it was. Never writes over anything: if the place is taken, it gets a new name.</summary>
    /// <returns>Where it is now.</returns>
    public static string Restore(string id)
    {
        string full = Path.GetFullPath(id);
        if (!full.StartsWith(FolderOn(Path.GetPathRoot(full)!) + "\\", StringComparison.OrdinalIgnoreCase) || !Path.GetFileName(full).StartsWith("$I", StringComparison.OrdinalIgnoreCase) || Me.Length == 0)
            throw new InvalidOperationException("That is not in the Recycle Bin.");
        var d = Read(full) ?? throw new FileNotFoundException("It is no longer in the Recycle Bin.");
        Directory.CreateDirectory(d.From);
        string to = d.Path;
        for (int n = 1; File.Exists(to) || Directory.Exists(to); n++)
            to = Path.Join(d.From, d.Folder ? $"{d.Name} (restored{(n > 1 ? " " + n : "")})" : $"{Path.GetFileNameWithoutExtension(d.Name)} (restored{(n > 1 ? " " + n : "")}){Path.GetExtension(d.Name)}");
        // same drive, so this is a rename: it either happens completely or not at all
        if (d.Folder) Directory.Move(ItemOf(full), to); else File.Move(ItemOf(full), to, overwrite: false);
        File.Delete(full);
        ShellApi.SHChangeNotify(0x08000000 /* associations changed: makes the bin on the desktop look again */, 0x1000, 0, 0);
        return to;
    }

    public static void Empty(string root, nint owner)
    {
        int hr = ShellApi.SHEmptyRecycleBinW(owner, root, 0x7 /* no question, no progress, no sound: the app has asked already */);
        // Windows reports an already empty bin as a failure
        if (hr != 0 && List(root).Count > 0) throw new IOException($"Windows could not empty the Recycle Bin (0x{hr:X8}).");
    }

    public static unsafe BinSpace Space(string root)
    {
        long used = List(root).Sum(d => d.Bytes);
        var drive = new DriveInfo(root);
        long gb = drive.TotalSize >> 30;
        // Windows' own rule when nothing has been set: 10% of the first 40 GB and 5% of the rest
        long limit = (long)(Math.Min(gb, 40) * 0.10 * (1L << 30) + Math.Max(0, gb - 40) * 0.05 * (1L << 30));
        bool off = false;
        Span<char> name = stackalloc char[64];
        fixed (char* p = name)
            if (ShellApi.GetVolumeNameForVolumeMountPointW(root, p, 64))
            {
                string volume = new string(name[..name.IndexOf('\0')]);
                string id = volume[volume.IndexOf('{')..].TrimEnd('\\');
                using var key = Registry.CurrentUser.OpenSubKey($@"Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket\Volume\{id}");
                if (key?.GetValue("MaxCapacity") is int mb and > 0) limit = (long)mb << 20;
                off = key?.GetValue("NukeOnDelete") is 1;
            }
        using var policy = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Policies\Explorer");
        return new BinSpace(limit, used, off || policy?.GetValue("NoRecycleFiles") is 1);
    }
}
