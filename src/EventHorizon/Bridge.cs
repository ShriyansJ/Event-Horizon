using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text.Json;
using EventHorizon.Core;
using EventHorizon.Core.Native;
using Microsoft.Web.WebView2.Core;

namespace EventHorizon;

/// <summary>
/// Carries questions from the page to the library and answers back. The page can only ask for what is listed here, and every
/// request that touches a file is checked again by the library, whatever the page believes.
/// </summary>
sealed partial class Bridge
{
    readonly MainWindow _window;
    readonly CoreWebView2 _core;
    readonly Library _library;
    readonly Dictionary<string, Func<JsonElement, Task<object?>>> _calls;
    readonly System.Windows.Forms.Timer _driveNews = new() { Interval = 900 };
    readonly HttpClient _web = new();
    readonly Updates _updates;
    readonly CancellationTokenSource _closing = new();
    CancellationTokenSource? _fetching;
    FileStream? _fetched;
    bool _stopped;

    static string Mine => Application.ProductVersion.Split('+')[0];

    public Bridge(MainWindow window, CoreWebView2 core, Library library)
    {
        (_window, _core, _library) = (window, core, library);
#if DEBUG
        _updates = Environment.GetEnvironmentVariable("EVENT_HORIZON_UPDATES") is { Length: > 0 } elsewhere ? new Updates(_web, elsewhere) : new Updates(_web);
#else
        _updates = new Updates(_web);
#endif
        library.Told += Tell;
        core.WebMessageReceived += Received;
        _driveNews.Tick += (_, _) => { _driveNews.Stop(); Tell("drives", null); };
        nint owner = window.Handle;

        static string S(JsonElement a, string n) => a.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString()! : "";
        static string? M(JsonElement a, string n) => S(a, n) is { Length: > 0 } s ? s : null;
        static int I(JsonElement a, string n) => a.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetInt32() : 0;
        static int? N(JsonElement a, string n) => a.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetInt32() : null;
        static long L64(JsonElement a, string n) => a.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.Number ? (long)v.GetDouble() : 0;
        static bool B(JsonElement a, string n) => a.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.True;
        static string[] L(JsonElement a, string n) => a.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.Array ? [.. v.EnumerateArray().Select(e => e.GetString() ?? "")] : [];
        static Func<JsonElement, Task<object?>> Do(Func<JsonElement, object?> f) => a => Task.Run(() => f(a));
        Func<JsonElement, Task<object?>> Here(Func<JsonElement, object?> f) => a => OnWindow(() => f(a));

        _calls = new()
        {
            ["start"] = Do(_ => new { settings = Shown(), drives = library.Drives(), drive = library.Settings.Drive, version = Mine, newest = _library.Settings.Updates ? Newer() : null, installed = Program.Installed, tips = !library.Settings.TipsDone, about = Taken() }),
            ["drives"] = Do(_ => library.Drives()),
            ["view"] = Do(a => library.Open(S(a, "drive"), S(a, "section"), N(a, "cat"), M(a, "folder"), I(a, "skip"), I(a, "most"), DateTime.TryParse(S(a, "since"), CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var since) ? since.ToUniversalTime() : null)),
            ["plan"] = Do(a => library.Plan(S(a, "drive"), L64(a, "goal"))),
            ["keep"] = Do(a => { library.Keep(L(a, "paths"), B(a, "on")); return Shown(); }),
            ["brief"] = Do(a => library.Brief(S(a, "drive"))),
            ["past"] = Do(a => library.Past(S(a, "drive"))),
            ["shots"] = Do(a => library.Shots(S(a, "path"))),
            ["cleaned"] = Do(_ => library.Cleaned()),
            ["forgetCleaned"] = Do(_ => library.ForgetCleaned()),
            ["lookAlike"] = Do(a => { _ = library.LookAlike(); return null; }),
            ["stopLooking"] = Do(_ => { library.StopLooking(); return null; }),
            ["facts"] = Do(a => library.Facts(S(a, "drive"))),
            ["map"] = Do(a => library.Map(S(a, "drive"))),
            ["list"] = Do(a => library.List(S(a, "path"), S(a, "sort"), B(a, "down"), I(a, "from"), I(a, "count"), M(a, "find"))),
            ["describe"] = Do(a => library.Describe(S(a, "key"))),
            ["search"] = Do(a => library.Search(S(a, "text"), L(a, "literal"), Math.Clamp(I(a, "most"), 1, 200))),

            ["refresh"] = Do(a => { _ = library.Refresh(TimeSpan.FromMinutes(I(a, "minutes")), M(a, "drive")); return null; }),
            ["scan"] = Do(a => { _ = library.Scan(S(a, "drive")); return null; }),
            ["cancel"] = Do(a => { library.Cancel(M(a, "drive")); return null; }),
            ["catchUp"] = Do(_ => { library.CatchUp(); return null; }),

            ["recycle"] = async a => await library.Recycle(L(a, "keys"), B(a, "confirmed"), B(a, "makeRoom"), owner),
            ["recycleCopies"] = async a => await library.RecycleCopies(L(a, "keys"), B(a, "makeRoom"), owner),
            ["deleteForGood"] = async a => await library.DeleteForGood(L(a, "keys"), L(a, "copies"), owner),
            ["restore"] = Do(a => L(a, "ids").Select(library.Restore).ToList()),
            ["undo"] = Do(a => library.PutBack(L(a, "paths"))),
            ["emptyBin"] = Do(a => { library.EmptyBin(S(a, "drive"), owner); return null; }),
            ["move"] = async a => await PickFolder("Move here") is { } to ? await library.Move(L(a, "keys"), to, owner) : null,

            ["moveAcross"] = async a => await library.MoveAcross(L(a, "keys"), owner),

            ["open"] = Do(a => { if (Path.IsPathFullyQualified(S(a, "path"))) Start(S(a, "path"), ""); return null; }),
            ["reveal"] = Here(a => { Reveal(S(a, "path")); return null; }),
            ["properties"] = Here(a => { if (!SHObjectProperties(owner, 2, S(a, "path"), null)) throw new IOException("Windows could not open its properties."); return null; }),
            ["uninstall"] = Do(a => { var (file, arguments, _) = library.UninstallerOf(S(a, "path")); Start(file, arguments); return null; }),
            ["windowsCleanup"] = Do(_ => { Start("ms-settings:storagesense", ""); return null; }),

            ["update"] = async a => new { reached = await AskForUpdate(B(a, "now")), newest = B(a, "now") || _library.Settings.Updates ? Newer() : null },
            ["fetchUpdate"] = async _ => await FetchUpdate(),
            ["stopUpdate"] = Do(_ => { _fetching?.Cancel(); return null; }),
            ["installUpdate"] = Here(_ => { Program.Next = _fetched ?? throw new InvalidOperationException("The new version has not been downloaded."); window.Close(); return null; }),
            ["getUpdate"] = Do(_ => { Start(Updates.PageOf(library.Settings.Newest ?? ""), ""); return null; }),
            ["tipsDone"] = Do(_ => { library.Change(library.Settings with { TipsDone = true }); return null; }),

            ["set"] = Do(a => { Set(a); return Shown(); }),
            ["addSkip"] = async _ => { if (await PickFolder("Never scan this folder") is { } f) library.Change(library.Settings with { Skip = [.. library.Settings.Skip.Append(f).Distinct(StringComparer.OrdinalIgnoreCase)] }); return Shown(); },
            ["removeSkip"] = Do(a => { library.Change(library.Settings with { Skip = [.. library.Settings.Skip.Where(f => f != S(a, "path"))] }); return Shown(); }),

            ["window"] = Here(a =>
            {
                switch (S(a, "do"))
                {
                    case "minimize": window.WindowState = FormWindowState.Minimized; break;
                    case "maximize": window.WindowState = window.WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized; break;
                    case "close": window.Close(); break;
                }
                return null;
            }),
        };
    }

