using System.Globalization;
using System.Text.RegularExpressions;
using EventHorizon.Core.Classify;

namespace EventHorizon.Core.Search;

/// <summary>A part of the question that was understood as something other than a name. Shown to the person, who can turn it back into plain text.</summary>
/// <param name="Said">The words it came from.</param>
public sealed record Chip(string Said, string Label);

/// <summary>
/// What someone typed, understood. "videos over 5 GB I haven't changed in a year" becomes a kind, a size and an age. Anything
/// left over is looked for in names.
/// </summary>
public sealed partial class Query
{
    public List<string> Terms { get; } = [];
    public List<Chip> Chips { get; } = [];
    public Category? Kind { get; private set; }
    public HashSet<string>? Extensions { get; private set; }
    public bool? Folders { get; private set; }
    public long Least { get; private set; }
    public long Most { get; private set; } = long.MaxValue;
    /// <summary>At least this many days since it changed.</summary>
    public int Older { get; private set; }
    /// <summary>At most this many days since it changed.</summary>
    public int Newer { get; private set; } = int.MaxValue;
    public string? Place { get; private set; }
    public string? Drive { get; private set; }
    public bool Duplicates { get; private set; }
    public bool IsEmpty => Terms.Count == 0 && Chips.Count == 0;

    string _rest = "";

    /// <param name="literal">Words the person wants taken as they are.</param>
    /// <param name="unit">1024 when sizes are shown the way File Explorer shows them, else 1000.</param>
    public static Query Parse(string text, IReadOnlyCollection<string>? literal = null, int unit = 1024, DateTime? today = null)
    {
        var q = new Query { _rest = " " + text.Replace('’', '\'').Trim() + " " };
        foreach (Match m in Quoted().Matches(q._rest)) q.Terms.Add(m.Groups[1].Value);
        q._rest = Quoted().Replace(q._rest, " ");
        foreach (var word in literal ?? [])
            if (q._rest.IndexOf(word, StringComparison.OrdinalIgnoreCase) is >= 0 and var at) { q._rest = q._rest.Remove(at, word.Length); q.Terms.AddRange(word.Split(' ', StringSplitOptions.RemoveEmptyEntries)); }

        var day = today ?? DateTime.Now;
        // ages first: "over a year" is a time, "over 5 GB" a size, and only the unit tells them apart
        q.Take(OlderThan(), m => { q.Older = Span(m); return "Not changed for " + Words(m); });
        q.Take(NewerThan(), m => { q.Newer = Span(m); return "Changed in the last " + Words(m); });
        q.Take(Recent(), m =>
        {
            (q.Newer, string say) = m.Groups[1].Value.ToLowerInvariant() switch
            {
                "today" => (0, "Changed today"), "yesterday" => (1, "Changed since yesterday"), "this week" => (7, "Changed this week"), "this month" => (31, "Changed this month"), "this year" => (day.DayOfYear, "Changed this year"), _ => (30, "Changed recently"),
            };
            return say;
        });
        q.Take(YearWord(), m =>
        {
            int year = int.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture);
            int start = Math.Max(0, (day - new DateTime(year, 1, 1)).Days), end = Math.Max(0, (day - new DateTime(year + 1, 1, 1)).Days);
            switch (m.Groups[1].Value.ToLowerInvariant())
            {
                case "since": case "after": q.Newer = start; return $"Changed since {year}";
                case "before": q.Older = start; return $"Not changed since {year}";
                default: (q.Newer, q.Older) = (start, end); return $"Last changed in {year}";
            }
        });
        q.Take(Between(), m => { q.Least = Bytes(m.Groups[1].Value, m.Groups[3].Value, unit); q.Most = Bytes(m.Groups[2].Value, m.Groups[3].Value, unit); return $"{m.Groups[1].Value} to {m.Groups[2].Value} {m.Groups[3].Value.ToUpperInvariant()}"; });
        q.Take(SmallerThan(), m => { q.Most = Bytes(m.Groups[1].Value, m.Groups[2].Value, unit); return "Under " + Size(m); });
        q.Take(BiggerThan(), m => { q.Least = Bytes(m.Groups[1].Value, m.Groups[2].Value, unit); return "Over " + Size(m); });
        q.Take(BigWord(), _ => { q.Least = Math.Max(q.Least, (long)Math.Pow(unit, 3)); return "Over 1 GB"; });
        q.Take(OnDrive(), m => { q.Drive = m.Groups[1].Value.ToUpperInvariant() + ":\\"; return "On " + q.Drive[..2]; });
        q.Take(InPlace(), m => { q.Place = m.Groups[1].Value.ToLowerInvariant(); return "In " + char.ToUpperInvariant(q.Place[0]) + q.Place[1..]; });
        q.Take(DuplicateWord(), _ => { q.Duplicates = true; return "Has an identical copy"; });
        q.Take(Extension(), m =>
        {
            string ext = m.Groups[1].Success ? m.Groups[1].Value : m.Groups[2].Value;
            (q.Extensions ??= new(StringComparer.OrdinalIgnoreCase)).Add(ext);
            q.Folders = false;
            return ext.ToUpperInvariant() + " files";
        }, many: true);
        q.Take(KindWord(), m => q.Of(m.Groups[1].Value.ToLowerInvariant()));
        q.Take(FolderWord(), _ => { q.Folders = true; return "Folders"; });

