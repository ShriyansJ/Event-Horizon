using EventHorizon.Core.Classify;

namespace EventHorizon.Core.Files;

public enum Guard
{
    /// <summary>A person's own file.</summary>
    Free,
    /// <summary>Belongs to a program that may miss it. Allowed, but always asked about first.</summary>
    Ask,
    /// <summary>Not from here.</summary>
    No,
}

/// <param name="Why"><c>windows</c>, <c>program</c>, <c>place</c>, <c>self</c> or <c>keep</c>.</param>
public readonly record struct Ruling(Guard Guard, string Why, string Text)
{
    public static readonly Ruling Free = new(Guard.Free, "", "");
}

/// <summary>
/// What may be deleted or moved. Every action goes through here, below the interface, so no screen can forget to check.
/// </summary>
public sealed class Protection(KnownPlaces known, string? own = null, KeepList? keep = null)
{
    /// <summary>What the person wants to keep.</summary>
    public KeepList Keep { get; } = keep ?? KeepList.Empty;
    public Protection With(KnownPlaces fresh) => new(fresh, own, Keep);
    public Protection With(KeepList list) => new(known, own, list);

    static bool Same(string a, string b) => a.Equals(b, StringComparison.OrdinalIgnoreCase);
    static bool Under(string path, string folder) => path.Length > folder.TrimEnd('\\').Length && path.StartsWith(folder.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase);
    /// <summary>True when deleting <paramref name="path"/> would take <paramref name="folder"/> with it.</summary>
    static bool Holds(string path, string folder) => Same(path, folder) || Under(folder, path);

    public Ruling Check(string path)
    {
        if (!System.IO.Path.IsPathFullyQualified(path) || path.StartsWith(@"\\", StringComparison.Ordinal)) return new(Guard.No, "place", "Only files on this PC can be changed from here.");
        path = System.IO.Path.GetFullPath(path).TrimEnd('\\');
        if (path.Length <= 2) return new(Guard.No, "place", "A whole drive cannot be deleted from here.");
        string name = System.IO.Path.GetFileName(path), top = path[3..].Split('\\')[0];

        if (own is not null && (Same(path, own) || Under(path, own))) return new(Guard.No, "self", "Event Horizon needs this to run.");
        if (Same(top, "$Recycle.Bin")) return new(Guard.No, "windows", "This is the Recycle Bin itself. Empty it from Recently Deleted.");
        if (Holds(path, known.Windows) || Under(path, known.Windows)) return new(Guard.No, "windows", "This is part of Windows.");
        if (top.StartsWith('$') || Same(top, "System Volume Information") || Same(top, "Recovery") || Same(top, "Boot") || Same(top, "EFI")
            || path.Length == 3 + top.Length && name.ToLowerInvariant() is ("pagefile.sys" or "hiberfil.sys" or "swapfile.sys" or "bootmgr" or "bootnxt" or "dumpstack.log.tmp"))
            return new(Guard.No, "windows", "Windows needs this.");

        foreach (var f in known.ProgramFiles)
            if (Holds(path, f) || Under(path, f)) return new(Guard.No, "program", known.Owner(path) is { } o ? $"{o.Name} is an installed program. Use Uninstall instead." : "This belongs to an installed program.");
        if (Same(top, "Program Files") || Same(top, "Program Files (x86)")) return new(Guard.No, "program", "This belongs to an installed program.");
        if (known.Installed.TryGetValue(path, out var place)) return new(Guard.No, "program", $"{place.Name} is an installed program. Use Uninstall instead.");
        foreach (var p in known.Installed.Values)
            if (Under(p.Path, path)) return new(Guard.No, "program", $"{p.Name} is installed inside this folder.");
        var owner = known.Owner(path);
        if (owner is not null && owner.Kind != PlaceKind.App) return new(Guard.No, "program", $"This is part of {owner.Name}. Use Uninstall instead.");

        // the folders Windows and programs expect to find
        foreach (var f in known.UserFolders.Append(known.Profile).Append(known.ProgramData).Append(known.Temp).Append(known.Local).Append(known.Roaming).Append(known.Local + "Low").Append(System.IO.Path.Join(known.Local, "Programs")).Append(System.IO.Path.Join(known.Local, "Packages")).Append(System.IO.Path.Join(known.Local, "Microsoft")).Append(System.IO.Path.Join(known.Roaming, "Microsoft")))
            if (Holds(path, f)) return new(Guard.No, "place", $"{System.IO.Path.GetFileName(f)} is a folder Windows expects to find. You can delete what is inside it.");
        foreach (var g in known.GameLibraries) if (Holds(path, g)) return new(Guard.No, "place", "This is a Steam library. Remove its games from Steam.");
        string? users = System.IO.Path.GetDirectoryName(known.Profile);
        if (users is not null && Under(path, users) && !Under(path, known.Profile)) return new(Guard.No, "place", "This belongs to another person who uses this PC.");

        if (own is not null && Holds(path, own)) return new(Guard.No, "self", "Event Horizon is inside this folder.");

        if (Keep.Has(path)) return new(Guard.Ask, "keep", "You put this on your keep list.");
        if (Keep.Inside(path) is { } kept) return new(Guard.Ask, "keep", $"{System.IO.Path.GetFileName(kept)}, which is on your keep list, is inside this folder.");

        if (Under(path, known.Temp)) return Ruling.Free;
        if (owner is not null) return new(Guard.Ask, "program", $"This is inside {owner.Name}, which may stop working without it.");
        if (Under(path, known.ProgramData) || Under(path, System.IO.Path.GetDirectoryName(known.Local)!)) return new(Guard.Ask, "program", "A program keeps this here, and may lose settings or saved data without it.");
        if (Under(path, known.Profile) && path[(known.Profile.Length + 1)..].StartsWith('.')) return new(Guard.Ask, "program", "A program keeps this here, and may lose settings or saved data without it.");
        return Ruling.Free;
    }
}