    object Shown() => new { _library.Settings.Motion, _library.Settings.Dim, _library.Settings.ExplorerUnits, _library.Settings.ShowHidden, _library.Settings.FindDuplicates, _library.Settings.Disc, _library.Settings.Sounds, _library.Settings.Brief, _library.Settings.Watch, _library.Settings.WatchBelow, _library.Settings.Skip, _library.Settings.Keep, _library.Settings.Updates, startWithWindows = Settings.StartsWithWindows };

    string? Taken() { var about = _window.About; _window.About = null; return about; }

    /// <summary>The newest version GitHub has told of, when it is newer than this one.</summary>
    string? Newer() => _library.Settings.Newest is { } v && Updates.IsNewer(v, Mine) ? v : null;

    /// <summary>Asks at most once a day, unless the person asks for it now, and never when it is turned off.</summary>
    async Task<bool> AskForUpdate(bool now)
    {
        if (!now && (!_library.Settings.Updates || _library.Settings.UpdatesAskedUtc is { } last && DateTime.UtcNow - last is { TotalHours: >= 0 and < 20 })) return true;
        var newest = await _updates.Latest(_closing.Token);
        if (newest is not null && !_closing.IsCancellationRequested) await Task.Run(() => _library.Change(_library.Settings with { Newest = newest, UpdatesAskedUtc = DateTime.UtcNow }));
        return newest is not null;
    }

