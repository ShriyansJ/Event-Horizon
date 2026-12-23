using System.Buffers.Binary;
using Microsoft.Win32;

namespace EventHorizon.Core.Classify;

/// <summary>
/// When programs were last opened. Windows notes this for the Start menu, for whatever is opened from the desktop, the taskbar or
/// File Explorer. The notes are only read here, and never leave this PC.
/// </summary>
public sealed class LastUse
{
    /// <summary>Folders Windows writes as a number instead of a path.</summary>
    static readonly Dictionary<string, Environment.SpecialFolder> Folders = new(StringComparer.OrdinalIgnoreCase)
    {
        ["{6D809377-6AF0-444B-8957-A3773F02200E}"] = Environment.SpecialFolder.ProgramFiles, ["{7C5A40EF-A0FB-4BFC-874A-C0F2E0B9FA8E}"] = Environment.SpecialFolder.ProgramFilesX86,
        ["{905E63B6-C1BF-494E-B29C-65B732D3D21A}"] = Environment.SpecialFolder.ProgramFiles, ["{F38BF404-1D43-42F2-9305-67DE0B28FC23}"] = Environment.SpecialFolder.Windows,
        ["{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}"] = Environment.SpecialFolder.System, ["{D65231B0-B2F1-4857-A4CE-A8E7C6EA7D27}"] = Environment.SpecialFolder.SystemX86,
    };

    readonly List<(string Path, DateTime When)> _files = [];
    readonly List<(string Id, DateTime When)> _ids = [];

    public LastUse(IEnumerable<(string Name, DateTime When)> notes)
    {
        foreach (var (name, when) in notes)
        {
            string n = name;
            if (n.StartsWith('{') && n.IndexOf('}') is > 0 and var end && Folders.TryGetValue(n[..(end + 1)], out var f)) n = Environment.GetFolderPath(f) + n[(end + 1)..];
            if (Path.IsPathFullyQualified(n)) { if (!IsRemover(n)) _files.Add((n, when)); } else _ids.Add((n, when));
        }
    }

    /// <summary>Running the uninstaller of something is not using it.</summary>
    static bool IsRemover(string path) => Path.GetFileName(path) is var n && (n.StartsWith("unins", StringComparison.OrdinalIgnoreCase) || n.Contains("uninstall", StringComparison.OrdinalIgnoreCase));

    /// <summary>False when Windows was told not to keep these notes, so that nothing can be said.</summary>
    public bool Knows => _files.Count + _ids.Count > 0;

    public static LastUse Read()
    {
        var notes = new List<(string, DateTime)>();
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Explorer\UserAssist\{CEBFF5CD-ACE2-4F4F-9178-9926F41749EA}\Count");
            foreach (var name in key?.GetValueNames() ?? [])
                if (key!.GetValue(name) is byte[] { Length: >= 68 } b && BinaryPrimitives.ReadInt64LittleEndian(b.AsSpan(60)) is > 0 and var t && t < DateTime.MaxValue.ToFileTimeUtc()) notes.Add((Turned(name), DateTime.FromFileTimeUtc(t)));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.SecurityException) { /* then nothing is known */ }
        return new LastUse(notes);
    }

    /// <summary>Windows writes these names with every letter moved thirteen places.</summary>
    public static string Turned(string s) => string.Create(s.Length, s, static (to, from) =>
    {
        for (int i = 0; i < from.Length; i++) to[i] = from[i] switch { >= 'a' and <= 'z' and var c => (char)('a' + (c - 'a' + 13) % 26), >= 'A' and <= 'Z' and var c => (char)('A' + (c - 'A' + 13) % 26), var c => c };
    });

    static string Letters(string s) => string.Concat(s.Where(char.IsLetterOrDigit)).ToLowerInvariant();

    /// <summary>The last time it was opened, or null when there is no sign of that.</summary>
    public DateTime? Of(Place p)
    {
        DateTime? last = p.PlayedUtc;
        void Seen(DateTime t) { if (last is null || t > last) last = t; }
        string inside = p.Path.TrimEnd('\\') + "\\";
        foreach (var (path, when) in _files) if (path.StartsWith(inside, StringComparison.OrdinalIgnoreCase)) Seen(when);
        string name = Letters(p.Name);
        // a Store app is noted by its family, and changes folder with every update
        string? family = p.Kind == PlaceKind.StoreApp && p.Remove?.Split('_') is { Length: > 2 } parts ? parts[0] + "_" + parts[^1] : null;
        string? steam = p.Remove is { } r && r.StartsWith("steam://uninstall/", StringComparison.OrdinalIgnoreCase) ? "steam://rungameid/" + r[18..] : null;
        foreach (var (id, when) in _ids)
        {
            if (family is not null) { if (id.StartsWith(family, StringComparison.OrdinalIgnoreCase)) Seen(when); continue; }
            if (steam is not null && id.Equals(steam, StringComparison.OrdinalIgnoreCase)) { Seen(when); continue; }
            // "Valve.Steam.Client" and "Chrome" are the names programs give themselves. Taking one too many only means that it is suggested less
            string k = Letters(id);
            if (name.Length >= 4 && k.Contains(name) || k.Length >= 5 && name.Contains(k)) Seen(when);
        }
        return last;
    }
}
