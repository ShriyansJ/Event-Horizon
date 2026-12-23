using System.Collections.Concurrent;
using EventHorizon.Core.Index;
using EventHorizon.Core.Native;

namespace EventHorizon.Core.Scan;

/// <summary>A folder while the scan is running. Its lists are set once, when it has been read, so other threads can look at any time.</summary>
public sealed class LiveFolder(LiveFolder? parent, string name)
{
    public readonly LiveFolder? Parent = parent;
    public readonly string Name = name;
    public FileAttributes Attributes;
    public uint Created, Modified;
    public bool IsLink, Denied;
    public volatile LiveFolder[]? Folders;
    public volatile LiveFile[]? Files;

    public string Path => Parent is null ? Name : System.IO.Path.Join(Parent.Path, Name);
}

public readonly record struct LiveFile(string Name, long Length, long Size, uint Created, uint Modified, FileAttributes Attributes, NodeFlags Flags);

/// <summary>
/// Reads every folder on a drive using several threads. It only ever lists: nothing is opened, changed or downloaded.
/// </summary>
public sealed class Walker
{
    readonly ConcurrentStack<LiveFolder> _todo = new();
    readonly HashSet<ulong>[] _seen = [.. Enumerable.Range(0, 64).Select(_ => new HashSet<ulong>())];
    readonly HashSet<string> _skip;
    int _pending;
    long _files, _folders, _bytes, _denied;
    volatile string _at = "";

    readonly IReadOnlyDictionary<string, string[]> _known;

    /// <param name="skip">Folders the user never wants read.</param>
    /// <param name="known">What is inside folders that Windows will not list, where that is known some other way (Store apps).</param>
    public Walker(string root, IEnumerable<string>? skip = null, IReadOnlyDictionary<string, string[]>? known = null)
    {
        _known = known ?? new Dictionary<string, string[]>();
        Root = new LiveFolder(null, root);
        _at = root;
        _skip = new HashSet<string>((skip ?? []).Select(s => s.TrimEnd('\\')), StringComparer.OrdinalIgnoreCase);
    }

    public LiveFolder Root { get; }
    public long Files => Volatile.Read(ref _files);
    public long Folders => Volatile.Read(ref _folders);
    public long Bytes => Volatile.Read(ref _bytes);
    public long Denied => Volatile.Read(ref _denied);
    public string At => _at;
    public ConcurrentBag<string> DeniedPaths { get; } = [];

    public void Run(int threads, CancellationToken cancel)
    {
        _pending = 1;
        _todo.Push(Root);
        var workers = new Thread[threads];
        for (int i = 0; i < threads; i++)
        {
            workers[i] = new Thread(() => Work(cancel)) { IsBackground = true, Name = "walk " + i, Priority = ThreadPriority.BelowNormal };
            workers[i].Start();
        }
        foreach (var w in workers) w.Join();
        if (_broke is { } e) System.Runtime.ExceptionServices.ExceptionDispatchInfo.Throw(e);
    }

    Exception? _broke;

    void Work(CancellationToken cancel)
    {
        var buffer = GC.AllocateUninitializedArray<byte>(64 * 1024, pinned: true);
        var entries = new List<RawEntry>(256);
        var wait = new SpinWait();
        while (Volatile.Read(ref _pending) > 0 && !cancel.IsCancellationRequested && _broke is null)
        {
            if (!_todo.TryPop(out var folder)) { if (wait.NextSpinWillYield) Thread.Sleep(1); else wait.SpinOnce(); continue; }
            wait.Reset();
            try { ReadOne(folder, buffer, entries); }
            catch (Exception e) { _broke = e; }
            finally { Interlocked.Decrement(ref _pending); }
        }
    }

    void ReadOne(LiveFolder folder, byte[] buffer, List<RawEntry> entries)
    {
        entries.Clear();
        string path = folder.Path;
        if (_skip.Contains(path.TrimEnd('\\'))) { folder.Folders = []; folder.Files = []; return; }
        int error = DirectoryReader.Read(path, buffer, entries);
        if (error == 5 && _known.TryGetValue(path, out var names))
        {
            // the folder cannot be listed, but each app inside it can be opened by name
            foreach (var n in names) entries.Add(new RawEntry(n, FileAttributes.Directory, 0, 0, 0, 0, 0, 0));
        }
        else if (error != 0)
        {
            // gone since its parent was read: not worth reporting
            if (error is not (2 or 3))
            {
                folder.Denied = true;
                Interlocked.Increment(ref _denied);
                if (DeniedPaths.Count < 500) DeniedPaths.Add(path);
            }
            if (entries.Count == 0) { folder.Files = []; folder.Folders = []; return; }
        }

        int nd = 0;
        foreach (var e in entries) if (e.IsDirectory) nd++;
        var dirs = nd == 0 ? [] : new LiveFolder[nd];
        var files = entries.Count == nd ? [] : new LiveFile[entries.Count - nd];
        int di = 0, fi = 0;
        long bytes = 0;
        foreach (var e in entries)
        {
            uint created = Stamp.FromFileTime(e.CreatedUtc), modified = Stamp.FromFileTime(e.ModifiedUtc);
            if (e.IsDirectory)
            {
                dirs[di++] = new LiveFolder(folder, e.Name) { Attributes = e.Attributes, Created = created, Modified = modified, IsLink = e.IsLink };
                continue;
            }
            var flags = NodeFlags.None;
            if ((e.Attributes & FileAttributes.Hidden) != 0) flags |= NodeFlags.Hidden;
            if ((e.Attributes & FileAttributes.System) != 0) flags |= NodeFlags.System;
            long size = e.Allocated;
            if (e.IsLink) { flags |= NodeFlags.Link; size = 0; }
            else if (e.IsOnlineOnly) { flags |= NodeFlags.OnlineOnly; }
            else if (e.FileId != 0 && e.Length > 0 && !FirstSight(e.FileId)) { flags |= NodeFlags.ExtraName; size = 0; }
            // Windows keeps many of its own files compressed in a way folder listings report as nothing at all
            else if (size == 0 && e.Length > 4096) size = DirectoryReader.SizeOnDisk(System.IO.Path.Join(path, e.Name));
            files[fi++] = new LiveFile(e.Name, e.Length, size, created, modified, e.Attributes, flags);
            bytes += size;
        }
        folder.Files = files;
        folder.Folders = dirs;
        Interlocked.Add(ref _files, files.Length);
        Interlocked.Add(ref _folders, dirs.Length);
        Interlocked.Add(ref _bytes, bytes);
        if (files.Length > 0) _at = path;
        foreach (var d in dirs)
        {
            if (d.IsLink) { d.Files = []; d.Folders = []; continue; }
            Interlocked.Increment(ref _pending);
            _todo.Push(d);
        }
    }

    bool FirstSight(ulong id)
    {
        var set = _seen[(int)((id ^ id >> 7) & 63)];
        lock (set) return set.Add(id);
    }
}
