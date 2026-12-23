namespace EventHorizon.Core.Index;

/// <summary>A moment in whole seconds since 1 January 1980 (UTC). Four bytes a file instead of eight; 0 means unknown.</summary>
public static class Stamp
{
    static readonly long Zero = new DateTime(1980, 1, 1, 0, 0, 0, DateTimeKind.Utc).ToFileTimeUtc();

    public static uint FromFileTime(long fileTime) => fileTime <= Zero ? 0 : (uint)Math.Min((fileTime - Zero) / 10_000_000, uint.MaxValue);
    public static uint From(DateTime utc) => utc.Year < 1980 ? 0 : FromFileTime(utc.ToFileTimeUtc());
    public static DateTime ToUtc(uint stamp) => DateTime.FromFileTimeUtc(Zero + stamp * 10_000_000L);
    public static uint Now => From(DateTime.UtcNow);

    /// <summary>Whole days between a moment and now. Clocks can be wrong, so the future counts as today.</summary>
    public static int DaysAgo(uint stamp, uint now) => stamp == 0 ? 0 : stamp >= now ? 0 : (int)((now - stamp) / 86400);
}
