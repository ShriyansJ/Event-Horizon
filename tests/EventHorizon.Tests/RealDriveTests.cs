using EventHorizon.Core.Advice;
using EventHorizon.Core.Classify;
using EventHorizon.Core.Duplicates;
using EventHorizon.Core.Files;
using EventHorizon.Core.Index;
using EventHorizon.Core.Scan;
using EventHorizon.Core.Search;
using EventHorizon.Core.Worlds;
using Xunit;

namespace EventHorizon.Tests;

/// <summary>Reads the PC this runs on. Nothing here opens or changes a file.</summary>
public sealed class RealDrive
{
    public KnownPlaces Known { get; } = KnownPlaces.Read();
    public DriveIndex X { get; }
    public Walker W { get; }
    public Picker Picker { get; }

    public RealDrive()
    {
        W = new Walker(Path.GetPathRoot(Environment.SystemDirectory)!, null, Known.HiddenFolders());
        W.Run(8, default);
        X = IndexBuilder.Build(W.Root);
        Classifier.Assign(X, Known);
        Picker = new Picker(X, Known);
    }
}

public class RealDriveTests(RealDrive d) : IClassFixture<RealDrive>
{
    [Fact]
    public void Never_finds_more_than_the_drive_holds()
    {
        var info = new DriveInfo(d.X.Root);
        long used = info.TotalSize - info.TotalFreeSpace;
        Assert.InRange(d.X.Size(0), used / 2, used + (used / 50));
        Assert.Equal(d.X.Size(0), d.X.ByCategory.Sum());
    }

    [Fact]
    public void Planets_add_up_to_everything_scanned()
    {
        long bin = d.Picker.BinRow > 0 ? d.X.Size(d.Picker.BinRow) : 0;
        Assert.Equal(d.X.Size(0), d.Picker.Units.Sum(u => u.Bytes) + bin);
        Assert.Equal(d.Picker.Units.Count, d.Picker.Units.Select(u => u.Row).Distinct().Count());
    }

    [Fact]
    public void Suggestions_respect_the_rules_and_never_overlap()
    {
        var rules = new Protection(d.Known);
        var groups = new Advisor(d.X, d.Known, d.Picker, rules, new DuplicateSet()).Suggest([("D:\\", 1L << 40)]);
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var g in groups.Where(g => g.Act is "recycle" or "move"))
            foreach (var path in g.Items.SelectMany(i => i.Paths))
            {
                Assert.NotEqual(Guard.No, rules.Check(path).Guard);
                Assert.True(seen.Add(path), path);
            }
        foreach (var path in seen)
            for (var up = Path.GetDirectoryName(path); up is not null; up = Path.GetDirectoryName(up)) Assert.DoesNotContain(up, seen);
    }

    [Fact]
    public void Every_planet_gets_an_answer()
    {
        var advisor = new Advisor(d.X, d.Known, d.Picker, new Protection(d.Known), new DuplicateSet());
        foreach (var u in d.Picker.Units.Take(400))
        {
            var v = advisor.Judge(u.Row);
            Assert.Contains(v.Level, new[] { "safe", "likely", "think", "keep", "uninstall" });
            Assert.True(v.Text.Length is > 10 and < 200, v.Text);
            if (d.X.Path(u.Row).StartsWith(d.Known.Windows, StringComparison.OrdinalIgnoreCase)) Assert.Equal("keep", v.Level);
        }
    }

    [Fact]
    public void Searching_everything_is_quick()
    {
        var q = Query.Parse("windows exe over 1 mb");
        Searcher.Run(q, [d.X], d.Known, new DuplicateSet(), 50);
        var t = System.Diagnostics.Stopwatch.StartNew();
        var r = Searcher.Run(q, [d.X], d.Known, new DuplicateSet(), 50);
        Assert.InRange(t.ElapsedMilliseconds, 0, 600);
        Assert.NotEmpty(r.Hits);
        foreach (var h in r.Hits) Assert.True(h.Drive.Size(h.Row) >= 1 << 20);
    }
}
