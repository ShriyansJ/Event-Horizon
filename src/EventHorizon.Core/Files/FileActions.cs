using System.Collections.Concurrent;
using System.Runtime.InteropServices;
using EventHorizon.Core.Native;
using static EventHorizon.Core.Native.ShellApi;

namespace EventHorizon.Core.Files;

public enum Outcome
{
    Done,
    /// <summary>Some of it went and some did not.</summary>
    Partly,
    /// <summary>The rules do not allow it.</summary>
    Refused,
    /// <summary>It changed since the scan. Nothing was touched.</summary>
    Changed,
    Missing,
    /// <summary>It would not fit in the Recycle Bin, so deleting it would be permanent. Nothing was touched.</summary>
    TooBig,
    /// <summary>It would fit, but Windows would have to erase older things in the bin to make room. Nothing was touched.</summary>
    BinFull,
    InUse,
    Denied,
    Failed,
}

/// <param name="Gone">The paths that are no longer where they were.</param>
public sealed record ActionResult(Outcome Outcome, string Text, IReadOnlyList<string> Gone);

/// <param name="Bytes">What the scan said, to compare with what is there now. -1 when there is nothing to compare.</param>
public sealed record Target(string Path, long Bytes = -1, uint Modified = 0);

/// <summary>
/// The only part of the app that can change a file. Everything is checked again here, right before it happens. Deleting always
/// goes to the Recycle Bin: if Windows is about to delete something for good instead, it is stopped.
/// </summary>
public sealed class FileActions : IDisposable
{
    const uint NoConfirmation = 0x10, AllowUndo = 0x40, NoConfirmMkdir = 0x200, NoErrorUi = 0x400, Silent = 0x4, RecycleOnDelete = 0x0008_0000, ShowElevation = 0x0004_0000, EarlyFailure = 0x0010_0000;
    const uint RecycleIfPossible = 0x80;
    const int Abort = unchecked((int)0x80004004), Sharing = unchecked((int)0x80070020), AccessDenied = unchecked((int)0x80070005), Cancelled = unchecked((int)0x800704C7);

    readonly BlockingCollection<Action> _work = [];
    readonly Thread _thread;

    /// <summary>What may be touched. Replaced after a scan, when programs may have been installed or removed.</summary>
    public Protection Rules { get; set; }

    public FileActions(Protection protection)
    {
        Rules = protection;
        // the shell needs a thread of its own kind, and one at a time keeps two operations from meeting
        _thread = new Thread(() => { foreach (var a in _work.GetConsumingEnumerable()) a(); }) { IsBackground = true, Name = "file actions" };
        _thread.SetApartmentState(ApartmentState.STA);
        _thread.Start();
    }

    Task<T> Run<T>(Func<T> f)
    {
        var done = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        _work.Add(() => { try { done.SetResult(f()); } catch (Exception e) { done.SetException(e); } });
        return done.Task;
    }

    static ActionResult No(Outcome o, string text) => new(o, text, []);

    /// <summary>What is wrong with acting on these, or null.</summary>
    ActionResult? Check(IReadOnlyList<Target> targets, bool confirmed)
    {
        foreach (var t in targets)
        {
            var rule = Rules.Check(t.Path);
            if (rule.Guard == Guard.No) return No(Outcome.Refused, rule.Text);
            if (rule.Guard == Guard.Ask && !confirmed) return No(Outcome.Refused, rule.Text);
            bool folder = Directory.Exists(t.Path);
            if (!folder && !File.Exists(t.Path)) { if (targets.Count == 1) return No(Outcome.Missing, "It is no longer there. Scan again to catch up."); continue; }
            if (!folder && t.Bytes >= 0)
            {
                var f = new FileInfo(t.Path);
                if (f.Length != t.Bytes || t.Modified != 0 && Math.Abs((long)Index.Stamp.From(f.LastWriteTimeUtc) - t.Modified) > 2) return No(Outcome.Changed, "It has changed since the scan, so nothing was done. Scan again and have another look.");
            }
        }
        return null;
    }

