using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace EventHorizon.Core.Native;

/// <summary>One entry of a folder, exactly as the file system reports it.</summary>
public readonly record struct RawEntry(
    string Name, FileAttributes Attributes, long Length, long Allocated, long CreatedUtc, long ModifiedUtc, uint ReparseTag, ulong FileId)
{
    public bool IsDirectory => (Attributes & FileAttributes.Directory) != 0;
    public bool IsReparsePoint => (Attributes & FileAttributes.ReparsePoint) != 0;

    /// <summary>Junctions, symbolic links and mount points: names that stand for something kept elsewhere.</summary>
    public bool IsLink => IsReparsePoint && (ReparseTag & 0x2000_0000) != 0;

    /// <summary>A OneDrive (or similar) file whose bytes are online only. Reading it would download it.</summary>
    public bool IsOnlineOnly => ((int)Attributes & 0x0040_0000) != 0 || (Attributes & FileAttributes.Offline) != 0;
}

/// <summary>
/// Reads a folder through one open handle. Compared with asking about each file in turn this is far faster, and it also
/// gives the size on disk and the file's identity, which is what lets hard links be counted once.
/// </summary>
public static unsafe partial class DirectoryReader
{
    const int IdBothRestart = 11, IdBoth = 10, FullRestart = 15, Full = 14;
    const int ErrorNoMoreFiles = 18, ErrorInvalidParameter = 87, ErrorNotSupported = 50;

    /// <returns>0, or the Windows error that stopped the read.</returns>
    public static int Read(string path, byte[] buffer, List<RawEntry> into)
    {
        using var handle = CreateFileW(Long(path), 0x1 /* list */ | 0x80 /* read attributes */ | 0x100000, 7, 0, 3, 0x0200_0000 /* folder */, 0);
        if (handle.IsInvalid) return Marshal.GetLastPInvokeError();
        fixed (byte* p = buffer)
        {
            bool withId = true, first = true;
            while (true)
            {
                int cls = withId ? first ? IdBothRestart : IdBoth : first ? FullRestart : Full;
                if (!GetFileInformationByHandleEx(handle, cls, p, (uint)buffer.Length))
                {
                    int e = Marshal.GetLastPInvokeError();
                    if (e == ErrorNoMoreFiles) return 0;
                    if (first && withId && e is ErrorInvalidParameter or ErrorNotSupported) { withId = false; continue; }
                    return e;
                }
                first = false;
                for (byte* q = p; ;)
                {
                    int next = *(int*)q, nameBytes = *(int*)(q + 60);
                    var name = new ReadOnlySpan<char>(q + (withId ? 104 : 68), nameBytes / 2);
                    if (!(name.Length == 1 && name[0] == '.' || name.Length == 2 && name[0] == '.' && name[1] == '.'))
                    {
                        var attr = (FileAttributes)(*(int*)(q + 56));
                        into.Add(new RawEntry(new string(name), attr, *(long*)(q + 40), *(long*)(q + 48), *(long*)(q + 8), *(long*)(q + 24),
                            (attr & FileAttributes.ReparsePoint) != 0 ? *(uint*)(q + 64) : 0, withId ? *(ulong*)(q + 96) : 0));
                    }
                    if (next == 0) break;
                    q += next;
                }
            }
        }
    }

    /// <summary>Asks about one file directly. Slower than a listing, but right for compressed and sparse files.</summary>
    public static long SizeOnDisk(string path)
    {
        uint low = GetCompressedFileSizeW(Long(path), out uint high);
        return low == uint.MaxValue && Marshal.GetLastPInvokeError() != 0 ? 0 : (long)high << 32 | low;
    }

    /// <summary>The form of a path that is not limited to 260 characters.</summary>
    public static string Long(string path) =>
        path.StartsWith(@"\\?\", StringComparison.Ordinal) ? path : path.StartsWith(@"\\", StringComparison.Ordinal) ? @"\\?\UNC\" + path[2..] : @"\\?\" + path;

    [LibraryImport("kernel32.dll", SetLastError = true, StringMarshalling = StringMarshalling.Utf16)]
    private static partial SafeFileHandle CreateFileW(string name, uint access, uint share, nint security, uint disposition, uint flags, nint template);

    [LibraryImport("kernel32.dll", SetLastError = true, StringMarshalling = StringMarshalling.Utf16)]
    private static partial uint GetCompressedFileSizeW(string name, out uint high);

    [LibraryImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool GetFileInformationByHandleEx(SafeFileHandle handle, int cls, void* buffer, uint size);
}
