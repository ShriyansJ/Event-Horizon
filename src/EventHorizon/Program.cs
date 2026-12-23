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
        if (args is ["--scan" or "--compare", ..]) return ScanHost.Run(args[0]);

        // one window for each person and data folder: opening the app again brings the first one forward
        string name = "EventHorizon." + Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(Home.ToLowerInvariant())))[..12];
        using var only = new Mutex(true, @"Local\" + name, out bool first);
        using var show = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\" + name + ".show");
        if (!first) { AllowSetForegroundWindow(-1); show.Set(); return 0; }
        // tells the installer that the app is open
        using var running = new Mutex(false, "EventHorizon.Running");

        AppDomain.CurrentDomain.UnhandledException += (_, e) => Log(e.ExceptionObject as Exception);
        Application.ThreadException += (_, e) => { Log(e.Exception); MessageBox.Show("Something went wrong, and Event Horizon has to close.\n\n" + e.Exception.Message, "Event Horizon"); Application.Exit(); };
        TaskScheduler.UnobservedTaskException += (_, e) => { Log(e.Exception); e.SetObserved(); };
        ApplicationConfiguration.Initialize();
        using var window = new MainWindow();
        var waiting = ThreadPool.RegisterWaitForSingleObject(show, (_, _) => window.BeginInvoke(window.ComeForward), null, Timeout.Infinite, executeOnlyOnce: false);
        Application.Run(window);
        waiting.Unregister(null);
        return 0;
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
