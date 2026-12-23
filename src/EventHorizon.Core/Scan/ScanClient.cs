using System.Diagnostics;
using System.Text;

namespace EventHorizon.Core.Scan;

/// <summary>Runs <see cref="ScanHost"/> in a process of its own, so a scan can never slow the picture down, and its memory is all given back.</summary>
public sealed class ScanClient(string exe, string? firstArgument = null)
{
    static readonly HashSet<Process> Running = [];

    /// <summary>Waits until no scanner is left, because an update cannot replace a program that still runs. They have been told to stop.</summary>
    public static void WaitForAll(TimeSpan most)
    {
        var until = DateTime.UtcNow + most;
        while (true)
        {
            lock (Running)
            {
                if (Running.Count == 0) return;
                if (DateTime.UtcNow > until) { foreach (var p in Running) try { p.Kill(); p.WaitForExit(2000); } catch (Exception e) when (e is InvalidOperationException or System.ComponentModel.Win32Exception) { /* it has ended by itself */ } return; }
            }
            Thread.Sleep(50);
        }
    }

    /// <returns>The last line: <c>saved</c>, <c>done</c>, <c>cancelled</c> or <c>failed</c>.</returns>
    public async Task<ScanLine> Run(string mode, object order, Action<ScanLine> line, CancellationToken cancel)
    {
        var start = new ProcessStartInfo(exe) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true, StandardOutputEncoding = new UTF8Encoding(false), StandardInputEncoding = new UTF8Encoding(false) };
        if (firstArgument is not null) start.ArgumentList.Add(firstArgument);
        start.ArgumentList.Add(mode);
        using var p = Process.Start(start) ?? throw new IOException("The scanner did not start.");
        lock (Running) Running.Add(p);
        try { return await Follow(p, order, line, cancel); } finally { lock (Running) Running.Remove(p); }
    }

    static async Task<ScanLine> Follow(Process p, object order, Action<ScanLine> line, CancellationToken cancel)
    {
        void Tell(string s) { try { p.StandardInput.WriteLine(s); p.StandardInput.Flush(); } catch (Exception e) when (e is IOException or InvalidOperationException) { /* it has ended by itself */ } }
        Tell(Json.Write(order));
        using var stop = cancel.Register(() => Tell("cancel"));
        var last = new ScanLine("failed") { Text = "The scanner stopped without finishing." };
        while (await p.StandardOutput.ReadLineAsync(CancellationToken.None) is { } text)
        {
            ScanLine? l;
            try { l = System.Text.Json.JsonSerializer.Deserialize<ScanLine>(text, Json.Options); } catch (System.Text.Json.JsonException) { continue; }
            if (l is null) continue;
            if (l.T is "saved" or "done" or "cancelled" or "failed") last = l; else line(l);
        }
        try { p.StandardInput.Close(); } catch (IOException) { }
        if (!p.WaitForExit(5000)) p.Kill();
        return last;
    }
}
