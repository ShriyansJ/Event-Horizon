using System.Diagnostics;
using EventHorizon.Core;
using EventHorizon.Core.Classify;
using EventHorizon.Core.Duplicates;
using EventHorizon.Core.Files;
using EventHorizon.Core.Index;
using EventHorizon.Core.Native;
using EventHorizon.Core.Scan;
using Xunit;

namespace EventHorizon.Tests;

/// <summary>
/// The library as the interface uses it. Every test has a sandbox with files, and a folder for the app's own data. The scan covers
/// the real drive, but everything beside the way to the sandbox is left out, so it takes a moment and nothing else is ever in it.
/// </summary>
public class LibraryTests
{
    static string Root(Sandbox s) => Path.GetPathRoot(s.Path)!;

    /// <summary>Everything on the drive that is not on the way to the sandbox.</summary>
    internal static string[] AllBut(Sandbox s)
    {
        var skip = new List<string>();
        for (var d = new DirectoryInfo(s.Path); d.Parent is { } up; d = up)
            try { skip.AddRange(Directory.EnumerateDirectories(up.FullName).Where(p => !p.Equals(d.FullName, StringComparison.OrdinalIgnoreCase))); }
            catch (UnauthorizedAccessException) { /* what cannot be listed is not read by the scan either */ }
        return [.. skip];
    }

    static string IndexOf(Sandbox s, Sandbox data) => Path.Join(data.Path, $"{Root(s)[0]}-{ShellApi.SerialOf(Root(s)):X8}.ehx");

    static void ScanInto(Sandbox s, Sandbox data)
    {
        var w = new Walker(Root(s), AllBut(s));
        w.Run(4, default);
        var x = IndexBuilder.Build(w.Root);
        Classifier.Assign(x, KnownPlaces.Read());
        IndexFile.Save(x, IndexOf(s, data));
    }

    static Library Open(Sandbox s, Sandbox data, string? own = null) { ScanInto(s, data); return new Library(data.Path, own, null); }
    static string[] Names(View v) => [.. v.Worlds.Select(w => w.Name).Order()];

    [Fact]
    public async Task What_is_shown_stays_true_when_files_go_and_come_back()
    {
        using var s = new Sandbox();
        using var data = new Sandbox();
        string a = s.File("one.bin", 3_000_000), b = s.File("two.bin", 2_000_000);
        s.File(@"deep\three.bin", 1_000_000);
        using (var library = Open(s, data))
        {
            var before = library.Open(Root(s), "overview", folder: s.Path);
            Assert.Equal(["deep", "one.bin", "two.bin"], Names(before));

            var r = await library.Recycle([a], confirmed: true, makeRoom: false, 0);
            Assert.Equal(("Done", 1), (r.Outcome, r.Gone.Count));
            Assert.False(File.Exists(a));
            var after = library.Open(Root(s), "overview", folder: s.Path);
            Assert.Equal(["deep", "two.bin"], Names(after));
            Assert.Equal(before.Bytes - after.Bytes, r.Bytes);
            Assert.Contains(library.Open(Root(s), "bin").Rows, w => w.Name == "one.bin" && w.In == s.Path);
            Assert.Equal(0, library.Search("one.bin", [], 10).Count);
            Assert.Throws<FileNotFoundException>(() => library.Describe(a));

            Assert.Equal(1, library.PutBack([a]));
            Assert.True(File.Exists(a));
            Assert.Equal(Names(before), Names(library.Open(Root(s), "overview", folder: s.Path)));
            Assert.Equal(before.Bytes, library.Open(Root(s), "overview", folder: s.Path).Bytes);

            await library.Recycle([b], true, false, 0);
        }
        // and it is remembered after the app has been closed
        using var again = new Library(data.Path, null, null);
        Assert.Equal(["deep", "one.bin"], Names(again.Open(Root(s), "overview", folder: s.Path)));
        Assert.Equal(1, again.PutBack([b]));
    }

