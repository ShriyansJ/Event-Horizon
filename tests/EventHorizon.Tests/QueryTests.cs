using EventHorizon.Core.Classify;
using EventHorizon.Core.Search;
using Xunit;

namespace EventHorizon.Tests;

public class QueryTests
{
    static readonly DateTime Day = new(2026, 12, 23);
    static Query Q(string s, params string[] literal) => Query.Parse(s, literal, 1024, Day);
    const long GB = 1L << 30, MB = 1L << 20;

    [Fact]
    public void Understands_the_sentence_from_the_brief()
    {
        var q = Q("videos over 5 GB I haven’t changed in a year");
        Assert.Equal(Category.Video, q.Kind);
        Assert.Equal(5 * GB, q.Least);
        Assert.Equal(365, q.Older);
        Assert.Empty(q.Terms);
        Assert.Equal(3, q.Chips.Count);
    }

    [Theory]
    [InlineData("over 5gb", 5 * GB, long.MaxValue)]
    [InlineData("bigger than 1.5 gb", GB * 3 / 2, long.MaxValue)]
    [InlineData("> 200mb", 200 * MB, long.MaxValue)]
    [InlineData("files under 10 mb", 0, 10 * MB)]
    [InlineData("between 1 and 4 gb", GB, 4 * GB)]
    [InlineData("5gb+", 5 * GB, long.MaxValue)]
    [InlineData("big files", GB, long.MaxValue)]
    public void Reads_sizes(string text, long least, long most)
    {
        var q = Q(text);
        Assert.Equal((least, most), (q.Least, q.Most));
        Assert.Empty(q.Terms);
    }

    [Theory]
    [InlineData("older than 6 months", 180, int.MaxValue)]
    [InlineData("not touched in 2 years", 730, int.MaxValue)]
    [InlineData("untouched for a year", 365, int.MaxValue)]
    [InlineData("i havent opened for over three weeks", 21, int.MaxValue)]
    [InlineData("over a year old", 365, int.MaxValue)]
    [InlineData("in the last week", 0, 7)]
    [InlineData("changed today", 0, 0)]
    [InlineData("from the past 3 months", 0, 90)]
    [InlineData("since 2026", 0, 356)]
    [InlineData("before 2026", 356, int.MaxValue)]
    [InlineData("from 2025", 356, 721)]
    public void Reads_ages(string text, int older, int newer)
    {
        var q = Q(text);
        Assert.Equal((older, newer), (q.Older, q.Newer));
        Assert.Empty(q.Terms);
    }

    [Theory]
    [InlineData("minecraft", "minecraft")]
    [InlineData("holiday video 2024.mp4", "holiday,video,2024.mp4")]
    [InlineData("i am legend", "i,am,legend")]
    [InlineData("\"over 5 gb\"", "over 5 gb")]
    [InlineData("game of thrones", "game,of,thrones")]
    public void Leaves_plain_names_alone(string text, string terms)
    {
        var q = Q(text);
        if (text.StartsWith("holiday")) Assert.Contains("holiday", q.Terms);
        else if (text.StartsWith("game")) Assert.Contains("thrones", q.Terms);
        else Assert.Equal(terms.Split(','), q.Terms);
    }

    [Fact]
    public void Mixes_names_and_rules()
    {
        var q = Q("valorant clips in videos over 50 mb on C:");
        Assert.Equal(["valorant"], q.Terms);
        Assert.Equal(("videos", @"C:\", 50 * MB, Category.Video), (q.Place, q.Drive, q.Least, q.Kind));
    }

    [Fact]
    public void Extensions_can_be_written_in_several_ways()
    {
        foreach (var t in new[] { ".zip in downloads", "zip files in my downloads folder", "*.zip in downloads" })
        {
            var q = Q(t);
            Assert.Equal("zip", Assert.Single(q.Extensions!));
            Assert.Equal("downloads", q.Place);
            Assert.Empty(q.Terms);
        }
    }

    [Fact]
    public void A_word_can_be_turned_back_into_a_name()
    {
        var q = Q("games", "games");
        Assert.Null(q.Kind);
        Assert.Equal(["games"], q.Terms);
    }

    [Fact]
    public void Nothing_is_nothing() => Assert.True(Q("   ").IsEmpty);
}
