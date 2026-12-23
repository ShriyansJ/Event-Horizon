using EventHorizon.Core;
using EventHorizon.Core.Classify;
using EventHorizon.Core.Index;
using EventHorizon.Core.Native;
using EventHorizon.Core.Similar;
using Xunit;

namespace EventHorizon.Tests;

/// <summary>What came with 1.2: the history, going back in time, unused programs, shots that look alike and the message about a full drive.</summary>
public class MoreTests
{
    const long GB = 1L << 30, MB = 1L << 20;
    static string Root(Sandbox s) => Path.GetPathRoot(s.Path)!;

    static DriveIndex Read(Sandbox s)
    {
        var w = new EventHorizon.Core.Scan.Walker(Root(s), LibraryTests.AllBut(s));
        w.Run(4, default);
        var x = IndexBuilder.Build(w.Root);
        Classifier.Assign(x, KnownPlaces.Read());
        return x;
    }
    static string IndexOf(Sandbox s, Sandbox data) => Path.Join(data.Path, $"{Root(s)[0]}-{ShellApi.SerialOf(Root(s)):X8}.ehx");

    /* ---------- the history ---------- */

    [Fact]
    public async Task Remembers_what_was_cleaned_up_and_only_counts_what_was_really_freed()
    {
        using var s = new Sandbox();
        using var data = new Sandbox();
        string a = s.File("one.bin", 3_000_000), b = s.File("two.bin", 2_000_000);
        IndexFile.Save(Read(s), IndexOf(s, data));
        using (var library = new Library(data.Path, null, null))
        {
            Assert.Empty(library.Cleaned().Entries);
            await library.Recycle([a], confirmed: true, makeRoom: false, 0);
            var h = library.Cleaned();
            Assert.Equal(("bin", 1, "one.bin", 0L), (h.Entries[0].How, h.Entries[0].Count, h.Entries[0].Names[0], h.Freed));
            Assert.InRange(h.Entries[0].Bytes, 3_000_000, 3_010_000);
            Assert.Equal(1, library.PutBack([a]));
            Assert.Equal("back", library.Cleaned().Entries[0].How);
            await library.DeleteForGood([b], [], 0);
            h = library.Cleaned();
            Assert.Equal(["gone", "back", "bin"], h.Entries.Select(e => e.How));
            Assert.InRange(h.Freed, 2_000_000, 2_010_000);
            Assert.Equal((h.Freed, h.Freed, 6), (h.ThisMonth, h.Best, h.Months.Count));
        }
        // it is still there after the app has been closed, and goes when that is asked
        using var again = new Library(data.Path, null, null);
        Assert.Equal(3, again.Cleaned().Entries.Count);
        Assert.Empty(again.ForgetCleaned().Entries);
        Assert.True(File.Exists(a));
    }

    [Fact]
    public async Task Moving_within_a_drive_frees_nothing()
    {
        using var s = new Sandbox();
        using var data = new Sandbox();
        string a = s.File(@"from\one.bin", 1_000_000);
        Directory.CreateDirectory(Path.Join(s.Path, "to"));
        IndexFile.Save(Read(s), IndexOf(s, data));
        using var library = new Library(data.Path, null, null);
        var r = await library.Move([a], Path.Join(s.Path, "to"), 0);
        Assert.Equal("Done", r.Outcome);
        Assert.True(File.Exists(Path.Join(s.Path, "to", "one.bin")));
        Assert.Empty(library.Cleaned().Entries);
    }

