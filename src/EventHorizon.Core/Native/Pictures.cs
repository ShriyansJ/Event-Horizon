using System.Runtime.InteropServices;

namespace EventHorizon.Core.Native;

/// <summary>Small pictures and a few facts about photos and films, as File Explorer has them. Only ever reads.</summary>
public static partial class Pictures
{
    /// <summary>Pixels from the top down, four bytes each: blue, green, red and one that is not used.</summary>
    public sealed record Small(int Width, int Height, byte[] Pixels);

    [ComImport, Guid("7e9fb0d3-919f-4307-ab2e-9b1860310c93"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellItem2
    {
        // the first five belong to IShellItem
        void BindToHandler(nint pbc, in Guid bhid, in Guid riid, out nint ppv);
        void GetParent(out nint ppsi);
        void GetDisplayName(uint name, out nint text);
        void GetAttributes(uint mask, out uint attributes);
        void Compare(nint other, uint hint, out int order);
        [PreserveSig] int GetPropertyStore(int flags, in Guid riid, out nint store);
        [PreserveSig] int GetPropertyStoreWithCreateObject(int flags, nint create, in Guid riid, out nint store);
        [PreserveSig] int GetPropertyStoreForKeys(nint keys, uint count, int flags, in Guid riid, out nint store);
        [PreserveSig] int GetPropertyDescriptionList(in Key type, in Guid riid, out nint list);
        [PreserveSig] int Update(nint pbc);
        [PreserveSig] int GetProperty(in Key key, nint value);
        [PreserveSig] int GetCLSID(in Key key, out Guid id);
        [PreserveSig] int GetFileTime(in Key key, out long time);
        [PreserveSig] int GetInt32(in Key key, out int number);
        [PreserveSig] int GetString(in Key key, out nint text);
        [PreserveSig] int GetUInt32(in Key key, out uint number);
        [PreserveSig] int GetUInt64(in Key key, out ulong number);
    }

    [StructLayout(LayoutKind.Sequential, Pack = 4)]
    readonly struct Key(string set, uint id) { public readonly Guid Set = new(set); public readonly uint Id = id; }

    static readonly Key Wide = new("6444048F-4C8B-11D1-8B70-080036B11A03", 3), High = new("6444048F-4C8B-11D1-8B70-080036B11A03", 4), Taken = new("14B81DA1-0135-4D31-96D9-6CBFC9671A99", 36867);
    static readonly Key FilmWide = new("64440491-4C8B-11D1-8B70-080036B11A03", 3), FilmHigh = new("64440491-4C8B-11D1-8B70-080036B11A03", 4), Length = new("64440490-4C8B-11D1-8B70-080036B11A03", 3);

    /// <param name="Seconds">How long a film is. 0 when it is a picture, or when nobody knows.</param>
    /// <param name="TakenUtc">When the camera says it was made.</param>
    public readonly record struct Facts(int Width, int Height, double Seconds, DateTime? TakenUtc);

    public static Facts About(string path, bool film)
    {
        if (ShellApi.Item(path) is not IShellItem2 item) return default;
        try
        {
            int w = item.GetUInt32(film ? FilmWide : Wide, out uint a) == 0 ? (int)Math.Min(a, 1 << 20) : 0, h = item.GetUInt32(film ? FilmHigh : High, out uint b) == 0 ? (int)Math.Min(b, 1 << 20) : 0;
            double seconds = film && item.GetUInt64(Length, out ulong t) == 0 ? t / 1e7 : 0;
            DateTime? taken = !film && item.GetFileTime(Taken, out long when) == 0 && when > 0 && when < DateTime.MaxValue.ToFileTimeUtc() ? DateTime.FromFileTimeUtc(when) : null;
            return new Facts(w, h, seconds, taken);
        }
        finally { Marshal.ReleaseComObject(item); }
    }

    /// <summary>The picture File Explorer would show, no larger than it has to be. Null when it has none. Call it from a thread of the shell's own kind.</summary>
    public static Small? Of(string path, int size)
    {
        if (ShellApi.Item(path) is not ShellApi.IShellItemImageFactory maker) return null;
        try
        {
            if (maker.GetImage(new ShellApi.Size { Width = size, Height = size }, 0x8 /* never an icon */, out nint bitmap) != 0) return null;
            try { return Read(bitmap); } finally { DeleteObject(bitmap); }
        }
        finally { Marshal.ReleaseComObject(maker); }
    }

    static Small? Read(nint bitmap)
    {
        if (GetObjectW(bitmap, Marshal.SizeOf<Bits>(), out var b) == 0 || b.Width is <= 0 or > 4096 || b.Height is <= 0 or > 4096) return null;
        var pixels = new byte[b.Width * b.Height * 4];
        var header = new Header { Size = Marshal.SizeOf<Header>(), Width = b.Width, Height = -b.Height, Planes = 1, BitCount = 32 };
        nint screen = GetDC(0);
        try { return GetDIBits(screen, bitmap, 0, (uint)b.Height, pixels, ref header, 0) == 0 ? null : new Small(b.Width, b.Height, pixels); }
        finally { _ = ReleaseDC(0, screen); }
    }

    [StructLayout(LayoutKind.Sequential)] struct Bits { public int Type, Width, Height, WidthBytes; public ushort Planes, BitsPixel; public nint Pixels; }
    [StructLayout(LayoutKind.Sequential)] struct Header { public int Size, Width, Height; public ushort Planes, BitCount; public int Compression, SizeImage, X, Y, Used, Important; }

    [LibraryImport("user32.dll")] private static partial nint GetDC(nint window);
    [LibraryImport("user32.dll")] private static partial int ReleaseDC(nint window, nint dc);
    [LibraryImport("gdi32.dll")] private static partial int GetDIBits(nint dc, nint bitmap, uint from, uint rows, [Out] byte[] pixels, ref Header header, uint usage);
    [LibraryImport("gdi32.dll")] private static partial int GetObjectW(nint handle, int size, out Bits bits);
    [LibraryImport("gdi32.dll")][return: MarshalAs(UnmanagedType.Bool)] private static partial bool DeleteObject(nint handle);
}
