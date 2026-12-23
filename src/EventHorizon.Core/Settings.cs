using System.Text.Json;
using Microsoft.Win32;

namespace EventHorizon.Core;

public sealed record WindowPlace(int X, int Y, int Width, int Height, bool Maximized);

public sealed record Settings
{
    public bool Motion { get; init; } = true;
    public bool Dim { get; init; }
    /// <summary>Show sizes the way File Explorer does (1 GB = 1,073,741,824 bytes).</summary>
    public bool ExplorerUnits { get; init; } = true;
    public bool ShowHidden { get; init; } = true;
    public bool FindDuplicates { get; init; } = true;
    /// <summary>The colour of the disc: <c>amber</c>, <c>blue</c>, <c>white</c> or <c>red</c>.</summary>
    public string Disc { get; init; } = "amber";
    /// <summary>A soft rumble when something falls in.</summary>
    public bool Sounds { get; init; }
    /// <summary>Say in a few words how the drive is doing when the app opens.</summary>
    public bool Brief { get; init; } = true;
    /// <summary>Stay beside the clock after the window has closed, and tell when a drive is nearly full. Off unless the person turns it on.</summary>
    public bool Watch { get; init; }
    /// <summary>Fewer free gigabytes than this is nearly full.</summary>
    public int WatchBelow { get; init; } = 10;
    public string[] Skip { get; init; } = [];
    /// <summary>Never suggested, and always asked about.</summary>
    public string[] Keep { get; init; } = [];
    /// <summary>Ask GitHub once a day whether there is a newer version.</summary>
    public bool Updates { get; init; } = true;
    public DateTime? UpdatesAskedUtc { get; init; }
    /// <summary>The newest version GitHub has told of.</summary>
    public string? Newest { get; init; }
    /// <summary>The tips for the first time have been read or skipped.</summary>
    public bool TipsDone { get; init; }
    public string? Drive { get; init; }
    public WindowPlace? Window { get; init; }

    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run", RunName = "Event Horizon";

    /// <summary>Kept by Windows, not in the settings file, so it is always what Windows will really do. Off unless the person turns it on.</summary>
    public static bool StartsWithWindows
    {
        get { using var k = Registry.CurrentUser.OpenSubKey(RunKey); return k?.GetValue(RunName) is string; }
        set
        {
            using var k = Registry.CurrentUser.CreateSubKey(RunKey);
            if (value) k.SetValue(RunName, $"\"{Environment.ProcessPath}\" --quiet"); else k.DeleteValue(RunName, throwOnMissingValue: false);
        }
    }

    static readonly JsonSerializerOptions Pretty = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    public static Settings Load(string path)
    {
        try { return JsonSerializer.Deserialize<Settings>(File.ReadAllBytes(path), Pretty) ?? new(); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException) { return new(); }
    }

    public void Save(string path)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllBytes(path + ".new", JsonSerializer.SerializeToUtf8Bytes(this, Pretty));
        File.Move(path + ".new", path, true);
    }
}
