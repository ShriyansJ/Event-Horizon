using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using EventHorizon.Core.Scan;

namespace EventHorizon;

static partial class Program
{
    public static string Home { get; } = Environment.GetEnvironmentVariable("EVENT_HORIZON_DATA") is { Length: > 3 } d ? d : Path.Join(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "EventHorizon");
    /// <summary>Set by the checks that drive the real app: the window stays out of sight and leaves the keyboard alone.</summary>
    public static bool Unseen { get; } = Environment.GetEnvironmentVariable("EVENT_HORIZON_UNSEEN") == "1";

    [STAThread]
    static int Main(string[] args)
    {
        if (args is ["--scan" or "--compare" or "--similar", ..]) return ScanHost.Run(args[0]);
        Open(quiet: args.Contains("--quiet"));
        // only now is everything let go of that the installer waits for
        if (Next is not null) Install(Next);
        return 0;
    }

    /// <summary>Whether it was put here by the installer, and so can be replaced by a newer one.</summary>
    public static bool Installed { get; } = File.Exists(Path.Join(AppContext.BaseDirectory, "unins000.exe"));
    public static string Downloads { get; } = Path.Join(Home, "update");
    /// <summary>The checked installer of a newer version, which runs as soon as the window has closed. Only set by "Update now".</summary>
    public static FileStream? Next { get; set; }

    static void Install(FileStream next)
    {
        ScanClient.WaitForAll(TimeSpan.FromSeconds(6));
        try
        {
            // it cannot be cancelled halfway, because that would leave neither the old version nor the new one, and no other program has to close for it
            string how = (Unseen ? "/VERYSILENT /SUPPRESSMSGBOXES" : "/SILENT") + " /NOCANCEL /NORESTART /NOCLOSEAPPLICATIONS /CURRENTUSER /REOPEN=yes";
            using (next) using (Process.Start(new ProcessStartInfo(next.Name, how) { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(next.Name)! })) { }
        }
        catch (Exception e) when (e is Win32Exception or IOException or InvalidOperationException)
        {
            Log(e);
            MessageBox.Show("Windows did not let the update start, so nothing has changed.\n\n" + e.Message, "Event Horizon");
            try { using (Process.Start(Environment.ProcessPath!)) { } } catch (Win32Exception) { /* it can still be opened by hand */ }
        }
    }

    /// <summary>What an update left behind. The installer that has just opened the app may still be closing, so there is no hurry.</summary>
    static async Task Tidy()
    {
        try
        {
            if (!Directory.Exists(Downloads)) return;
            var old = Directory.GetDirectories(Downloads);
            await Task.Delay(TimeSpan.FromSeconds(20));
            foreach (var d in old) Directory.Delete(d, true);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { /* the next start tries again */ }
    }

    /// <summary>What the page may ask of the program itself.</summary>
    public static Desk? Desk { get; private set; }

    static void Open(bool quiet)
    {
        // one window for each person and data folder: opening the app again brings the first one forward
        string name = "EventHorizon." + Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(Home.ToLowerInvariant())))[..12];
        using var only = new Mutex(true, @"Local\" + name, out bool first);
        using var show = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\" + name + ".show");
        if (!first) { if (quiet) return; AllowSetForegroundWindow(-1); show.Set(); return; }
        // tells the installer that the app is open
        using var running = new Mutex(false, "EventHorizon.Running");

        AppDomain.CurrentDomain.UnhandledException += (_, e) => Log(e.ExceptionObject as Exception);
        Application.ThreadException += (_, e) => { Log(e.Exception); MessageBox.Show("Something went wrong, and Event Horizon has to close.\n\n" + e.Exception.Message, "Event Horizon"); Application.Exit(); };
        TaskScheduler.UnobservedTaskException += (_, e) => { Log(e.Exception); e.SetObserved(); };
        ApplicationConfiguration.Initialize();
        _ = Tidy();
        using var desk = Desk = new Desk(quiet);
        var waiting = ThreadPool.RegisterWaitForSingleObject(show, (_, _) => desk.Do(() => desk.Open()), null, Timeout.Infinite, executeOnlyOnce: false);
        Application.Run(desk);
        waiting.Unregister(null);
    }

    public static void Log(Exception? e)
    {
        try
        {
            Directory.CreateDirectory(Home);
            string file = Path.Join(Home, "errors.log");
            if (new FileInfo(file) is { Exists: true, Length: > 1 << 20 }) File.Delete(file);
            File.AppendAllText(file, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss}  {Application.ProductVersion}\r\n{e}\r\n\r\n");
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool AllowSetForegroundWindow(int process);
}
