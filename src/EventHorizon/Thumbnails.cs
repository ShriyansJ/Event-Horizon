using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using EventHorizon.Core.Native;

namespace EventHorizon;

/// <summary>The same small pictures File Explorer shows, for anything Windows can draw: photos, films, PDFs, 3D models.</summary>
static partial class Thumbnails
{
    const int BiggerIsFine = 0x1, OnlyStored = 0x10, NoIcons = 0x8;

    public static Task<byte[]?> Of(string path, int size, bool onlyStored)
    {
        var done = new TaskCompletionSource<byte[]?>(TaskCreationOptions.RunContinuationsAsynchronously);
        // some of the programs that make these need a thread of this kind. A slow one must not hold up the rest
        var t = new Thread(() => { try { done.SetResult(Make(path, size, onlyStored)); } catch (Exception e) when (e is COMException or ExternalException or ArgumentException or InvalidCastException) { done.SetResult(null); } }) { IsBackground = true };
        t.SetApartmentState(ApartmentState.STA);
        t.Start();
        return Task.WhenAny(done.Task, Task.Delay(8000).ContinueWith(_ => (byte[]?)null, TaskScheduler.Default)).Unwrap();
    }

    static byte[]? Make(string path, int size, bool onlyStored)
    {
        if (ShellApi.Item(path) is not ShellApi.IShellItemImageFactory maker) return null;
        try
        {
            if (maker.GetImage(new ShellApi.Size { Width = size, Height = size }, NoIcons | BiggerIsFine | (onlyStored ? OnlyStored : 0), out nint bitmap) != 0) return null;
            try { return Png(bitmap); } finally { DeleteObject(bitmap); }
        }
        finally { Marshal.ReleaseComObject(maker); }
    }

    static byte[]? Png(nint bitmap)
    {
        if (GetObjectW(bitmap, Marshal.SizeOf<Bits>(), out var b) == 0 || b.Width <= 0 || b.Height <= 0) return null;
        using var picture = b.BitsPixel == 32 ? Copy(bitmap, b.Width, b.Height) : Image.FromHbitmap(bitmap);
        using var o = new MemoryStream();
        picture.Save(o, ImageFormat.Png);
        return o.ToArray();
    }

    /// <summary>
    /// Copies the pixels with their transparency, which the usual way loses. Some of these are stored from the bottom up and some
    /// from the top down, so Windows is asked for them from the top down. Some have no transparency at all, and say so by leaving it zero.
    /// </summary>
    static Bitmap Copy(nint bitmap, int w, int h)
    {
        var pixels = new int[w * h];
        var header = new Header { Size = Marshal.SizeOf<Header>(), Width = w, Height = -h, Planes = 1, BitCount = 32 };
        nint screen = GetDC(0);
        try { if (GetDIBits(screen, bitmap, 0, (uint)h, pixels, ref header, 0) == 0) return Image.FromHbitmap(bitmap); }
        finally { _ = ReleaseDC(0, screen); }
        bool clear = !pixels.AsSpan().ContainsAnyInRange(int.MinValue, -1) && !pixels.AsSpan().ContainsAnyInRange(0x01000000, int.MaxValue);
        var copy = new Bitmap(w, h, clear ? PixelFormat.Format32bppRgb : PixelFormat.Format32bppPArgb);
        var to = copy.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.WriteOnly, copy.PixelFormat);
        for (int y = 0; y < h; y++) Marshal.Copy(pixels, y * w, to.Scan0 + y * to.Stride, w);
        copy.UnlockBits(to);
        return copy;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct Bits { public int Type, Width, Height, WidthBytes; public ushort Planes, BitsPixel; public nint Pixels; }

    [StructLayout(LayoutKind.Sequential)]
    struct Header { public int Size, Width, Height; public ushort Planes, BitCount; public int Compression, SizeImage, X, Y, Used, Important; }

    [LibraryImport("user32.dll")] private static partial nint GetDC(nint window);
    [LibraryImport("user32.dll")] private static partial int ReleaseDC(nint window, nint dc);
    [LibraryImport("gdi32.dll")] private static partial int GetDIBits(nint dc, nint bitmap, uint from, uint rows, [Out] int[] pixels, ref Header header, uint usage);
    [LibraryImport("gdi32.dll")] private static partial int GetObjectW(nint handle, int size, out Bits bits);
    [LibraryImport("gdi32.dll")][return: MarshalAs(UnmanagedType.Bool)] private static partial bool DeleteObject(nint handle);
}
