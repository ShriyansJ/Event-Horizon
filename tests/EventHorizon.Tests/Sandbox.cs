using EventHorizon.Core.Index;
using EventHorizon.Core.Scan;

namespace EventHorizon.Tests;

/// <summary>A throwaway folder. Every test that changes files works only inside one of these.</summary>
public sealed class Sandbox : IDisposable
{
    public string Path { get; } = Directory.CreateTempSubdirectory("event-horizon-test-").FullName;

    public string File(string name, int bytes, byte fill = 1, int daysOld = 0)
    {
        string p = System.IO.Path.Join(Path, name);
        Directory.CreateDirectory(System.IO.Path.GetDirectoryName(p)!);
        var data = new byte[bytes];
        Array.Fill(data, fill);
        System.IO.File.WriteAllBytes(p, data);
        if (daysOld > 0)
        {
            var t = DateTime.UtcNow.AddDays(-daysOld);
            System.IO.File.SetCreationTimeUtc(p, t);
            System.IO.File.SetLastWriteTimeUtc(p, t);
        }
        return p;
    }

    /// <summary>A file that takes up room without anything being written into it, so a large one costs no time.</summary>
    public string Room(string name, long bytes)
    {
        string p = System.IO.Path.Join(Path, name);
        Directory.CreateDirectory(System.IO.Path.GetDirectoryName(p)!);
        using var f = System.IO.File.Create(p);
        f.SetLength(bytes);
        return p;
    }

    public DriveIndex Scan(int threads = 4)
    {
        var w = new Walker(Path + "\\");
        w.Run(threads, default);
        return IndexBuilder.Build(w.Root);
    }

    public void Dispose()
    {
        foreach (var f in Directory.EnumerateFiles(Path, "*", new EnumerationOptions { RecurseSubdirectories = true, AttributesToSkip = FileAttributes.ReparsePoint })) System.IO.File.SetAttributes(f, FileAttributes.Normal);
        // a junction is removed as itself first, so that what it points at is never touched
        foreach (var d in Directory.EnumerateDirectories(Path, "*", new EnumerationOptions { RecurseSubdirectories = false, AttributesToSkip = 0 }))
            if ((System.IO.File.GetAttributes(d) & FileAttributes.ReparsePoint) != 0) Directory.Delete(d);
        Directory.Delete(Path, recursive: true);
    }
}