    [Fact]
    public void Everything_beyond_the_largest_is_in_one_group_that_opens()
    {
        using var s = new Sandbox();
        using var data = new Sandbox();
        for (int i = 1; i <= 40; i++) s.File($"file {i:00}.bin", i * 100_000);
        using var library = Open(s, data);
        long all = library.Open(Root(s), "overview", folder: s.Path).Bytes;
        var seen = new List<string>();
        int skip = 0, screens = 0;
        for (; ; screens++)
        {
            var v = library.Open(Root(s), "overview", folder: s.Path, skip: skip, most: 11);
            Assert.InRange(v.Worlds.Count, 1, 13);
            seen.AddRange(v.Worlds.Where(w => !w.Group).Select(w => w.Name));
            if (v.Worlds.FirstOrDefault(w => w.Group) is not { } more) break;
            Assert.Equal($"{40 - seen.Count} smaller items", more.Name);
            Assert.Equal(all, v.Worlds.Sum(w => w.Bytes) + (screens == 0 ? 0 : all - v.Worlds.Sum(w => w.Bytes)));
            skip = int.Parse(more.Key.Split(':')[1]);
        }
        Assert.Equal(3, screens);
        Assert.Equal(40, seen.Distinct().Count());
        Assert.Equal("file 40.bin", seen[0]);
    }

    [Fact]
    public async Task Will_not_delete_the_folder_the_app_runs_from()
    {
        using var s = new Sandbox();
        using var data = new Sandbox();
        string file = s.File(@"the app\app.exe", 5_000), own = Path.Join(s.Path, "the app");
        using var library = Open(s, data, own);
        foreach (var key in new[] { own, file })
        {
            var r = await library.Recycle([key], confirmed: true, makeRoom: true, 0);
            Assert.Equal("Refused", r.Outcome);
            Assert.Empty(r.Gone);
        }
        Assert.True(File.Exists(file));
        Assert.Equal("no", library.Describe(own).Guard);
    }

    [Fact]
    public async Task One_of_the_identical_files_always_stays()
    {
        using var s = new Sandbox();
        using var data = new Sandbox();
        string a = s.File("a.bin", 1_500_000, 5), b = s.File("b.bin", 1_500_000, 5), c = s.File("c.bin", 1_500_000, 5);
        string e = s.File("e.bin", 1_400_000, 6), f = s.File("f.bin", 1_400_000, 6);
        new DuplicateSet { Checked = true, Groups = [new DuplicateGroup("x", 1_500_000, 1_500_000, a, [b, c]), new DuplicateGroup("y", 1_400_000, 1_400_000, e, [f])] }.Save(Path.Join(data.Path, "duplicates.json"));
        using var library = Open(s, data);
        Assert.Equal(3, library.Open(Root(s), "dup").Bundles[0].Count);

        var all = await library.RecycleCopies([a, b, c], false, 0);
        Assert.Empty(all.Gone);
        Assert.Equal("At least one copy has to stay.", all.Text);

        // one of them is no longer the same, though it is as long as it was
        var changed = File.ReadAllBytes(c);
        changed[700_000] = 9;
        var when = File.GetLastWriteTimeUtc(c);
        File.WriteAllBytes(c, changed);
        File.SetLastWriteTimeUtc(c, when);
        var two = await library.RecycleCopies([b, c], false, 0);
        Assert.Equal([b], two.Gone);
        Assert.True(File.Exists(a) && File.Exists(c));
        Assert.Equal(1, library.PutBack([b]));

        // the same holds for deleting without the bin
        Assert.Empty((await library.DeleteForGood([], [e, f], 0)).Gone);
        Assert.Empty((await library.DeleteForGood([], [c], 0)).Gone);
        Assert.Equal([f], (await library.DeleteForGood([], [f], 0)).Gone);
        Assert.True(File.Exists(a) && File.Exists(c) && File.Exists(e) && !File.Exists(f));
    }

    [Fact]
    public async Task A_suggestion_that_is_gone_deletes_nothing()
    {
        using var s = new Sandbox();
        using var data = new Sandbox();
        s.File("a.bin", 1000);
        using var library = Open(s, data);
        await Assert.ThrowsAsync<InvalidOperationException>(() => library.Recycle(["~old:1"], true, false, 0));
    }

