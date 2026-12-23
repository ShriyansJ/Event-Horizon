using EventHorizon.Core;

namespace EventHorizon;

/// <summary>
/// What is there for as long as the program runs: the window, and when the person has asked for it a small icon beside the clock
/// that tells when a drive is nearly full. While only the icon is there, the window, the browser engine and the list of files are
/// all let go of, so it costs next to nothing.
/// </summary>
sealed class Desk : ApplicationContext
{
    readonly Control _thread = new();
    readonly System.Windows.Forms.Timer _look = new() { Interval = 20_000 };
    readonly LowSpace _low = new();
    MainWindow? _window;
    NotifyIcon? _icon;
    string? _about;
    bool _leaving;

    static Settings Saved => Settings.Load(Path.Join(Program.Home, "settings.json"));

    /// <param name="quiet">Windows has started the app, so nobody is waiting for a window.</param>
    public Desk(bool quiet)
    {
        _thread.CreateControl();
        _ = _thread.Handle;
        _look.Tick += (_, _) => { _look.Interval = 5 * 60_000; Look(); };
        var s = Saved;
        Watch(s.Watch);
        if (!quiet || !s.Watch) Open();
    }

    /// <summary>From any thread.</summary>
    public void Do(Action what) { try { _thread.BeginInvoke(what); } catch (InvalidOperationException) { /* it is closing */ } }

    /// <param name="about">The drive to show suggestions for, or null for just the window.</param>
    public void Open(string? about = null)
    {
        if (_window is not null) { _window.ComeForward(); if (about is not null) _window.GoTo(about); return; }
        _window = new MainWindow(about);
        _window.FormClosed += (_, _) =>
        {
            var closed = _window;
            _window = null;
            if (_leaving || _icon is null || Program.Next is not null) { Leave(); return; }
            // the window is still busy closing right now
            Do(() => { closed?.Dispose(); GC.Collect(); });
        };
        _window.Show();
    }

    /// <summary>Puts the icon beside the clock, or takes it away.</summary>
    public void Watch(bool on)
    {
        if (on == _icon is not null) return;
        if (!on) { _look.Stop(); _icon!.Dispose(); _icon = null; return; }
        var menu = new ContextMenuStrip { ShowImageMargin = false, Renderer = new Dark(), ForeColor = Color.FromArgb(244, 241, 236), BackColor = Color.FromArgb(11, 11, 12), Font = new Font("Segoe UI", 9.5f), Padding = new Padding(4) };
        menu.Opening += (_, e) =>
        {
            menu.Items.Clear();
            foreach (var d in LowSpace.Now()) menu.Items.Add(new ToolStripMenuItem($"{Named(d)}   {Say(d.Free)} free", null, (_, _) => Open(d.Root)) { Padding = new Padding(4, 5, 4, 5) });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(new ToolStripMenuItem("Open Event Horizon", null, (_, _) => Open()) { Padding = new Padding(4, 5, 4, 5) });
            menu.Items.Add(new ToolStripMenuItem("Quit", null, (_, _) => { _leaving = true; if (_window is not null) _window.Close(); else Leave(); }) { Padding = new Padding(4, 5, 4, 5) });
            e.Cancel = false;
        };
        _icon = new NotifyIcon { Icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath!), Text = "Event Horizon", ContextMenuStrip = menu, Visible = !Program.Unseen };
        _icon.MouseClick += (_, e) => { if (e.Button == MouseButtons.Left) Open(); };
        _icon.BalloonTipClicked += (_, _) => Open(_about);
        _look.Interval = 20_000;
        _look.Start();
    }

    void Look()
    {
        var s = Saved;
        var drives = LowSpace.Now();
#if DEBUG
        // for seeing the message on a PC with plenty of room
        if (Environment.GetEnvironmentVariable("EVENT_HORIZON_LOW") is { } gb) drives = [.. drives.Take(1).Select(d => d with { Free = long.Parse(gb) << 30 })];
#endif
        var low = _low.Look(drives, (long)Math.Clamp(s.WatchBelow, 1, 1000) << 30);
        if (_icon is null) return;
        // Windows may be set to keep messages quiet, so it can be read here too
        _icon.Text = string.Join("\n", drives.Take(4).Select(d => $"{d.Root[..2]} {Say(d.Free)} free").Prepend("Event Horizon"));
        if (low.Count == 0 || Program.Unseen) return;
        _about = low[0].Root;
        _icon.ShowBalloonTip(10_000, $"{Named(low[0])} is nearly full", $"Only {Say(low[0].Free)} is free. Click to see what could go.", ToolTipIcon.None);
    }

    static string Named(DriveSpace d) => d.Label.Length > 0 ? $"{d.Root[..2]} {d.Label}" : d.Root[..2];
    static string Say(long bytes) => bytes >= 100L << 30 ? $"{bytes / (double)(1L << 30):0} GB" : $"{bytes / (double)(1L << 30):0.0} GB";

    void Leave() { _look.Stop(); if (_icon is not null) { _icon.Visible = false; _icon.Dispose(); _icon = null; } ExitThread(); }

    protected override void Dispose(bool disposing)
    {
        if (disposing) { _look.Dispose(); _icon?.Dispose(); _window?.Dispose(); _thread.Dispose(); }
        base.Dispose(disposing);
    }

    /// <summary>The menu in the colours of the app.</summary>
    sealed class Dark() : ToolStripProfessionalRenderer(new Colours())
    {
        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e) { e.TextColor = Color.FromArgb(244, 241, 236); base.OnRenderItemText(e); }
        sealed class Colours : ProfessionalColorTable
        {
            static readonly Color Raise = Color.FromArgb(11, 11, 12), Line = Color.FromArgb(48, 48, 50), Over = Color.FromArgb(32, 32, 34);
            public override Color ToolStripDropDownBackground => Raise;
            public override Color MenuBorder => Line;
            public override Color MenuItemBorder => Over;
            public override Color MenuItemSelected => Over;
            public override Color MenuItemSelectedGradientBegin => Over;
            public override Color MenuItemSelectedGradientEnd => Over;
            public override Color SeparatorDark => Line;
            public override Color SeparatorLight => Raise;
        }
    }
}
