namespace EventHorizon.Core.Index;

[Flags]
public enum NodeFlags : ushort
{
    None = 0,
    Folder = 1,
    Hidden = 2,
    System = 4,
    /// <summary>A junction or symbolic link. Listed, never followed, counted as nothing.</summary>
    Link = 8,
    /// <summary>Kept online by OneDrive or similar. Never opened, because that would download it.</summary>
    OnlineOnly = 16,
    /// <summary>Another name for a file that is already counted elsewhere.</summary>
    ExtraName = 32,
    /// <summary>Windows would not let this folder be read.</summary>
    Denied = 64,
    /// <summary>Recycled or moved from inside the app since the scan.</summary>
    Removed = 128,
    /// <summary>Somewhere a person keeps their own things, as opposed to a folder that Windows, a program or a game looks after.</summary>
    Personal = 256,
}
