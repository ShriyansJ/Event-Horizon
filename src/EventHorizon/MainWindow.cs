using System.Runtime.InteropServices;
using EventHorizon.Core;
using EventHorizon.Core.Scan;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace EventHorizon;

/// <summary>
/// The window. It has no title bar of its own, because the interface draws one, but Windows still sees an ordinary window: it
/// snaps, resizes, casts a shadow and animates like any other.
/// </summary>
sealed partial class MainWindow : Form
{
    readonly WebView2 _web = new() { Dock = DockStyle.None, DefaultBackgroundColor = Color.Black };
    Library? _library;
    Bridge? _bridge;
    bool _ready;
    /// <summary>The drive this was opened for, from the message that it is nearly full. The page asks for it once.</summary>
    [System.ComponentModel.DesignerSerializationVisibility(System.ComponentModel.DesignerSerializationVisibility.Hidden)]
    public string? About { get; set; }

    public MainWindow(string? about = null)
    {
        About = about;
        Text = "Event Horizon";
        BackColor = Color.Black;
        AutoScaleMode = AutoScaleMode.None;
        StartPosition = FormStartPosition.Manual;
        KeyPreview = false;
        Icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath!);
        Controls.Add(_web);
        var saved = Settings.Load(Path.Join(Program.Home, "settings.json")).Window;
        Place(saved);
        MinimumSize = new Size(Scaled(760), Scaled(520));
        if (Program.Unseen) { ShowInTaskbar = false; Location = new Point(-6000, 40); }
    }

    protected override bool ShowWithoutActivation => Program.Unseen;

    int Scaled(int v) => (int)Math.Round(v * DeviceDpi / 96.0);

    void Place(WindowPlace? saved)
    {
        if (saved is { Width: > 300, Height: > 200 } && Screen.AllScreens.Any(s => s.WorkingArea.IntersectsWith(new Rectangle(saved.X + 60, saved.Y, Math.Max(1, saved.Width - 120), 60))))
        {
            Bounds = new Rectangle(saved.X, saved.Y, saved.Width, saved.Height);
            if (saved.Maximized) WindowState = FormWindowState.Maximized;
            return;
        }
        var area = Screen.PrimaryScreen!.WorkingArea;
        int w = Math.Min(Scaled(1360), area.Width * 92 / 100), h = Math.Min(Scaled(860), area.Height * 92 / 100);
        Bounds = new Rectangle(area.X + (area.Width - w) / 2, area.Y + (area.Height - h) / 2, w, h);
    }

    protected override async void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        Arrange();
        try
        {
            // reading the last scan and starting the browser engine take about as long as each other, so do both at once
            var library = Task.Run(() => new Library(Program.Home, AppContext.BaseDirectory, new ScanClient(Environment.ProcessPath!)));
            var environment = await CoreWebView2Environment.CreateAsync(null, Path.Join(Program.Home, "WebView"), new CoreWebView2EnvironmentOptions { AreBrowserExtensionsEnabled = false });
            await _web.EnsureCoreWebView2Async(environment);
            _library = await library;
            var core = _web.CoreWebView2;
            var s = core.Settings;
            s.AreDefaultContextMenusEnabled = s.AreBrowserAcceleratorKeysEnabled = s.IsStatusBarEnabled = s.IsZoomControlEnabled = s.IsPinchZoomEnabled = s.IsSwipeNavigationEnabled = s.IsGeneralAutofillEnabled = s.IsPasswordAutosaveEnabled = s.AreHostObjectsAllowed = s.AreDefaultScriptDialogsEnabled = s.IsBuiltInErrorPageEnabled = false;
#if !DEBUG
            s.AreDevToolsEnabled = false;
#endif
            s.IsNonClientRegionSupportEnabled = true;
            s.IsReputationCheckingRequired = false;
            Pages.Serve(core, environment, _library);
            core.NavigationStarting += (_, a) => a.Cancel = !a.Uri.StartsWith(Pages.Origin, StringComparison.Ordinal);
            core.NewWindowRequested += (_, a) => a.Handled = true;
            core.PermissionRequested += (_, a) => a.State = CoreWebView2PermissionState.Deny;
            core.DownloadStarting += (_, a) => a.Cancel = true;
            core.ProcessFailed += (_, a) =>
            {
                Program.Log(new InvalidOperationException($"The browser engine stopped: {a.ProcessFailedKind} {a.Reason}"));
                if (a.ProcessFailedKind is CoreWebView2ProcessFailedKind.RenderProcessExited or CoreWebView2ProcessFailedKind.RenderProcessUnresponsive) core.Reload();
            };
            _bridge = new Bridge(this, core, _library);
            core.Navigate(Pages.Origin + "index.html");
            _ready = true;
        }
        catch (WebView2RuntimeNotFoundException)
        {
            if (MessageBox.Show("Event Horizon needs the Microsoft Edge WebView2 Runtime, which is missing from this PC. Open the download page?", "Event Horizon", MessageBoxButtons.YesNo) == DialogResult.Yes)
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("https://developer.microsoft.com/microsoft-edge/webview2/") { UseShellExecute = true });
            Close();
        }
        catch (Exception x) when (x is COMException or IOException or UnauthorizedAccessException or InvalidOperationException)
        {
            Program.Log(x);
            MessageBox.Show("Event Horizon could not start.\n\n" + x.Message, "Event Horizon");
            Close();
        }
    }

    public void ComeForward()
    {
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
    }

    /// <summary>Shows what could go on a drive.</summary>
    public void GoTo(string root) { if (_bridge is null) About = root; else _bridge.Tell("go", new { drive = root }); }

    public void FocusPage() { if (_ready && !Program.Unseen) _web.Focus(); }

    protected override void OnActivated(EventArgs e) { base.OnActivated(e); FocusPage(); }

    /// <summary>The page fills the window, except for a hair at the top that Windows needs for resizing from that edge.</summary>
    void Arrange()
    {
        int strip = WindowState == FormWindowState.Maximized ? 0 : Math.Max(2, Scaled(2));
        _web.Bounds = new Rectangle(0, strip, ClientSize.Width, Math.Max(0, ClientSize.Height - strip));
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        // a window nobody can see draws nothing
        if (_ready) _web.Visible = WindowState != FormWindowState.Minimized;
        if (WindowState == FormWindowState.Minimized) return;
        Arrange();
        _bridge?.Tell("window", new { maximized = WindowState == FormWindowState.Maximized });
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (_library is not null && !Program.Unseen)
        {
            var b = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            try { _library.Change(_library.Settings with { Window = new WindowPlace(b.X, b.Y, b.Width, b.Height, WindowState == FormWindowState.Maximized) }); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
        base.OnFormClosing(e);
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        base.OnFormClosed(e);
        _bridge?.Stop();
        _library?.Dispose();
    }

    /* ---------- the frame ---------- */

    const int NcCalcSize = 0x83, NcHitTest = 0x84, DeviceChange = 0x219;

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        int dark = 1, black = 0x000000, edge = 0x00201e1e;
        _ = DwmSetWindowAttribute(Handle, 20, dark, 4);
        _ = DwmSetWindowAttribute(Handle, 35, black, 4);
        _ = DwmSetWindowAttribute(Handle, 34, edge, 4);
        // makes Windows ask for the frame again, now that there is no title bar
        SetWindowPos(Handle, 0, 0, 0, 0, 0, 0x37);
    }

    protected override unsafe void WndProc(ref Message m)
    {
        switch (m.Msg)
        {
            case NcCalcSize when m.WParam != 0:
                // keep the invisible borders at the sides and below, and give the title bar's space to the page
                int* r = (int*)m.LParam, top = r + 1;
                int was = *top;
                base.WndProc(ref m);
                *top = was + (IsZoomed(Handle) ? GetSystemMetricsForDpi(33, (uint)DeviceDpi) + GetSystemMetricsForDpi(92, (uint)DeviceDpi) : 0);
                m.Result = 0;
                return;
            case NcHitTest:
                base.WndProc(ref m);
                if (m.Result == 1 && WindowState == FormWindowState.Normal)
                {
                    var at = PointToClient(new Point((short)(m.LParam & 0xFFFF), (short)(m.LParam >> 16 & 0xFFFF)));
                    if (at.Y <= Scaled(4)) m.Result = at.X < Scaled(12) ? 13 : at.X > ClientSize.Width - Scaled(12) ? 14 : 12;
                }
                return;
            case DeviceChange:
                base.WndProc(ref m);
                _bridge?.DrivesChanged();
                return;
        }
        base.WndProc(ref m);
    }

    [LibraryImport("dwmapi.dll")] private static partial int DwmSetWindowAttribute(nint window, int attribute, in int value, int size);
    [LibraryImport("user32.dll")][return: MarshalAs(UnmanagedType.Bool)] private static partial bool SetWindowPos(nint window, nint after, int x, int y, int w, int h, uint flags);
    [LibraryImport("user32.dll")][return: MarshalAs(UnmanagedType.Bool)] private static partial bool IsZoomed(nint window);
    [LibraryImport("user32.dll")] private static partial int GetSystemMetricsForDpi(int index, uint dpi);
}
