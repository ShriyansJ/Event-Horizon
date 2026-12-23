using EventHorizon.Core.Index;

namespace EventHorizon.Core.Classify;

/// <summary>
/// Gives every row a category. Where something is kept decides first (a video file inside a game is part of the game), its type
/// second. A folder takes the category that most of its bytes belong to.
/// </summary>
public static class Classifier
{
    enum Zone : byte { Inherit, ByType, Personal, Games, Apps, Other }

    /// <summary>Folders that hold games even though no shop lists them. Matched anywhere outside Windows and Program Files.</summary>
    static readonly HashSet<string> GameFolders = new(StringComparer.OrdinalIgnoreCase)
    {
        ".minecraft", ".lunarclient", ".tlauncher", ".technic", ".feather", "curseforge", "PrismLauncher", "MultiMC", "ModrinthApp", "ATLauncher", "Badlion Client",
        "Riot Games", "Epic Games", "XboxGames", "SteamLibrary", "GOG Games", "GOG Galaxy", "EA Games", "Origin Games", "Ubisoft Game Launcher", "Battle.net", "Rockstar Games",
        "Roblox", "FortniteGame", "VALORANT", "osu!", "Saved Games", "My Games", "Games", "Dolphin Emulator", "yuzu", "Ryujinx", "RPCS3", "PCSX2",
    };

    /// <summary>Set for rows where the rules change; everything below follows until the next change.</summary>
    public static void Assign(DriveIndex x, KnownPlaces known)
    {
        int n = x.Length;
        var zone = new Zone[n];
        zone[0] = Zone.ByType;
        void Mark(string? path, Zone z) { if (path is not null && x.Find(path) is > 0 and var i) zone[i] = z; }

        for (int c = x.FirstChild(0), end = c + x.ChildCount(0); c < end; c++)
        {
            string name = x.Name(c);
            if (x.Has(c, NodeFlags.System) || name.StartsWith('$') || name is "Recovery" or "PerfLogs" or "ESD" or "Windows" or "Drivers" || name.StartsWith("Windows.old", StringComparison.OrdinalIgnoreCase)) zone[c] = Zone.Other;
        }
        foreach (var p in known.ProgramFiles) Mark(p, Zone.Apps);
        Mark(known.ProgramData, Zone.Apps);
        Mark(known.Windows, Zone.Other);
        // every profile on the PC, not only the one signed in
        if (x.Find(Path.GetDirectoryName(known.Profile) ?? "") is > 0 and var users)
            for (int u = x.FirstChild(users), end = u + x.ChildCount(users); u < end; u++)
                for (int c = x.FirstChild(u), last = c + x.ChildCount(u); c < last; c++)
                {
                    if (!x.IsFolder(c)) continue;
                    string name = x.Name(c);
                    if (name.StartsWith('.')) zone[c] = Zone.Apps;
                    else if (name.Equals("AppData", StringComparison.OrdinalIgnoreCase))
                    {
                        zone[c] = Zone.Apps;
                        if (x.Find(Path.Join(x.Path(c), "Local", "Temp")) is > 0 and var temp) zone[temp] = Zone.Other;
                    }
                }
        // in Videos or Documents a folder called "VALORANT" holds recordings of a game, not the game
        foreach (var f in known.UserFolders) if (!f.Equals(known.OneDrive, StringComparison.OrdinalIgnoreCase)) Mark(f, Zone.Personal);
        foreach (var p in known.Installed.Values) Mark(p.Path, p.Kind == PlaceKind.Game ? Zone.Games : Zone.Apps);
        foreach (var p in known.GameLibraries) Mark(p, Zone.Games);

        // an old copy of Windows on another disk is still Windows, not somebody's files
        for (int i = 1; i < n; i++)
            if (x.IsFolder(i) && x.Parent(i) != 0 && (x.NameIs(i, "System32"u8) && x.Size(i) > 100L << 20 || x.Size(i) > 1L << 30 && x.Name(i).StartsWith("Windows.old", StringComparison.OrdinalIgnoreCase)))
            {
                int w = x.NameIs(i, "System32"u8) ? x.Parent(i) : i;
                if (zone[w] == Zone.Inherit) zone[w] = Zone.Other;
            }

        // one pass down: a row's parent always comes first
        var ordinal = new int[n];
        int folders = 0;
        for (int i = 0; i < n; i++)
        {
            bool folder = x.IsFolder(i);
            if (folder) ordinal[i] = folders++;
            if (i == 0) continue;
            var z = zone[i];
            if (z == Zone.Inherit) z = zone[x.Parent(i)];
            if (folder && z is Zone.ByType or Zone.Apps && x.Size(i) > 1 << 20 && zone[x.Parent(i)] != Zone.Other && GameFolders.Contains(x.Name(i))) z = Zone.Games;
            zone[i] = z;
            if (z is Zone.ByType or Zone.Personal) x.FlagsOf[i] |= NodeFlags.Personal; else x.FlagsOf[i] &= ~NodeFlags.Personal;
        }
        // and one pass up, adding each file to its folder
        var tally = new long[folders * 7];
        for (int i = n - 1; i > 0; i--)
        {
            int up = ordinal[x.Parent(i)] * 7;
            if (x.IsFolder(i))
            {
                int at = ordinal[i] * 7, best = 6;
                long most = 0;
                for (int c = 0; c < 7; c++) { long v = tally[at + c]; tally[up + c] += v; if (v > most) { most = v; best = c; } }
                x.CategoryOf[i] = (byte)(most > 0 ? best : (int)ByZone(zone[i]));
            }
            else
            {
                byte c = (byte)(zone[i] is Zone.ByType or Zone.Personal ? FileTypes.Of(Path.GetExtension(x.Name(i).AsSpan())) : ByZone(zone[i]));
                x.CategoryOf[i] = c;
                tally[up + c] += x.Size(i);
            }
        }
        x.CategoryOf[0] = (byte)Category.Other;
        tally.AsSpan(0, 7).CopyTo(x.ByCategory);
    }

    static Category ByZone(Zone z) => z switch { Zone.Games => Category.Games, Zone.Apps => Category.Apps, _ => Category.Other };
}
