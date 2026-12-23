namespace EventHorizon.Core;

public sealed record DriveSpace(string Root, string Label, long Total, long Free);

/// <summary>Decides when a drive that is filling up is worth a message: once, and not again until it has had room in between.</summary>
public sealed class LowSpace
{
    readonly HashSet<string> _told = new(StringComparer.OrdinalIgnoreCase);

    /// <param name="below">Fewer free bytes than this is low.</param>
    /// <returns>The drives to tell about now.</returns>
    public IReadOnlyList<DriveSpace> Look(IEnumerable<DriveSpace> drives, long below)
    {
        var tell = new List<DriveSpace>();
        foreach (var d in drives)
        {
            // on a small drive the same number of gigabytes can be most of it, which is not low at all
            long line = Math.Min(below, d.Total / 5);
            if (d.Free >= line + line / 10) _told.Remove(d.Root);
            else if (d.Free < line && _told.Add(d.Root)) tell.Add(d);
        }
        return tell;
    }

    /// <summary>The drives inside this PC. A memory stick is allowed to be full.</summary>
    public static List<DriveSpace> Now()
    {
        var list = new List<DriveSpace>();
        foreach (var d in DriveInfo.GetDrives())
            try { if (d.DriveType == DriveType.Fixed && d.IsReady && d.TotalSize > 0 && !Native.ShellApi.IsOnlyAName(d.Name)) list.Add(new(d.Name, d.VolumeLabel, d.TotalSize, d.AvailableFreeSpace)); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { /* it has just been taken out */ }
        return list;
    }
}