    /// <param name="confirmed">The person has answered the question that asks about program data.</param>
    /// <param name="bytes">How much this is on disk, for checking that it fits in the bin.</param>
    /// <param name="makeRoom">The person has agreed that older things in the bin may be erased.</param>
    public Task<ActionResult> Recycle(IReadOnlyList<Target> targets, long bytes, bool confirmed, bool makeRoom, nint owner) => Run(() =>
    {
        if (Check(targets, confirmed) is { } no) return no;
        foreach (var root in targets.GroupBy(t => Path.GetPathRoot(t.Path)!, StringComparer.OrdinalIgnoreCase))
        {
            var bin = RecycleBin.Space(root.Key);
            if (bin.Off) return No(Outcome.TooBig, $"The Recycle Bin is turned off on {root.Key[..2]}, so this would be permanent.");
            if (bytes > bin.Limit) return No(Outcome.TooBig, $"The Recycle Bin on {root.Key[..2]} is not big enough for this, so deleting it would be permanent.");
            if (!makeRoom && bin.Used + bytes > bin.Limit) return No(Outcome.BinFull, "The Recycle Bin is almost full. Windows would permanently erase the oldest things in it to make room.");
        }
        return Delete(targets, AllowUndo | NoConfirmation | NoErrorUi | Silent | RecycleOnDelete | ShowElevation, recycle: true, owner);
    });

    /// <summary>For things that do not fit in the bin. Only ever called after the person has been told it is permanent.</summary>
    public Task<ActionResult> DeleteForGood(IReadOnlyList<Target> targets, nint owner) => Run(() =>
        Check(targets, confirmed: true) ?? Delete(targets, NoConfirmation | NoErrorUi | Silent | ShowElevation, recycle: false, owner));

    /// <summary>Deletes one of two identical files, after comparing them byte for byte once more.</summary>
    public async Task<ActionResult> RecycleCopy(Target copy, string keep, bool makeRoom, nint owner) =>
        await Differs(copy, keep) ?? await Recycle([copy], Math.Max(0, copy.Bytes), confirmed: false, makeRoom, owner);

    /// <summary>The same for a copy that does not fit in the bin.</summary>
    public async Task<ActionResult> DeleteCopyForGood(Target copy, string keep, nint owner) => await Differs(copy, keep) ?? await DeleteForGood([copy], owner);

    static async Task<ActionResult?> Differs(Target copy, string keep)
    {
        try
        {
            if (!File.Exists(keep)) return No(Outcome.Changed, "The copy that should stay is gone, so nothing was done.");
            if (!await Task.Run(() => Duplicates.DuplicateFinder.Identical(copy.Path, keep))) return No(Outcome.Changed, "The two files are no longer identical, so nothing was done.");
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return No(Outcome.InUse, "The files could not be compared, because a program is using one of them. Nothing was done."); }
        return null;
    }

    ActionResult Delete(IReadOnlyList<Target> targets, uint flags, bool recycle, nint owner)
    {
        var op = (IFileOperation)Activator.CreateInstance(Type.GetTypeFromCLSID(FileOperationClass)!)!;
        var sink = new Sink(recycle);
        try
        {
            op.SetOperationFlags(flags);
            if (owner != 0) op.SetOwnerWindow(owner);
            uint cookie = op.Advise(sink);
            int n = 0;
            foreach (var t in targets) if (Item(t.Path) is { } item) { op.DeleteItem(item, null); n++; }
            if (n == 0) return No(Outcome.Missing, "It is no longer there. Scan again to catch up.");
            int hr = op.PerformOperations();
            op.Unadvise(cookie);
            // trust what is on the disk over what was reported
            var gone = targets.Where(t => !File.Exists(t.Path) && !Directory.Exists(t.Path)).Select(t => t.Path).ToArray();
            if (gone.Length == targets.Count) return new(Outcome.Done, "", gone);
            if (sink.WouldBeLost) return new(gone.Length > 0 ? Outcome.Partly : Outcome.TooBig, "Windows cannot put this in the Recycle Bin, so deleting it would be permanent.", gone);
            int why = sink.Error != 0 ? sink.Error : hr;
            string text = why switch { Sharing => "A program is using it. Close the program and try again.", AccessDenied => "Windows did not allow it. The file belongs to Windows or to another account.", Cancelled or Abort => "It was cancelled.", _ => "Windows could not delete it" + (why != 0 ? $" (0x{why:X8})." : ".") };
            if (gone.Length > 0) return new(Outcome.Partly, $"{targets.Count - gone.Length} of {targets.Count} stayed, because they are in use.", gone);
            return No(why switch { Sharing => Outcome.InUse, AccessDenied => Outcome.Denied, _ => Outcome.Failed }, text);
        }
        finally { Marshal.FinalReleaseComObject(op); }
    }

