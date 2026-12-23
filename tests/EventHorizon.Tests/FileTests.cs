using EventHorizon.Core.Classify;
using EventHorizon.Core.Duplicates;
using EventHorizon.Core.Files;
using EventHorizon.Core.Index;
using Xunit;

namespace EventHorizon.Tests;

/// <summary>These really delete and restore, but only files the tests made themselves.</summary>
public class FileTests
{
    static readonly KnownPlaces Known = KnownPlaces.Read();
    static readonly Protection Rules = new(Known, AppContext.BaseDirectory.TrimEnd('\\'));

    static Target At(string p) => new(p, new FileInfo(p).Length, Stamp.From(File.GetLastWriteTimeUtc(p)));
    static Deleted? InBin(string path) => RecycleBin.List(Path.GetPathRoot(path)!).Where(d => d.Path.Equals(path, StringComparison.OrdinalIgnoreCase)).MaxBy(d => d.WhenUtc);

    [Fact]
    public async Task Recycles_and_puts_back()
    {
        using var s = new Sandbox();
        using var actions = new FileActions(Rules);
        string file = s.File("keep me.txt", 12_345, fill: 7);
        string folder = Path.Join(s.Path, "a folder");
        s.File(@"a folder\inside.txt", 2_000);

        var r = await actions.Recycle([At(file), new Target(folder)], 14_345, confirmed: true, makeRoom: false, 0);
        Assert.Equal((Outcome.Done, 2), (r.Outcome, r.Gone.Count));
        Assert.False(File.Exists(file) || Directory.Exists(folder));

        var one = InBin(file);
        var two = InBin(folder);
        Assert.NotNull(one);
        Assert.NotNull(two);
        Assert.Equal(12_345, one.Bytes);
        Assert.True(two.Folder);
        Assert.Equal(file, RecycleBin.Restore(one.Id));
        Assert.Equal(folder, RecycleBin.Restore(two.Id));
        Assert.Equal(12_345, new FileInfo(file).Length);
        Assert.Equal(7, File.ReadAllBytes(file)[100]);
        Assert.True(File.Exists(Path.Join(folder, "inside.txt")));
        Assert.Null(InBin(file));
    }

    [Fact]
    public async Task Restoring_never_writes_over_a_newer_file()
    {
        using var s = new Sandbox();
        using var actions = new FileActions(Rules);
        string file = s.File("report.txt", 100, fill: 1);
        await actions.Recycle([At(file)], 100, true, false, 0);
        s.File("report.txt", 200, fill: 2);
        string back = RecycleBin.Restore(InBin(file)!.Id);
        Assert.Equal(Path.Join(s.Path, "report (restored).txt"), back);
        Assert.Equal(200, new FileInfo(file).Length);
        Assert.Equal(100, new FileInfo(back).Length);
    }

    [Fact]
    public async Task Does_nothing_when_a_file_changed_since_the_scan()
    {
        using var s = new Sandbox();
        using var actions = new FileActions(Rules);
        string file = s.File("work.txt", 1_000);
        var seen = At(file);
        File.AppendAllText(file, "more");
        var r = await actions.Recycle([seen], 1_000, true, false, 0);
        Assert.Equal(Outcome.Changed, r.Outcome);
        Assert.True(File.Exists(file));
    }