    /// <summary>Downloads the newer version and checks it. Nothing is installed yet.</summary>
    /// <returns>False when the person stopped it.</returns>
    async Task<bool> FetchUpdate()
    {
        if (!Program.Installed) throw new InvalidOperationException("This copy was not installed with the installer, so it cannot replace itself.");
        if (Newer() is not { } version) throw new InvalidOperationException("This is the newest version.");
        if (_fetching is not null) throw new InvalidOperationException("It is being downloaded already.");
        using var stop = CancellationTokenSource.CreateLinkedTokenSource(_closing.Token);
        _fetching = stop;
        try
        {
            long told = 0;
            _fetched?.Dispose();
            _fetched = null;
            _fetched = await _updates.Fetch(version, Path.Join(Program.Downloads, Guid.NewGuid().ToString("N")), (done, total) => { if (done == total || done - told > total / 100) { told = done; Tell("fetched", new { done, total }); } }, stop.Token);
            return true;
        }
        catch (OperationCanceledException) { return false; }
        finally { _fetching = null; }
    }

    void Set(JsonElement a)
    {
        var s = _library.Settings;
        foreach (var p in a.EnumerateObject())
        {
            bool on = p.Value.ValueKind == JsonValueKind.True;
            switch (p.Name)
            {
                case "motion": s = s with { Motion = on }; break;
                case "dim": s = s with { Dim = on }; break;
                case "explorerUnits": s = s with { ExplorerUnits = on }; break;
                case "showHidden": s = s with { ShowHidden = on }; break;
                case "findDuplicates": s = s with { FindDuplicates = on }; break;
                case "updates": s = s with { Updates = on }; break;
                case "disc": if (p.Value.GetString() is "amber" or "blue" or "white" or "red") s = s with { Disc = p.Value.GetString()! }; break;
                case "sounds": s = s with { Sounds = on }; break;
                case "brief": s = s with { Brief = on }; break;
                case "watch": s = s with { Watch = on }; break;
                case "watchBelow": s = s with { WatchBelow = Math.Clamp(p.Value.GetInt32(), 1, 1000) }; break;
                case "drive": s = s with { Drive = p.Value.GetString() }; break;
                case "startWithWindows": Settings.StartsWithWindows = on; break;
            }
        }
        _library.Change(s);
        Program.Desk?.Do(() => Program.Desk.Watch(s.Watch));
    }