        bool asked = q.Chips.Count > 0;
        foreach (var w in q._rest.Split([' ', ',', '?', '!'], StringSplitOptions.RemoveEmptyEntries))
            if (!asked || !Small.Contains(w)) q.Terms.Add(w);
        return q;
    }

    string? Of(string word)
    {
        (Category? kind, string? label, string? ext) = word switch
        {
            "video" or "videos" or "movie" or "movies" or "film" or "films" or "clips" => (Category.Video, "Videos", null),
            "image" or "images" or "photo" or "photos" or "picture" or "pictures" => (Category.Image, "Images", null),
            "document" or "documents" or "docs" => (Category.Document, "Documents", null),
            "archive" or "archives" or "zips" => (Category.Archive, "Archives", null),
            "game" or "games" => (Category.Games, "Games", null),
            "app" or "apps" or "application" or "applications" or "program" or "programs" => (Category.Apps, "Applications", null),
            "music" or "songs" or "audio" => (null, "Audio", "mp3 wav flac aac m4a ogg opus wma aiff"),
            "pdfs" => (null, "PDF files", "pdf"),
            "installers" or "installer" => (null, "Installers", "exe msi msixbundle"),
            _ => ((Category?)null, (string?)null, (string?)null),
        };
        if (label is null) return null;
        Kind = kind;
        if (ext is not null) { Extensions = new(ext.Split(' '), StringComparer.OrdinalIgnoreCase); Folders = false; }
        return label;
    }

    void Take(Regex pattern, Func<Match, string?> use, bool many = false)
    {
        while (pattern.Match(_rest) is { Success: true } m)
        {
            if (use(m) is not { } label) return;
            Chips.Add(new Chip(m.Value.Trim(), label));
            _rest = _rest.Remove(m.Index, m.Length).Insert(m.Index, " ");
            if (!many) return;
        }
    }

    static readonly HashSet<string> Small = new("i i've my me the a an that which who are is was were be been and or with of all any show find list get give files file not in on to for from have has haven't hasn't it its some them those these please everything stuff things than touched changed used opened modified older newer ago old".Split(' '), StringComparer.OrdinalIgnoreCase);

    static int Number(string s) => s.ToLowerInvariant() switch
    {
        "" or "a" or "an" or "one" => 1, "two" or "couple of" or "a couple of" => 2, "three" or "few" or "a few" => 3, "four" => 4, "five" => 5, "six" => 6, "seven" => 7, "eight" => 8, "nine" => 9, "ten" => 10, "twelve" => 12,
        var n => int.TryParse(n, CultureInfo.InvariantCulture, out int v) ? v : 1,
    };

    static int Span(Match m) => (int)Math.Min(100_000, (long)Number(m.Groups["n"].Value) * m.Groups["u"].Value.ToLowerInvariant()[0] switch { 'd' => 1, 'w' => 7, 'm' => 30, _ => 365 });

    static string Words(Match m)
    {
        int n = Number(m.Groups["n"].Value);
        string u = m.Groups["u"].Value.ToLowerInvariant();
        return n == 1 ? (m.Groups["n"].Length == 0 ? u : "1 " + u) : $"{n} {u}s";
    }

    static long Bytes(string number, string u, int unit) =>
        (long)Math.Min(1e18, double.Parse(number.Replace(',', '.'), CultureInfo.InvariantCulture) * Math.Pow(unit, char.ToLowerInvariant(u[0]) switch { 'k' => 1, 'm' => 2, 'g' => 3, 't' => 4, _ => 0 }));

    static string Size(Match m) => $"{m.Groups[1].Value} {char.ToUpperInvariant(m.Groups[2].Value[0])}B";

    const string N = @"(?<n>\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|a few|few|a couple of|couple of)?\s*(?<u>day|week|month|year)s?";
    const string Z = @"(\d+(?:[.,]\d+)?)\s*(kb|mb|gb|tb|kilobytes?|megabytes?|gigabytes?|terabytes?|gigs?|[kmgt])\b";

    [GeneratedRegex("\"([^\"]+)\"")] private static partial Regex Quoted();
    [GeneratedRegex(@"\b(?:(?:(?:i|we)\s+)?(?:have\s*n'?o?t|haven't|havent|has\s+not|hasn't|hasnt|not|never|didn't|didnt)\s+(?:been\s+)?(?:touched|changed|used|opened|modified|edited|played)\s+(?:it\s+|them\s+)?(?:in|for|since)?\s*(?:over\s+|more\s+than\s+|at\s+least\s+|the\s+last\s+|the\s+past\s+)?|(?:un(?:touched|used|changed|opened))\s+(?:in|for)\s+(?:over\s+|more\s+than\s+)?|older\s+than\s+|more\s+than\s+|over\s+)" + N + @"\b(?:\s+(?:old|ago))?", RegexOptions.IgnoreCase)] private static partial Regex OlderThan();
    [GeneratedRegex(@"\b(?:(?:changed|modified|added|downloaded|created|made)\s+)?(?:(?:in|from|within|during)\s+)?(?:(?:the\s+|my\s+)?(?:last|past)\s+|newer\s+than\s+|less\s+than\s+)" + N + @"\b(?:\s+(?:old|ago))?", RegexOptions.IgnoreCase)] private static partial Regex NewerThan();
    [GeneratedRegex(@"\b(?:(?:changed|modified|added|downloaded|created|from)\s+)?(today|yesterday|this week|this month|this year|recently|recent)\b", RegexOptions.IgnoreCase)] private static partial Regex Recent();
    [GeneratedRegex(@"\b(since|after|before|from|in)\s+((?:19|20)\d\d)\b", RegexOptions.IgnoreCase)] private static partial Regex YearWord();
    [GeneratedRegex(@"\bbetween\s+(\d+(?:[.,]\d+)?)\s*(?:[kmgt]b?)?\s+(?:and|to)\s+(\d+(?:[.,]\d+)?)\s*(kb|mb|gb|tb)\b", RegexOptions.IgnoreCase)] private static partial Regex Between();
    [GeneratedRegex(@"(?:\b(?:under|below|less\s+than|smaller\s+than|at\s+most|up\s+to)\s*|<=?\s*)" + Z, RegexOptions.IgnoreCase)] private static partial Regex SmallerThan();
    [GeneratedRegex(@"(?:\b(?:over|above|more\s+than|bigger\s+than|larger\s+than|greater\s+than|at\s+least)\s*|>=?\s*|(?<=\s))" + Z + @"\+?", RegexOptions.IgnoreCase)] private static partial Regex BiggerThan();
    [GeneratedRegex(@"\b(?:big|large|huge|biggest|largest)\b", RegexOptions.IgnoreCase)] private static partial Regex BigWord();
    [GeneratedRegex(@"\b(?:on|in)\s+(?:my\s+|the\s+)?([a-z])(?::\\?|\s+drive)(?=\s)(?:\s+drive)?", RegexOptions.IgnoreCase)] private static partial Regex OnDrive();
    [GeneratedRegex(@"\b(?:in|from|inside)\s+(?:my\s+|the\s+)?(downloads|documents|desktop|pictures|videos|music|onedrive|appdata|temp)(?:\s+folder)?\b", RegexOptions.IgnoreCase)] private static partial Regex InPlace();
    [GeneratedRegex(@"\b(?:duplicates?|duplicated|identical)\b", RegexOptions.IgnoreCase)] private static partial Regex DuplicateWord();
    [GeneratedRegex(@"(?<=\s)\*?\.([a-z0-9]{1,8})(?=\s)(?:\s+files?\b)?|(?<=\s)(pdf|mp4|mkv|mov|zip|rar|iso|exe|png|jpg|psd|mp3|wav|docx|jar|dll)\s+files?\b", RegexOptions.IgnoreCase)] private static partial Regex Extension();
    [GeneratedRegex(@"(?<=\s)(videos?|movies?|films?|clips|images?|photos?|pictures?|documents?|docs|archives?|zips|games?|apps?|applications?|programs?|music|songs|audio|pdfs|installers?)(?=\s)(?:\s+files?\b)?", RegexOptions.IgnoreCase)] private static partial Regex KindWord();
    [GeneratedRegex(@"(?<=\s)(?:folders?|directories)(?=\s)", RegexOptions.IgnoreCase)] private static partial Regex FolderWord();
}