    [Fact]
    public void Only_shows_pictures_of_files_it_knows()
    {
        using var s = new Sandbox();
        using var data = new Sandbox();
        string known = s.File("a.png", 1000);
        using var library = Open(s, data);
        string later = s.File("b.png", 1000);
        Assert.True(library.MayShow(known, out _));
        Assert.False(library.MayShow(later, out _));
        Assert.False(library.MayShow(s.Path, out _));
        Assert.False(library.MayShow(@"..\a.png", out _));
        Assert.False(library.MayShow(@"\\server\share\a.png", out _));
        Assert.False(library.MayShow(Path.Join(s.Path, @"..\" + Path.GetFileName(s.Path) + @"\b.png"), out _));
    }

    [Fact]
    public void Lists_a_folder_a_stretch_at_a_time()
    {
        using var s = new Sandbox();
        using var data = new Sandbox();
        for (int i = 0; i < 30; i++) s.File($"n{i:00}.txt", 1000 + i * 5000);
        using var library = Open(s, data);
        var up = library.List(s.Path, "size", false, 0, 10, null);
        Assert.Equal((30, 10), (up.Count, up.Rows.Count));
        Assert.Equal("n29.txt", library.List(s.Path, "size", true, 0, 1, null).Rows[0].Name);
        Assert.Equal("n12.txt", library.List(s.Path, "name", false, 12, 1, null).Rows[0].Name);
        Assert.Equal(["n10.txt", "n11.txt"], library.List(s.Path, "name", false, 0, 2, "n1").Rows.Select(r => r.Name));
        // a folder that has gone shows the nearest one that has not
        Assert.Equal(s.Path, library.List(Path.Join(s.Path, "n00.txt"), "size", true, 0, 5, null).Path);
    }

    [Fact]
    public async Task What_is_kept_needs_a_yes()
    {
        using var s = new Sandbox();
        using var data = new Sandbox();
        string a = s.File(@"mine\a.bin", 1_000_000), b = s.File("b.bin", 1_000_000), folder = Path.Join(s.Path, "mine");
        using (var library = Open(s, data))
        {
            Assert.Null(library.Describe(a).World.Kept);
            library.Keep([a], true);
            Assert.Equal(("yes", "holds", null), (library.Describe(a).World.Kept, library.Describe(folder).World.Kept, library.Describe(b).World.Kept));
            Assert.Equal("keep", library.Describe(a).Verdict!.Level);
            foreach (var key in new[] { a, folder })
            {
                var no = await library.Recycle([b, key], confirmed: false, makeRoom: false, 0);
                Assert.Equal(("Refused", 0), (no.Outcome, no.Gone.Count));
            }
            Assert.True(File.Exists(a) && File.Exists(b));
            // the folder covers what is in it, so only the folder stays on the list
            library.Keep([folder], true);
            library.Keep([a], true);
            Assert.Equal([folder], library.Settings.Keep);
        }
        using var again = new Library(data.Path, null, null);
        Assert.Equal("yes", again.Describe(a).World.Kept);
        again.Keep([folder], false);
        Assert.Null(again.Describe(a).World.Kept);
        var gone = await again.Recycle([a], confirmed: false, makeRoom: false, 0);
        Assert.Equal("Done", gone.Outcome);
        Assert.Equal(1, again.PutBack([a]));
    }

    [Fact]
    public async Task Several_go_together_and_come_back_together()
    {
        using var s = new Sandbox();
        using var data = new Sandbox();
        string[] all = [s.File("one.bin", 900_000), s.File("two.bin", 800_000), s.File(@"three\3.bin", 700_000)];
        string[] keys = [all[0], all[1], Path.Join(s.Path, "three")];
        using var library = Open(s, data);
        var r = await library.Recycle(keys, confirmed: false, makeRoom: false, 0);
        Assert.Equal(("Done", 3), (r.Outcome, r.Gone.Count));
        Assert.DoesNotContain(all, File.Exists);
        Assert.Equal(3, library.PutBack([.. r.Gone]));
        Assert.All(all, f => Assert.True(File.Exists(f)));
    }

    /* ---------- the scanner, as a process of its own ---------- */

    static string App()
    {
        var here = new DirectoryInfo(AppContext.BaseDirectory);
        string built = here.Parent!.Name;
        return Path.GetFullPath(Path.Join(here.FullName, @"..\..\..\..\..\src\EventHorizon\bin", built, @"net10.0-windows\win-x64\EventHorizon.exe"));
    }

    [Fact]
    public async Task Scans_in_a_process_of_its_own()
    {
        using var s = new Sandbox();
        using var data = new Sandbox();
        s.File("first.bin", 2_000_000);
        new Settings { Skip = AllBut(s), FindDuplicates = false }.Save(Path.Join(data.Path, "settings.json"));
        using var library = new Library(data.Path, null, new ScanClient(App()));
        var told = new List<string>();
        library.Told += (name, _) => { lock (told) told.Add(name); };
        Assert.Empty(library.Open(Root(s), "overview").Worlds);
        await library.Scan(Root(s));
        Assert.Equal(["first.bin"], Names(library.Open(Root(s), "overview", folder: s.Path)));
        Assert.Equal(("scan", "scanned"), (told[0], told[^1]));

        s.File("second.bin", 1_000_000);
        await library.Scan(Root(s));
        Assert.Equal(["first.bin", "second.bin"], Names(library.Open(Root(s), "overview", folder: s.Path)));
    }

    [Fact]
    public void Finds_a_folder_by_its_name_even_when_the_name_says_more()
    {
        using var s = new Sandbox();
        using var data = new Sandbox();
        s.File(@"zqx lake photos\a.txt", 5000);
        s.File(@"zqx dune over 9 KB\b.txt", 5000);
        s.File(@"else\zqx dune.jpg", 20000);
        ScanInto(s, data);
        using var library = new Library(data.Path, null, null);
        // there are no pictures of it, but there is a folder with that name
        var a = library.Search("zqx lake photos", [], 9);
        Assert.Equal((1, "zqx lake photos", 0), ((int)a.Count, a.Hits[0].Name, a.Chips.Count));
        // both: the folder with exactly that name comes first
        a = library.Search("zqx dune over 9 KB", [], 9);
        Assert.Equal((2, "zqx dune over 9 KB", "zqx dune.jpg", 1), ((int)a.Count, a.Hits[0].Name, a.Hits[1].Name, a.Chips.Count));
        Assert.Equal(0, library.Search("zqx nothing photos", [], 9).Count);
    }

    [Fact]
    public async Task Knows_what_grew_since_the_scan_before()
    {
        using var s = new Sandbox();
        using var data = new Sandbox();
        s.Room(@"films\old.mp4", 30 << 20);
        string left = s.Room(@"work\old.bin", 40 << 20);
        new Settings { Skip = AllBut(s), FindDuplicates = false }.Save(Path.Join(data.Path, "settings.json"));
        // as the first version left it: a scan, and no history
        ScanInto(s, data);
        using var library = new Library(data.Path, null, new ScanClient(App()));
        Assert.Null(library.Open(Root(s), "grew").Difference);
        Assert.Equal(0, library.Facts(Root(s)).Grew);
        await Task.Delay(1600, TestContext.Current.CancellationToken);
        s.Room(@"films\new.mp4", 90 << 20);
        File.Delete(left);
        await library.Scan(Root(s));
        var v = library.Open(Root(s), "grew");
        // the sandbox is in the Temp folder, which is one thing: 90 MB came and 40 MB went
        // other programs use it at the same time, so it is not exact
        Assert.Equal(KnownPlaces.Read().Temp, v.Rows[0].Key);
        Assert.InRange(v.Rows[0].By ?? 0, 40L << 20, 60L << 20);
        Assert.Equal(v.Rows[0].Key, v.Worlds[0].Key);
        Assert.Empty(v.Difference!.Shrank);
        Assert.Single(v.Difference.Others);
        Assert.InRange(v.Difference.Net, 40L << 20, 60L << 20);
        Assert.Equal(v.Difference.Net, library.Facts(Root(s)).Grew);
    }

    [Fact]
    public async Task A_cancelled_scan_changes_nothing()
    {
        using var s = new Sandbox();
        using var data = new Sandbox();
        string file = IndexOf(s, data);
        using var stop = new CancellationTokenSource();
        await stop.CancelAsync();
        // a real drive, so there is something to interrupt
        var watch = Stopwatch.StartNew();
        var end = await new ScanClient(App()).Run("--scan", new ScanOrder(Root(s), file, [], Live: false, KeepPartial: false), _ => { }, stop.Token);
        Assert.Equal("cancelled", end.T);
        Assert.False(File.Exists(file));
        Assert.True(watch.ElapsedMilliseconds < 5000, $"took {watch.ElapsedMilliseconds} ms to stop");
    }

    [Fact]
    public async Task A_scanner_that_fails_says_so()
    {
        using var data = new Sandbox();
        foreach (var (order, says) in new (object, string)[] { (new { nonsense = 1 }, "The scanner was not told what to scan."), (new ScanOrder(@"B:\", Path.Join(data.Path, "b.ehx"), [], false, false), "B: is not there.") })
        {
            var end = await new ScanClient(App()).Run("--scan", order, _ => { }, default);
            Assert.Equal(("failed", says), (end.T, end.Text));
        }
        Assert.Empty(Directory.EnumerateFiles(data.Path));
    }

    /* ---------- removing programs ---------- */

    static Place Program(string? remove, PlaceKind kind = PlaceKind.App) => new(@"C:\Somewhere", "Something", kind, "Windows", remove);

    [Fact]
    public void Starts_the_right_uninstaller()
    {
        string system = Environment.SystemDirectory, msi = Path.Join(system, "msiexec.exe"), real = Path.Join(system, "notepad.exe");
        const string id = "{12345678-90AB-CDEF-1234-567890ABCDEF}";
        // many programs register the command that changes them. /I would open that instead of removing anything
        Assert.Equal((msi, "/X" + id), Uninstaller.Start(Program($"MsiExec.exe /I{id}")));
        Assert.Equal((msi, "/X" + id), Uninstaller.Start(Program($"\"{msi}\" /X {id}")));
        Assert.Equal(("steam://uninstall/440", ""), Uninstaller.Start(Program("steam://uninstall/440", PlaceKind.Game)));
        Assert.Equal((real, "/S --all"), Uninstaller.Start(Program($"\"{real}\" /S --all")));
        Assert.Equal((real, "/S"), Uninstaller.Start(Program($"{real} /S")));
        Assert.Equal(real, Uninstaller.Start(Program(@"%SystemRoot%\System32\notepad.exe")).File, ignoreCase: true);
        // when what is registered makes no sense, Windows Settings knows better
        foreach (var odd in new[] { null, "", @"""C:\gone\uninstall.exe"" /S", "file:///C:/evil.exe", "http://example.com/x" }) Assert.Equal((Uninstaller.Settings, ""), Uninstaller.Start(Program(odd)));
        Assert.Equal((Uninstaller.Settings, ""), Uninstaller.Start(Program(real, PlaceKind.StoreApp)));
        Assert.Equal(("shop", "settings", "own"), (Uninstaller.KindOf(Program("steam://uninstall/440")), Uninstaller.KindOf(Program(null)), Uninstaller.KindOf(Program($"\"{real}\""))));
    }

    [Fact]
    public void Settings_survive_and_a_broken_file_does_not_stop_the_app()
    {
        using var data = new Sandbox();
        string file = Path.Join(data.Path, "settings.json");
        Assert.Equal((true, false, true), (Settings.Load(file).Motion, Settings.Load(file).Dim, Settings.Load(file).ShowHidden));
        new Settings { Motion = false, Dim = true, Skip = [@"D:\x"], Drive = @"D:\", Window = new(1, 2, 800, 600, true) }.Save(file);
        var back = Settings.Load(file);
        Assert.Equal((false, true, @"D:\", @"D:\x", new WindowPlace(1, 2, 800, 600, true)), (back.Motion, back.Dim, back.Drive, back.Skip.Single(), back.Window));
        File.WriteAllText(file, "{ this is not");
        Assert.True(Settings.Load(file).Motion);
    }
}