    /// <summary>Moves with the normal Windows progress window, which also asks when a name is already taken.</summary>
    public Task<ActionResult> Move(IReadOnlyList<Target> targets, string folder, nint owner) => Run(() =>
    {
        if (Check(targets, confirmed: true) is { } no) return no;
        if (!Directory.Exists(folder)) return No(Outcome.Missing, "That folder is no longer there.");
        foreach (var t in targets)
        {
            if ((folder + "\\").StartsWith(t.Path.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase)) return No(Outcome.Refused, "A folder cannot be moved into itself.");
            if (string.Equals(Path.GetDirectoryName(t.Path), folder.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase)) return No(Outcome.Refused, "It is already in that folder.");
        }
        var op = (IFileOperation)Activator.CreateInstance(Type.GetTypeFromCLSID(FileOperationClass)!)!;
        try
        {
            op.SetOperationFlags(AllowUndo | NoConfirmMkdir | ShowElevation);
            if (owner != 0) op.SetOwnerWindow(owner);
            var to = Item(folder);
            if (to is null) return No(Outcome.Failed, "That folder cannot be used.");
            foreach (var t in targets) if (Item(t.Path) is { } item) op.MoveItem(item, to, null, null);
            int hr = op.PerformOperations();
            var gone = targets.Where(t => !File.Exists(t.Path) && !Directory.Exists(t.Path)).Select(t => t.Path).ToArray();
            return gone.Length == targets.Count ? new(Outcome.Done, "", gone) : gone.Length > 0 ? new(Outcome.Partly, "Not everything was moved.", gone) : No(op.GetAnyOperationsAborted() || hr is Cancelled or Abort ? Outcome.Refused : Outcome.Failed, op.GetAnyOperationsAborted() ? "" : "Windows could not move it.");
        }
        finally { Marshal.FinalReleaseComObject(op); }
    });

    public void Dispose() { _work.CompleteAdding(); _thread.Join(2000); _work.Dispose(); }

    /// <summary>Watches the operation, and stops it the moment Windows would delete something for good instead of recycling it.</summary>
    sealed class Sink(bool recycle) : IFileOperationProgressSink
    {
        public bool WouldBeLost { get; private set; }
        public int Error { get; private set; }

        public int PreDeleteItem(uint flags, IShellItem item)
        {
            if (!recycle || (flags & RecycleIfPossible) != 0) return 0;
            WouldBeLost = true;
            return Abort;
        }

        public int PostDeleteItem(uint flags, IShellItem item, int hr, nint created) { if (hr < 0 && Error == 0) Error = hr; return 0; }
        public int StartOperations() => 0;
        public int FinishOperations(int hr) => 0;
        public int PreRenameItem(uint a, IShellItem b, nint c) => 0;
        public int PostRenameItem(uint a, IShellItem b, nint c, int d, nint e) => 0;
        public int PreMoveItem(uint a, IShellItem b, IShellItem c, nint d) => 0;
        public int PostMoveItem(uint a, IShellItem b, IShellItem c, nint d, int e, IShellItem? f) => 0;
        public int PreCopyItem(uint a, IShellItem b, IShellItem c, nint d) => 0;
        public int PostCopyItem(uint a, IShellItem b, IShellItem c, nint d, int e, nint f) => 0;
        public int PreNewItem(uint a, IShellItem b, nint c) => 0;
        public int PostNewItem(uint a, IShellItem b, nint c, nint d, uint e, int f, nint g) => 0;
        public int UpdateProgress(uint a, uint b) => 0;
        public int ResetTimer() => 0;
        public int PauseTimer() => 0;
        public int ResumeTimer() => 0;
    }
}