    async void Received(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!e.Source.StartsWith(Pages.Origin, StringComparison.Ordinal)) return;
        int id = 0;
        try
        {
            using var message = JsonDocument.Parse(e.WebMessageAsJson);
            var root = message.RootElement;
            id = root.GetProperty("id").GetInt32();
            string name = root.GetProperty("call").GetString() ?? "";
            if (!_calls.TryGetValue(name, out var call)) throw new InvalidOperationException($"There is nothing called {name}.");
            var answer = await call(root.GetProperty("with"));
            Post(new { id, answer });
        }
        catch (Exception x)
        {
            // expected problems have a message written for people; anything else is also worth a line in the log
            if (x is not (IOException or UnauthorizedAccessException or InvalidOperationException or Win32Exception)) Program.Log(x);
            Post(new { id, error = x is Win32Exception { NativeErrorCode: 1223 } ? "" : x.Message });
        }
    }

    public void Tell(string name, object? with) => Post(new { tell = name, with });

    void Post(object message)
    {
        if (_stopped || _window.IsDisposed) return;
        string json = JsonSerializer.Serialize(message, Json.Options);
        if (_window.InvokeRequired) { try { _window.BeginInvoke(() => Send(json)); } catch (InvalidOperationException) { /* the window has just closed */ } }
        else Send(json);
    }

    void Send(string json) { if (!_stopped) try { _core.PostWebMessageAsJson(json); } catch (COMException) { /* the page is being reloaded */ } }

    public void DrivesChanged() { _driveNews.Stop(); _driveNews.Start(); }
    public void Stop() { _stopped = true; _library.Told -= Tell; _driveNews.Dispose(); _closing.Cancel(); _web.Dispose(); if (Program.Next is null) _fetched?.Dispose(); }

    Task<object?> OnWindow(Func<object?> f)
    {
        var done = new TaskCompletionSource<object?>(TaskCreationOptions.RunContinuationsAsynchronously);
        _window.BeginInvoke(() => { try { done.SetResult(f()); } catch (Exception e) { done.SetException(e); } });
        return done.Task;
    }

    async Task<string?> PickFolder(string say) => (string?)await OnWindow(() =>
    {
        using var ask = new FolderBrowserDialog { UseDescriptionForTitle = true, Description = say, ShowNewFolderButton = true };
        return ask.ShowDialog(_window) == DialogResult.OK ? ask.SelectedPath : null;
    });

    static void Start(string file, string arguments)
    {
        bool link = file.Contains(':') && !Path.IsPathFullyQualified(file);
        if (!link && !File.Exists(file) && !Directory.Exists(file)) throw new FileNotFoundException("It is no longer there. Scan again to catch up.");
        using var _ = Process.Start(new ProcessStartInfo(file, arguments) { UseShellExecute = true, WorkingDirectory = link ? "" : Path.GetDirectoryName(file) ?? "" });
    }

    static void Reveal(string path)
    {
        if (!File.Exists(path) && !Directory.Exists(path)) throw new FileNotFoundException("It is no longer there. Scan again to catch up.");
        if (SHParseDisplayName(path, 0, out nint item, 0, out _) != 0) throw new IOException("Windows could not find it.");
        try { Marshal.ThrowExceptionForHR(SHOpenFolderAndSelectItems(item, 0, 0, 0)); } finally { Marshal.FreeCoTaskMem(item); }
    }

    [LibraryImport("shell32.dll", StringMarshalling = StringMarshalling.Utf16)][return: MarshalAs(UnmanagedType.Bool)] private static partial bool SHObjectProperties(nint window, uint type, string name, string? page);
    [LibraryImport("shell32.dll", StringMarshalling = StringMarshalling.Utf16)] private static partial int SHParseDisplayName(string name, nint context, out nint item, uint ask, out uint got);
    [LibraryImport("shell32.dll")] private static partial int SHOpenFolderAndSelectItems(nint folder, uint count, nint items, uint flags);
}