    [Fact]
    public async Task Says_when_a_file_is_in_use_and_leaves_it()
    {
        using var s = new Sandbox();
        using var actions = new FileActions(Rules);
        string file = s.File("open.txt", 1_000);
        using (new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.None))
        {
            var r = await actions.Recycle([At(file)], 1_000, true, false, 0);
            Assert.True(r.Outcome is Outcome.InUse or Outcome.Failed or Outcome.Denied, r.Outcome.ToString());
            Assert.NotEmpty(r.Text);
        }
        Assert.True(File.Exists(file));
    }

    [Fact]
    public async Task Stops_when_something_would_not_fit_in_the_bin()
    {
        using var s = new Sandbox();
        using var actions = new FileActions(Rules);
        string file = s.File("huge.txt", 1_000);
        var r = await actions.Recycle([At(file)], 1L << 50, true, false, 0);
        Assert.Equal(Outcome.TooBig, r.Outcome);
        Assert.True(File.Exists(file));
    }

    [Fact]
    public async Task Missing_files_are_reported()
    {
        using var s = new Sandbox();
        using var actions = new FileActions(Rules);
        Assert.Equal(Outcome.Missing, (await actions.Recycle([new Target(Path.Join(s.Path, "nope.txt"), 5)], 5, true, false, 0)).Outcome);
    }

    [Fact]
    public async Task A_duplicate_is_only_deleted_while_it_is_still_identical()
    {
        using var s = new Sandbox();
        using var actions = new FileActions(Rules);
        string keep = s.File("a.bin", 3_000_000, 5), copy = s.File("a (1).bin", 3_000_000, 5);
        using (var f = File.OpenWrite(copy)) { f.Position = 1_500_000; f.WriteByte(9); }
        Assert.Equal(Outcome.Changed, (await actions.RecycleCopy(At(copy), keep, false, 0)).Outcome);
        Assert.True(File.Exists(copy));
        using (var f = File.OpenWrite(copy)) { f.Position = 1_500_000; f.WriteByte(5); }
        Assert.Equal(Outcome.Done, (await actions.RecycleCopy(At(copy), keep, false, 0)).Outcome);
        Assert.True(File.Exists(keep));
        Assert.False(File.Exists(copy));
        File.Delete(RecycleBin.Restore(InBin(copy)!.Id));
        Assert.False(DuplicateFinder.Identical(keep, keep.ToUpperInvariant())); // a file is not its own duplicate
    }

    [Fact]
    public async Task Moves_a_file()
    {
        using var s = new Sandbox();
        using var actions = new FileActions(Rules);
        string file = s.File("from\\m.txt", 1_000), to = Path.Join(s.Path, "to");
        Directory.CreateDirectory(to);
        Assert.Equal(Outcome.Done, (await actions.Move([At(file)], to, 0)).Outcome);
        Assert.True(File.Exists(Path.Join(to, "m.txt")));
        string dir = Path.Join(s.Path, "from");
        Assert.Equal(Outcome.Refused, (await actions.Move([new Target(dir)], Path.Join(dir), 0)).Outcome);
    }

    [Theory]
    [InlineData(@"C:\not in the bin.txt")]
    [InlineData(@"C:\Windows\$Itest.txt")]
    [InlineData(@"C:\$Recycle.Bin\S-1-5-18\$Itest.txt")]
    public void Only_restores_from_your_own_bin(string id) => Assert.ThrowsAny<Exception>(() => RecycleBin.Restore(id));

    public static TheoryData<string> Never() =>
    [
        @"C:\", @"C:", @"C:\Windows", @"C:\Windows\System32\kernel32.dll", @"c:\WINDOWS\explorer.exe", @"C:\Program Files", @"C:\Program Files\Common Files\x.dll", @"C:\Program Files (x86)\Steam", @"C:\Users",
        @"C:\pagefile.sys", @"C:\hiberfil.sys", @"C:\$Recycle.Bin", @"C:\System Volume Information", @"C:\ProgramData", @"C:\Recovery", @"C:\Windows\..\Windows\System32", @"\\server\share\file.txt", @"relative\path.txt", @"C:\Users\Public\Documents",
        Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
        Path.Join(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "AppData"), Path.Join(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads"), Path.Join(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Temp"),
    ];

    [Theory, MemberData(nameof(Never))]
    public async Task Refuses_what_the_pc_needs(string path)
    {
        Assert.Equal(Guard.No, Rules.Check(path).Guard);
        using var actions = new FileActions(Rules);
        // zero bytes asked for and never confirmed: the rules must stop it before anything else is looked at
        Assert.Equal(Outcome.Refused, (await actions.Recycle([new Target(path)], 0, confirmed: true, makeRoom: true, 0)).Outcome);
        Assert.Equal(Outcome.Refused, (await actions.DeleteForGood([new Target(path)], 0)).Outcome);
        Assert.Equal(Outcome.Refused, (await actions.Move([new Target(path)], Path.GetTempPath(), 0)).Outcome);
    }

    [Fact]
    public void Refuses_its_own_folder_and_every_installed_program()
    {
        Assert.Equal(Guard.No, Rules.Check(AppContext.BaseDirectory).Guard);
        foreach (var p in Known.Installed.Values) Assert.Equal(Guard.No, Rules.Check(p.Path).Guard);
    }

    [Fact]
    public void Asks_about_program_data_and_allows_your_own_files()
    {
        Assert.Equal(Guard.Ask, Rules.Check(Path.Join(Known.Roaming, "Some Program", "settings.json")).Guard);
        Assert.Equal(Guard.Free, Rules.Check(Path.Join(Known.Downloads, "movie.mp4")).Guard);
        Assert.Equal(Guard.Free, Rules.Check(Path.Join(Known.Profile, "Documents", "essay.docx")).Guard);
        Assert.Equal(Guard.Free, Rules.Check(Path.Join(Known.Temp, "left.tmp")).Guard);
    }

    [Fact]
    public void Finds_identical_files_and_only_those()
    {
        using var s = new Sandbox();
        s.File(@"x\movie.mp4", 3_000_000, 1, daysOld: 100); s.File(@"y\movie (1).mp4", 3_000_000, 1, daysOld: 200); s.File(@"z\other.mp4", 3_000_000, 2);
        string sneaky = s.File(@"z\same ends.mp4", 3_000_000, 1);
        using (var f = File.OpenWrite(sneaky)) { f.Position = 1_000_000; f.WriteByte(200); }
        s.File("tiny a", 500); s.File("tiny b", 500);
        var x = s.Scan();
        for (int i = 1; i < x.Length; i++) x.FlagsOf[i] |= NodeFlags.Personal;
        var set = DuplicateFinder.Find([x], new DuplicateSet(), null, default);
        var g = Assert.Single(set.Groups);
        Assert.EndsWith(@"x\movie.mp4", g.Keep); // the one without "(1)", though the other is older
        Assert.EndsWith(@"y\movie (1).mp4", Assert.Single(g.Extra));
        Assert.Empty(set.Without(p => p == g.Keep).Groups);
        // a second search with the notes of the first finds the same
        Assert.Single(DuplicateFinder.Find([x], set, null, default).Groups);
    }
}
