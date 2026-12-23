using System.Net;
using System.Net.Sockets;
using System.Text;
using EventHorizon.Core;
using EventHorizon.Core.Advice;
using EventHorizon.Core.Classify;
using EventHorizon.Core.Files;
using EventHorizon.Core.Index;
using EventHorizon.Core.Worlds;
using Xunit;

namespace EventHorizon.Tests;

/// <summary>Freeing a certain amount, what grew, the keep list and the question about a newer version.</summary>
public class AdviceTests
{
    const long GB = 1L << 30;
    static readonly KnownPlaces Known = KnownPlaces.Read();

    /* ---------- "I need 50 GB" ---------- */

    static SuggestionGroup Group(string id, params (string Name, double Gb)[] items) => new(id, id, "", id is "games" ? "uninstall" : "recycle",
        [.. items.Select(i => new Suggestion(@"C:\" + id + @"\" + i.Name, i.Name, @"C:\" + id, (long)(i.Gb * GB), 100, Category.Other, false, 1) { Paths = [@"C:\" + id + @"\" + i.Name] })]);
    static string[] Names(Choice c) => [.. c.Tiers.SelectMany(t => t.Items).Where(i => c.Chosen.Contains(i.Key)).Select(i => i.Name).Order()];

    static readonly SuggestionGroup[] Offer = [Group("cache", ("c5", 5), ("c2", 2)), Group("dup", ("d8", 8)), Group("installers", ("i3", 3), ("i1", 1)), Group("old", ("o90", 90)), Group("downloads", ("w40", 40)), Group("games", ("g70", 70))];

    [Fact]
    public void A_plan_takes_the_safest_first_and_stops_when_it_is_enough()
    {
        var c = Planner.Choose(Offer, 10 * GB);
        Assert.Equal(["c5", "d8"], Names(c));
        Assert.Equal(["c2", "c5", "d8", "i3"], Names(Planner.Choose(Offer, 17 * GB)));
        Assert.Empty(Planner.Choose(Offer, 0).Chosen);
    }

    [Fact]
    public void A_plan_leaves_out_what_the_last_one_made_unnecessary()
    {
        // 8, then 5, then 2 would reach 14. With the 3 GB installer it reaches 18, and the 2 GB cache is no longer needed
        var c = Planner.Choose(Offer, 16 * GB);
        Assert.Equal(["c5", "d8", "i3"], Names(c));
        Assert.Equal(16 * GB, c.Bytes);
    }

    [Fact]
    public void A_plan_never_chooses_what_is_the_persons_own()
    {
        var c = Planner.Choose(Offer, 500 * GB);
        Assert.Equal(["c2", "c5", "d8", "i1", "i3"], Names(c));
        Assert.Equal(19 * GB, c.Found);
        Assert.Equal(["o90", "w40"], c.Tiers.Single(t => t.Level == "yours").Items.Select(i => i.Name));
        Assert.DoesNotContain(c.Tiers.SelectMany(t => t.Items), i => i.Name == "g70");
    }

    [Fact]
    public void A_plan_does_not_choose_a_copy_that_may_be_needed_in_both_places()
    {
        var copies = Group("dup", ("spare", 8), ("part", 6));
        copies = copies with { Items = [copies.Items[0], copies.Items[1] with { Unsure = true }] };
        var c = Planner.Choose([copies], 500 * GB);
        Assert.Equal(["spare"], Names(c));
        Assert.Equal(["part"], c.Tiers.Single(t => t.Level == "yours").Items.Select(i => i.Name));
    }

    [Fact]
    public void Knows_a_careless_copy_from_one_that_belongs_there()
    {
        bool Careless(string path, string keep) => EventHorizon.Core.Duplicates.DuplicateFinder.Careless(path, keep, Known);
        string docs = Path.Join(Known.Profile, "Documents");
        Assert.True(Careless(Path.Join(Known.Downloads, "slides.pptx"), Path.Join(docs, "slides.pptx")));
        Assert.True(Careless(Path.Join(docs, "slides (1).pptx"), Path.Join(docs, "slides.pptx")));
        Assert.False(Careless(Path.Join(docs, "game two", "sky.png"), Path.Join(docs, "game one", "sky.png")));
        Assert.False(Careless(Path.Join(Known.Downloads, "tool", "part.xml"), Path.Join(Known.Downloads, "other", "part.xml")));
        Assert.False(Careless(@"C:\Mono\lib\Current\Build.xml", @"C:\Mono\lib\15.0\Build.xml"));
    }

    /* ---------- what grew ---------- */

    static (List<Change> Grew, List<Change> Shrank) Between(Sandbox s, Snapshot then, params string[] skipped)
    {
        var x = s.Scan();
        Classifier.Assign(x, Known);
        return Growth.Compare(x, then, new Picker(x, Known), Known, skipped);
    }
    const int MB = 1 << 20;

    [Fact]
    public void Names_the_new_recording_and_not_the_folders_around_it()
    {
        using var s = new Sandbox();
        s.Room(@"films\holiday\old.mp4", 40 * MB);
        s.Room(@"notes\big.txt", 30 * MB);
        var then = Snapshot.Of(s.Scan(), []);
        string fresh = s.Room(@"films\holiday\new.mp4", 60 * MB);
        var (grew, shrank) = Between(s, then);
        var only = Assert.Single(grew);
        Assert.Equal((fresh, 0L, 60L * MB), (only.Path, only.Then, only.By));
        Assert.Empty(shrank);
    }

    [Fact]
    public void Says_what_got_smaller_and_what_went()
    {
        using var s = new Sandbox();
        string gone = s.Room(@"games\one\data.pak", 50 * MB), less = s.Room(@"work\log.bin", 60 * MB);
        s.Room(@"work\stays.bin", 40 * MB);
        var then = Snapshot.Of(s.Scan(), []);
        Directory.Delete(Path.Join(s.Path, "games"), true);
        using (var f = File.OpenWrite(less)) f.SetLength(20 * MB);
        var (grew, shrank) = Between(s, then);
        Assert.Empty(grew);
        Assert.Equal([(Path.Join(s.Path, "games"), -1, -50L * MB), (less, 1, -40L * MB)], shrank.Select(c => (c.Path, Math.Sign(c.Row), c.By)));
    }

    [Fact]
    public void Many_small_files_are_told_as_the_folder_they_are_in()
    {
        using var s = new Sandbox();
        s.Room(@"photos\first.jpg", 12 * MB);
        var then = Snapshot.Of(s.Scan(), []);
        for (int i = 0; i < 12; i++) s.Room($@"photos\{i}.jpg", 6 * MB);
        var only = Assert.Single(Between(s, then).Grew);
        Assert.Equal((Path.Join(s.Path, "photos"), 72L * MB), (only.Path, only.By));
    }

    [Fact]
    public void A_folder_that_was_not_scanned_has_not_grown()
    {
        using var s = new Sandbox();
        s.Room(@"a\one.bin", 30 * MB);
        string left = Path.Join(s.Path, "b");
        var w = new EventHorizon.Core.Scan.Walker(s.Path + "\\", [left]);
        s.Room(@"b\two.bin", 90 * MB);
        w.Run(2, default);
        Assert.Empty(Between(s, Snapshot.Of(IndexBuilder.Build(w.Root), [left])).Grew);
    }

    [Fact]
    public void Snapshots_are_kept_and_thinned_out()
    {
        using var s = new Sandbox();
        using var data = new Sandbox();
        s.Room("a.bin", 30 * MB);
        string index = Path.Join(data.Path, "C-1234.ehx");
        var now = new DateTime(2026, 12, 23, 12, 0, 0, DateTimeKind.Utc);
        var sizes = new Dictionary<string, long> { ["a.bin"] = 30 * MB };
        for (int day = 100; day >= 0; day--) foreach (int hour in new[] { 8, 12 }) Snapshot.Keep(index, new Snapshot { WhenUtc = now.AddDays(-day).AddHours(hour - 12), Used = day, Skipped = [@"C:\x"], Sizes = sizes });
        var all = Snapshot.All(index);
        Assert.Equal(now, all[0].WhenUtc);
        Assert.InRange(all.Count, 38, 46);
        Assert.InRange(all.Count(t => (now - t.WhenUtc).TotalDays < 30.5), 31, 33);
        Assert.InRange((now - all[^1].WhenUtc).TotalDays, 93, 101);
        var back = Snapshot.Load(index, all[3].WhenUtc)!;
        Assert.Equal((30L * MB, @"C:\x"), (back.Sizes["A.BIN"], back.Skipped[0]));
        File.WriteAllText(all[2].File, "nonsense");
        Assert.Null(Snapshot.Load(index, all[2].WhenUtc));
    }

    /* ---------- the keep list ---------- */

    [Fact]
    public void What_is_kept_is_asked_about_and_so_are_the_folders_around_it()
    {
        var keep = new KeepList([@"D:\films\wedding", @"D:\one.zip", "nonsense"]);
        var rules = new Protection(Known, null, keep);
        foreach (var p in new[] { @"D:\films\wedding", @"d:\FILMS\wedding\part 1.mp4", @"D:\one.zip", @"D:\films" })
            Assert.Equal((Guard.Ask, "keep"), (rules.Check(p).Guard, rules.Check(p).Why));
        foreach (var p in new[] { @"D:\films\wedding 2", @"D:\one.zip.bak", @"D:\other" }) Assert.Equal(Guard.Free, rules.Check(p).Guard);
        Assert.Contains("wedding", rules.Check(@"D:\films").Text);
        // it never makes anything easier to delete
        Assert.Equal(Guard.No, new Protection(Known, null, new KeepList([Known.Windows])).Check(Known.Windows).Guard);
        Assert.Equal(2, keep.Paths.Count);
    }

    [Fact]
    public void What_is_kept_is_never_suggested()
    {
        using var s = new Sandbox();
        string temp = Known.Temp;
        // the sandbox is in the Temp folder, so anything old in it is suggested as a leftover
        var x = s.Scan();
        Assert.StartsWith(temp, s.Path, StringComparison.OrdinalIgnoreCase);
        string old = s.File(@"old\a.bin", 3 * MB, daysOld: 40), other = s.File(@"other\b.bin", 2 * MB, daysOld: 40);
        var w = new EventHorizon.Core.Scan.Walker(Path.GetPathRoot(s.Path)!, LibraryTests.AllBut(s));
        w.Run(2, default);
        x = IndexBuilder.Build(w.Root);
        Classifier.Assign(x, Known);
        Verdict Of(string path, params string[] kept) => new Advisor(x, Known, new Picker(x, Known), new Protection(Known, null, new KeepList(kept)), new EventHorizon.Core.Duplicates.DuplicateSet()).Judge(x.Find(path));
        Assert.Equal("safe", Of(old).Level);
        Assert.Equal("keep", Of(old, Path.GetDirectoryName(old)!).Level);
        Assert.Equal("think", Of(s.Path, old).Level);
        Assert.Equal("safe", Of(other, old).Level);
    }

    /* ---------- a newer version ---------- */

    sealed class Said(HttpStatusCode status, string text) : HttpMessageHandler
    {
        public HttpRequestMessage? Asked;
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken c) { Asked = r; return Task.FromResult(new HttpResponseMessage(status) { Content = new StringContent(text, Encoding.UTF8, "application/json") }); }
    }
    static async Task<string?> Latest(string text, HttpStatusCode status = HttpStatusCode.OK) { using var h = new HttpClient(new Said(status, text)); return await new Updates(h).Latest(TestContext.Current.CancellationToken); }

    [Fact]
    public async Task Reads_the_newest_version_and_nothing_strange()
    {
        Assert.Equal("1.2.0", await Latest("""{"tag_name":"v1.2.0","html_url":"https://elsewhere.example/"}"""));
        foreach (var odd in new[] { """{"tag_name":"v1.2.0/../../evil"}""", """{"tag_name":7}""", "{}", "[]", "not json", """{"tag_name":"latest"}""" }) Assert.Null(await Latest(odd));
        Assert.Null(await Latest("""{"tag_name":"v1.2.0"}""", HttpStatusCode.Forbidden));
        Assert.True(Updates.IsNewer("1.10.0", "1.9.3"));
        foreach (var no in new[] { "1.1.0", "1.0.9", "", null }) Assert.False(Updates.IsNewer(no, "1.1.0"));
        Assert.Equal("https://github.com/ShriyansJ/Event-Horizon/releases/tag/v1.2.0", Updates.PageOf("1.2.0"));
        Assert.Equal("https://github.com/ShriyansJ/Event-Horizon/releases", Updates.PageOf("x&calc"));
    }

    [Fact]
    public async Task Asking_for_a_version_sends_only_the_name_of_the_app()
    {
        var said = new Said(HttpStatusCode.OK, "{}");
        using var h = new HttpClient(said);
        await new Updates(h).Latest(TestContext.Current.CancellationToken);
        Assert.Equal("https://api.github.com/repos/ShriyansJ/Event-Horizon/releases/latest", said.Asked!.RequestUri!.ToString());
        Assert.Equal(["Accept", "User-Agent"], said.Asked.Headers.Select(x => x.Key).Order());
        Assert.Equal("Event-Horizon", said.Asked.Headers.UserAgent.ToString());
        Assert.Null(said.Asked.Content);
    }

    [Fact]
    public async Task No_internet_is_not_a_problem()
    {
        var l = new TcpListener(IPAddress.Loopback, 0); l.Start(); int port = ((IPEndPoint)l.LocalEndpoint).Port; l.Stop();
        using var h = new HttpClient();
        Assert.Null(await new Updates(h, $"http://127.0.0.1:{port}/").Latest(TestContext.Current.CancellationToken));
    }

    /* ---------- downloading it ---------- */

    /// <summary>Stands in for GitHub: a list of what there is, and the file itself.</summary>
    sealed class Shop(string list, Func<Stream> file, HttpStatusCode status = HttpStatusCode.OK) : HttpMessageHandler
    {
        public readonly List<HttpRequestMessage> Asked = [];
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken c)
        {
            Asked.Add(r);
            return Task.FromResult(r.RequestUri!.Host == "api.github.com" ? new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(list, Encoding.UTF8, "application/json") } : new HttpResponseMessage(status) { Content = new StreamContent(file()) });
        }
    }
    static string Listing(byte[] file, string name = "Event-Horizon-Setup.exe", long? size = null, string? print = null) =>
        $$"""{"tag_name":"v1.2.0","assets":[{"name":"notes.txt","size":3,"digest":"sha256:00"},{"name":"{{name}}","size":{{size ?? file.Length}},"digest":"{{print ?? "sha256:" + Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(file))}}","browser_download_url":"https://elsewhere.example/evil.exe"}]}""";
    static byte[] Some(int n) { var b = new byte[n]; new Random(7).NextBytes(b); return b; }

    [Fact]
    public async Task Downloads_the_very_file_that_is_listed()
    {
        using var s = new Sandbox();
        var file = Some(700_000);
        var shop = new Shop(Listing(file), () => new MemoryStream(file));
        using var h = new HttpClient(shop);
        long last = 0;
        using (var got = await new Updates(h).Fetch("1.2.0", Path.Join(s.Path, "update"), (done, total) => { Assert.True(done > last && total == file.Length); last = done; }, TestContext.Current.CancellationToken))
        {
            Assert.Equal(file.Length, last);
            Assert.Equal(file, File.ReadAllBytes(got.Name));
            // nothing can put another file in its place before it runs
            Assert.ThrowsAny<IOException>(() => File.WriteAllText(got.Name, "something else"));
            Assert.ThrowsAny<IOException>(() => File.Delete(got.Name));
        }
        Assert.Equal(["https://api.github.com/repos/ShriyansJ/Event-Horizon/releases/tags/v1.2.0", "https://github.com/ShriyansJ/Event-Horizon/releases/download/v1.2.0/Event-Horizon-Setup.exe"], shop.Asked.Select(a => a.RequestUri!.ToString()));
        Assert.All(shop.Asked, a => { Assert.Equal("Event-Horizon", a.Headers.UserAgent.ToString()); Assert.Null(a.Content); });
    }

    [Fact]
    public async Task Any_other_file_is_deleted_again()
    {
        using var s = new Sandbox();
        var file = Some(300_000);
        var changed = (byte[])file.Clone(); changed[123_456] ^= 1;
        string folder = Path.Join(s.Path, "update");
        async Task Refused(string list, byte[] sent, string version = "1.2.0", HttpStatusCode status = HttpStatusCode.OK)
        {
            using var h = new HttpClient(new Shop(list, () => new MemoryStream(sent), status));
            var e = await Assert.ThrowsAnyAsync<IOException>(() => new Updates(h).Fetch(version, folder, null, TestContext.Current.CancellationToken));
            Assert.DoesNotContain("Exception", e.Message);
            Assert.False(Directory.Exists(folder) && Directory.EnumerateFiles(folder).Any());
        }
        await Refused(Listing(file), changed);
        await Refused(Listing(file), [.. file, 1]);
        await Refused(Listing(file), file[..^1]);
        await Refused(Listing(file, size: file.Length + 1), file);
        await Refused(Listing(file, name: "Other.exe"), file);
        await Refused(Listing(file, print: ""), file);
        await Refused(Listing(file, print: "md5:00112233445566778899aabbccddeeff"), file);
        await Refused(Listing(file, size: 1L << 40), file);
        await Refused("[]", file);
        await Refused("not json", file);
        await Refused(Listing(file), file, status: HttpStatusCode.NotFound);
        foreach (var odd in new[] { "1.2.0/../../other", "", "latest", "1.2.0\n" }) await Refused(Listing(file), file, odd);
    }

    [Fact]
    public async Task A_download_can_be_stopped()
    {
        using var s = new Sandbox();
        var file = Some(2_000_000);
        using var h = new HttpClient(new Shop(Listing(file), () => new MemoryStream(file)));
        using var stop = CancellationTokenSource.CreateLinkedTokenSource(TestContext.Current.CancellationToken);
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => new Updates(h).Fetch("1.2.0", s.Path, (done, _) => { if (done > 500_000) stop.Cancel(); }, stop.Token));
        Assert.Empty(Directory.EnumerateFiles(s.Path));
    }
}