    [Fact]
    public void A_damaged_history_is_started_again()
    {
        using var data = new Sandbox();
        string file = Path.Join(data.Path, "history.json");
        File.WriteAllText(file, "[{ this is not");
        var h = new History(file);
        Assert.Empty(h.Page(DateTime.UtcNow).Entries);
        h.Add("emptied", @"C:\", 5 * GB, [@"C:\a", @"C:\b", @"C:\c", @"C:\d", @"C:\e", @"C:\f"]);
        var page = new History(file).Page(DateTime.UtcNow);
        Assert.Equal((5 * GB, 6, 4), (page.Freed, page.Entries[0].Count, page.Entries[0].Names.Length));
        h.Add("emptied", @"C:\", 0, []);
        Assert.Single(h.Page(DateTime.UtcNow).Entries);
    }

    /* ---------- nearly full ---------- */

    [Fact]
    public void Tells_once_when_a_drive_is_nearly_full_and_again_only_after_it_had_room()
    {
        var look = new LowSpace();
        DriveSpace C(double free) => new(@"C:\", "", 500 * GB, (long)(free * GB));
        Assert.Empty(look.Look([C(40)], 10 * GB));
        Assert.Single(look.Look([C(9.9)], 10 * GB));
        Assert.Empty(look.Look([C(8)], 10 * GB));
        // a little back and forth around the line is not worth another message
        Assert.Empty(look.Look([C(10.4)], 10 * GB));
        Assert.Empty(look.Look([C(9.5)], 10 * GB));
        Assert.Empty(look.Look([C(20)], 10 * GB));
        Assert.Single(look.Look([C(3)], 10 * GB));
        // ten gigabytes is a lot of room on a drive of sixteen
        Assert.Empty(new LowSpace().Look([new DriveSpace(@"E:\", "", 16 * GB, 5 * GB)], 10 * GB));
        Assert.Contains(LowSpace.Now(), d => d.Root == Path.GetPathRoot(Environment.SystemDirectory) && d.Free > 0);
    }

    /* ---------- when something was opened ---------- */

    [Fact]
    public void Knows_when_a_program_was_last_opened()
    {
        static DateTime On(int year) => new(year, 5, 1, 0, 0, 0, DateTimeKind.Utc);
        string files = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        var use = new LastUse([
            (@"{6D809377-6AF0-444B-8957-A3773F02200E}\Paint Shop\bin\paint.exe", On(2024)), (@"D:\Games\Orbit\orbit.exe", On(2023)), (@"D:\Games\Orbit\orbit-old.exe", On(2021)),
            (@"D:\Tools\Sniffer\unins000.exe", On(2026)), ("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify", On(2025)), ("Valve.Steam.Client", On(2022)), ("steam://rungameid/440", On(2020)), ("Chrome", On(2026))]);
        Place App(string path, string name, PlaceKind kind = PlaceKind.App, string? remove = null) => new(path, name, kind, "Windows", remove);
        Assert.Equal(On(2024), use.Of(App(files + @"\Paint Shop", "Paint Shop")));
        Assert.Equal(On(2023), use.Of(App(@"D:\Games\Orbit", "Orbit", PlaceKind.Game)));
        Assert.Null(use.Of(App(@"D:\Games\Orb", "Orbs of Fire", PlaceKind.Game)));
        // removing something halfway is not using it
        Assert.Null(use.Of(App(@"D:\Tools\Sniffer", "Sniffer")));
        Assert.Equal(On(2025), use.Of(App(files + @"\WindowsApps\SpotifyAB.SpotifyMusic_1.2_x64__zpdnekdrzrea0", "Spotify", PlaceKind.StoreApp, "SpotifyAB.SpotifyMusic_1.2_x64__zpdnekdrzrea0")));
        Assert.Equal(On(2022), use.Of(App(@"C:\Steam", "Steam")));
        Assert.Equal(On(2020), use.Of(App(@"D:\Steam\Fort", "Fort", PlaceKind.Game, "steam://uninstall/440")));
        Assert.Equal(On(2026), use.Of(App(@"C:\Chrome", "Google Chrome")));
        // the shop's own note counts when it is newer
        Assert.Equal(On(2026), use.Of(App(@"D:\Games\Orbit", "Orbit", PlaceKind.Game) with { PlayedUtc = On(2026) }));
        Assert.Equal(@"C:\Users\Zoë\App 7.exe", LastUse.Turned(LastUse.Turned(@"C:\Users\Zoë\App 7.exe")));
    }

    /* ---------- back in time ---------- */

    [Fact]
    public void Goes_back_to_what_there_was()
    {
        using var s = new Sandbox();
        using var data = new Sandbox();
        s.Room(@"films\holiday.mp4", 700 * MB);
        string index = IndexOf(s, data), temp = KnownPlaces.Read().Temp;
        var was = Snapshot.Of(Read(s), []);
        // a month ago there was also a folder at the top of the drive, with one film in it
        var sizes = new Dictionary<string, long>(was.Sizes, StringComparer.OrdinalIgnoreCase) { ["Old films"] = 900 * MB, [@"Old films\old.mp4"] = 899 * MB, ["clip.mp4"] = 200 * MB };
        Snapshot.Keep(index, new Snapshot { WhenUtc = DateTime.UtcNow.AddDays(-30), Used = was.Used + 1100 * MB, Sizes = sizes });
        s.Room(@"games\new.pak", 2000 * MB);
        IndexFile.Save(Read(s), index);
        using var library = new Library(data.Path, null, null);
        var p = library.Past(Root(s));
        Assert.Equal(2, p.Times.Count);
        Assert.Equal(was.Used + 1100 * MB, p.Used[0]);
        // what has gone is there at the first moment, as one thing, and not at the last
        var gone = p.Worlds.Where(w => w.World.Key.StartsWith("gone:")).ToList();
        Assert.Equal([("Old films", Category.Other, true), ("clip.mp4", Category.Video, false)], gone.Select(w => (w.World.Name, w.World.Cat, w.World.Folder)));
        Assert.Equal([900 * MB, 0], gone[0].Bytes);
        // the sandbox is in the Temp folder, which is one thing, and other programs write there as well
        const long others = 60 * MB;
        var grown = Assert.Single(p.Worlds, w => w.World.Key == temp);
        Assert.InRange(grown.Bytes[1] - grown.Bytes[0], 2000 * MB - others, 2000 * MB + others);
        for (int i = 0; i < 2; i++) Assert.True(p.Worlds.Sum(w => w.Bytes[i]) <= p.Used[i]);

        var b = library.Brief(Root(s));
        Assert.NotNull(b.With);
        Assert.Equal(library.Open(Root(s), "grew").Difference!.Net, b.Net);
        Assert.Equal(temp, b.Grew[0].Key);
        Assert.InRange(b.Grew[0].By!.Value, 2000 * MB - others, 2000 * MB + others);
    }

    /* ---------- shots that look alike ---------- */

    /// <summary>A made-up scene: soft shapes in a few colours, with whatever the shot did differently.</summary>
    static byte[] Scene(int seed, int w = 96, int h = 64, float shift = 0, float light = 1, int noise = 0)
    {
        var r = new Random(seed);
        var spots = Enumerable.Range(0, 9).Select(_ => (X: r.NextSingle(), Y: r.NextSingle(), R: .08f + r.NextSingle() * .3f, C: new[] { r.Next(256), r.Next(256), r.Next(256) })).ToArray();
        var grain = new Random(seed + 77);
        var p = new byte[w * h * 4];
        for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++)
            {
                float[] c = [40, 60, 80];
                foreach (var o in spots) { float dx = (x + .5f) / w - o.X - shift, dy = (y + .5f) / h - o.Y, k = MathF.Exp(-(dx * dx + dy * dy) / (o.R * o.R)); for (int i = 0; i < 3; i++) c[i] += (o.C[i] - c[i]) * k; }
                for (int i = 0; i < 3; i++) p[(y * w + x) * 4 + i] = (byte)Math.Clamp(c[i] * light + (noise > 0 ? grain.Next(-noise, noise + 1) : 0), 0, 255);
            }
        return p;
    }
    static readonly DateTime Noon = new(2026, 6, 1, 12, 0, 0, DateTimeKind.Utc);
    static Look Shot(string name, byte[] pixels, int w = 96, int h = 64, long bytes = 3_000_000, int wide = 4032, int high = 2688, double at = 0, bool film = false, double seconds = 0) =>
        new(@"C:\Pictures\" + name, bytes, 1, film, wide, high, seconds, name.EndsWith(".png") ? null : Noon.AddSeconds(at), Print.Of(w, h, pixels).Bytes);

    [Fact]
    public void Puts_shots_that_look_alike_together_with_the_best_one_first()
    {
        var groups = LookFinder.Group([
            Shot("small copy.jpg", Scene(1, 72, 48), 72, 48, 200_000, 1200, 800, at: 9e6), Shot("a.jpg", Scene(1)), Shot("a darker.jpg", Scene(1, light: .93f, noise: 4), bytes: 2_500_000, at: 5e6),
            Shot("burst 1.jpg", Scene(2), at: 1000), Shot("burst 2.jpg", Scene(2, shift: .012f, noise: 3), bytes: 3_100_000, at: 1001),
            Shot("other.jpg", Scene(3)), Shot("another.jpg", Scene(4)), Shot("blank.jpg", new byte[96 * 64 * 4]), Shot("blank 2.jpg", new byte[96 * 64 * 4])], default);
        Assert.Equal(2, groups.Length);
        Assert.Equal(["a.jpg", "a darker.jpg", "small copy.jpg"], groups.Single(g => g.Paths.Length == 3).Paths.Select(Path.GetFileName));
        Assert.Equal(["burst 2.jpg", "burst 1.jpg"], groups.Single(g => g.Paths.Length == 2).Paths.Select(Path.GetFileName));
    }

    [Fact]
    public void Different_scenes_are_never_taken_for_the_same()
    {
        var shots = Enumerable.Range(10, 300).Select(i => Shot($"{i}.jpg", Scene(i), at: i * 1000)).ToList();
        Assert.Empty(LookFinder.Group(shots, default));
        // the same picture in another shape was cut, and cutting is a choice somebody made
        Assert.Empty(LookFinder.Group([Shot("wide.jpg", Scene(1)), Shot("square.jpg", Scene(1), wide: 2000, high: 2000)], default));
        // pictures of a screen need to be nearly the same in everything
        Assert.Empty(LookFinder.Group([Shot("s1.png", Scene(1)), Shot("s2.png", Scene(1, shift: .02f))], default));
    }

    [Fact]
    public void Films_must_also_be_as_long_as_each_other()
    {
        Assert.Single(LookFinder.Group([Shot("a.mp4", Scene(1), film: true, seconds: 61), Shot("a small.mp4", Scene(1), film: true, seconds: 61.4, wide: 1200, high: 800)], default));
        Assert.Empty(LookFinder.Group([Shot("episode 1.mp4", Scene(1), film: true, seconds: 1300), Shot("episode 2.mp4", Scene(1), film: true, seconds: 1410)], default));
        Assert.Empty(LookFinder.Group([Shot("a.mp4", Scene(1), film: true, seconds: 61), Shot("a.jpg", Scene(1))], default));
    }

    [Fact]
    public void A_letter_that_stands_for_a_folder_is_not_a_drive()
    {
        using var s = new Sandbox();
        using var data = new Sandbox();
        string letter = "QXYWV".Select(c => c + ":").First(l => !Directory.Exists(l + "\\"));
        static void Subst(params string[] a) { using var p = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("subst.exe", a) { CreateNoWindow = true })!; p.WaitForExit(); }
        Subst(letter, s.Path);
        try
        {
            Assert.True(Directory.Exists(letter + "\\"));
            using var library = new Library(data.Path, null, null);
            Assert.DoesNotContain(library.Drives(), d => d.Root.StartsWith(letter, StringComparison.OrdinalIgnoreCase));
            Assert.DoesNotContain(LowSpace.Now(), d => d.Root.StartsWith(letter, StringComparison.OrdinalIgnoreCase));
            Assert.Contains(library.Drives(), d => d.Root.StartsWith(Environment.SystemDirectory[..2], StringComparison.OrdinalIgnoreCase));
        }
        finally { Subst(letter, "/D"); }
    }

    [Fact]
    public void Windows_says_how_large_a_picture_is()
    {
        using var s = new Sandbox();
        const int wide = 320, high = 200, bytes = wide * high * 3;
        string path = Path.Join(s.Path, "scene.bmp");
        using (var w = new BinaryWriter(File.Create(path)))
        {
            w.Write((byte)'B'); w.Write((byte)'M'); w.Write(54 + bytes); w.Write(0); w.Write(54);
            w.Write(40); w.Write(wide); w.Write(high); w.Write((short)1); w.Write((short)24); w.Write(0); w.Write(bytes); w.Write(2835); w.Write(2835); w.Write(0); w.Write(0);
            for (int i = 0; i < bytes; i++) w.Write((byte)(i * 7));
        }
        Assert.Equal((wide, high, 0.0), Pictures.About(path, film: false) is var f ? (f.Width, f.Height, f.Seconds) : default);
    }
}
