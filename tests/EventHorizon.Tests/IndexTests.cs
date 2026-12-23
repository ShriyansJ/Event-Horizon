using System.Diagnostics;
using System.Runtime.InteropServices;
using EventHorizon.Core.Index;
using EventHorizon.Core.Scan;
using Xunit;

namespace EventHorizon.Tests;

public partial class IndexTests
{
    [LibraryImport("kernel32.dll", StringMarshalling = StringMarshalling.Utf16)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool CreateHardLinkW(string link, string existing, nint security);

    [Fact]
    public void Adds_up_every_file_and_folder()
    {
        using var s = new Sandbox();
        s.File(@"a\one.bin", 100_000);
        s.File(@"a\b\two.bin", 300_000);
        s.File(@"a\b\ünï — 名前.txt", 5_000);
        s.File("three.bin", 50_000);
        Directory.CreateDirectory(Path.Join(s.Path, "empty"));
        var x = s.Scan();

        Assert.Equal(4, x.FilesIn(0));
        int a = x.Find(Path.Join(s.Path, "a")), b = x.Find(Path.Join(s.Path, @"a\b")), odd = x.Find(Path.Join(s.Path, @"A\B\ÜNÏ — 名前.txt"));
        Assert.True(a > 0 && b > 0 && odd > 0);
        Assert.Equal(3, x.FilesIn(a));
        Assert.Equal(5_000, x.FileLength(odd));
        Assert.Equal(x.Size(0), Enumerable.Range(1, x.Length - 1).Where(i => !x.IsFolder(i)).Sum(x.Size));
        Assert.Equal(x.Size(a), x.Size(b) + x.Size(x.Find(Path.Join(s.Path, @"a\one.bin"))));
        for (int i = 0; i < x.Length; i++) Assert.Equal(i, x.Find(x.Path(i)));
        Assert.Equal(-1, x.Find(Path.Join(s.Path, @"a\nothing")));
        Assert.Equal(-1, x.Find(@"Q:\somewhere"));
    }

    [Fact]
    public void A_search_counts_nothing_twice()
    {
        using var s = new Sandbox();
        s.File(@"holiday\one.bin", 100_000);
        s.File(@"holiday\holiday.bin", 300_000);
        s.File("holiday.txt", 5_000);
        s.File("other.bin", 50_000);
        var x = s.Scan();
        var found = EventHorizon.Core.Search.Searcher.Run(EventHorizon.Core.Search.Query.Parse("holiday"), [x], EventHorizon.Core.Classify.KnownPlaces.Read(), new EventHorizon.Core.Duplicates.DuplicateSet(), 10);
        Assert.Equal(3, found.Count);
        Assert.Equal(x.Size(x.Find(Path.Join(s.Path, "holiday"))) + x.Size(x.Find(Path.Join(s.Path, "holiday.txt"))), found.Bytes);
    }

    [Fact]
    public void Lists_the_largest_first()
    {
        using var s = new Sandbox();
        s.File("small", 10_000); s.File("large", 900_000); s.File(@"middle\x", 400_000);
        var x = s.Scan();
        Assert.Equal(["large", "middle", "small"], Enumerable.Range(x.FirstChild(0), x.ChildCount(0)).Select(x.Name));
    }

    [Fact]
    public void Counts_a_hard_link_once_and_never_follows_a_junction()
    {
        using var s = new Sandbox();
        using var elsewhere = new Sandbox();
        elsewhere.File("outside.bin", 2_000_000);
        string first = s.File(@"d\file.bin", 1_000_000);
        Assert.True(CreateHardLinkW(Path.Join(s.Path, @"d\again.bin"), first, 0));
        using (var p = Process.Start(new ProcessStartInfo("cmd.exe", $"/c mklink /J \"{Path.Join(s.Path, "jump")}\" \"{elsewhere.Path}\"") { CreateNoWindow = true, UseShellExecute = false, RedirectStandardOutput = true })!) p.WaitForExit();
        var x = s.Scan();
        Assert.InRange(x.Size(0), 1_000_000, 1_100_000);
        int jump = x.Find(Path.Join(s.Path, "jump"));
        Assert.True(x.Has(jump, NodeFlags.Link));
        Assert.Equal(0, x.ChildCount(jump));
        Assert.Equal(1, Enumerable.Range(1, x.Length - 1).Count(i => x.Has(i, NodeFlags.ExtraName)));
    }

    [Fact]
    public void Reads_paths_longer_than_260_characters()
    {
        using var s = new Sandbox();
        string deep = string.Join('\\', Enumerable.Repeat("a-folder-with-a-rather-long-name", 12)) + @"\end.bin";
        s.File(deep, 7_000);
        var x = s.Scan();
        Assert.Equal(1, x.FilesIn(0));
        Assert.True(x.Find(Path.Join(s.Path, deep)) > 0);
    }

    [Fact]
    public void Survives_a_folder_with_thousands_of_files()
    {
        using var s = new Sandbox();
        for (int i = 0; i < 3000; i++) s.File($"many\\{i}.dat", 10);
        Assert.Equal(3000, s.Scan().FilesIn(0));
    }

    [Fact]
    public void Saves_and_loads_the_same_thing()
    {
        using var s = new Sandbox();
        using var store = new Sandbox();
        s.File(@"x\1.txt", 9_000, daysOld: 500); s.File(@"x\2.txt", 9_000); s.File(@"y\1.txt", 123_456);
        var a = s.Scan();
        string file = Path.Join(store.Path, "t.ehx");
        IndexFile.Save(a, file);
        var b = IndexFile.Load(file)!;
        Assert.Equal(a.Length, b.Length);
        for (int i = 0; i < a.Length; i++) Assert.Equal((a.Path(i), a.Size(i), a.FileLength(i), a.Touched(i), a.Modified(i), a.Flags(i)), (b.Path(i), b.Size(i), b.FileLength(i), b.Touched(i), b.Modified(i), b.Flags(i)));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(40)]
    [InlineData(2000)]
    public void Refuses_a_damaged_file(int keep)
    {
        using var s = new Sandbox();
        for (int i = 0; i < 50; i++) s.File($"{i}.txt", 5_000);
        string file = Path.Join(s.Path, "t.ehx");
        IndexFile.Save(s.Scan(), file);
        File.WriteAllBytes(file, File.ReadAllBytes(file)[..keep]);
        Assert.Null(IndexFile.Load(file));
        Assert.Null(IndexFile.Load(file + ".missing"));
    }

    [Fact]
    public void Taking_something_out_and_putting_it_back_keeps_every_total_right()
    {
        using var s = new Sandbox();
        s.File(@"a\b\1.mp4", 500_000); s.File(@"a\b\2.txt", 200_000); s.File(@"a\3.txt", 100_000);
        var x = s.Scan();
        var before = Enumerable.Range(0, x.Length).Select(x.Size).ToArray();
        int b = x.Find(Path.Join(s.Path, @"a\b"));
        x.Remove(b);
        Assert.Equal(before[0] - before[b], x.Size(0));
        Assert.Equal(1, x.FilesIn(0));
        Assert.True(x.IsGone(x.Find(Path.Join(s.Path, @"a\b\1.mp4"))));
        x.Remove(b); // twice is the same as once
        x.PutBack(b);
        Assert.Equal(before, Enumerable.Range(0, x.Length).Select(x.Size));
        Assert.Equal(3, x.FilesIn(0));
    }

    [Fact]
    public void One_small_new_file_does_not_make_an_old_folder_new()
    {
        using var s = new Sandbox();
        s.File(@"game\data.bin", 5_000_000, daysOld: 800);
        s.File(@"game\last.log", 200);
        var x = s.Scan();
        int game = x.Find(Path.Join(s.Path, "game"));
        Assert.InRange(Stamp.DaysAgo(x.FolderTouched(game), Stamp.Now), 795, 802);
        s.File(@"game\patch.bin", 1_000_000);
        x = s.Scan();
        Assert.InRange(Stamp.DaysAgo(x.FolderTouched(x.Find(Path.Join(s.Path, "game"))), Stamp.Now), 0, 2);
    }

    [Fact]
    public void Cancelling_keeps_what_was_found()
    {
        using var s = new Sandbox();
        for (int i = 0; i < 200; i++) s.File($"{i}\\f.bin", 5_000);
        var w = new Walker(s.Path + "\\");
        w.Run(2, new CancellationToken(true));
        Assert.True(IndexBuilder.Build(w.Root).Length >= 1);
    }

    [Fact]
    public void A_skipped_folder_is_not_read()
    {
        using var s = new Sandbox();
        s.File(@"no\secret.bin", 100_000); s.File(@"yes\ok.bin", 100_000);
        var w = new Walker(s.Path + "\\", [Path.Join(s.Path, "NO")]);
        w.Run(2, default);
        Assert.Equal(1, w.Files);
    }
}
