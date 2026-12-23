using System.Runtime.InteropServices;
using System.Text;
using EventHorizon.Core.Scan;

namespace EventHorizon.Core.Index;

/// <summary>Turns the folders read so far into a <see cref="DriveIndex"/>. Safe to call while the scan is still going.</summary>
public static class IndexBuilder
{
    sealed class Sized(LiveFolder live)
    {
        public readonly LiveFolder Live = live;
        public Sized[] Folders = [];
        public LiveFile[] Files = [];
        public long Size, Count;
    }

    /// <param name="smallest">Files below this many bytes are added to their folder but get no row. Used for quick looks while a scan is running.</param>
    public static DriveIndex Build(LiveFolder root, long smallest = 0)
    {
        var names = new NamePool();
        // breadth first, then the same list backwards: every folder is added up after all the folders inside it, without recursion
        var all = new List<Sized>(1 << 16) { new(root) };
        int rows = 1;
        for (int i = 0; i < all.Count; i++)
        {
            var s = all[i];
            s.Files = s.Live.Files ?? [];
            var dirs = s.Live.Folders ?? [];
            s.Folders = new Sized[dirs.Length];
            for (int k = 0; k < dirs.Length; k++) all.Add(s.Folders[k] = new Sized(dirs[k]));
            foreach (var f in s.Files) s.Size += f.Size;
            s.Count = s.Files.Length;
            if (smallest > 0) s.Files = Array.FindAll(s.Files, f => f.Size >= smallest);
            rows += dirs.Length + s.Files.Length;
        }
        for (int i = all.Count - 1; i >= 0; i--)
        {
            var s = all[i];
            foreach (var d in s.Folders) { s.Size += d.Size; s.Count += d.Count; }
        }

        var x = new DriveIndex
        {
            Root = root.Name,
            ScannedUtc = DateTime.UtcNow,
            ParentOf = new int[rows], First = new int[rows], Count = new int[rows], NameOf = new int[rows],
            SizeOf = new long[rows], LengthOf = new long[rows], TouchedAt = new uint[rows], ModifiedAt = new uint[rows],
            FlagsOf = new NodeFlags[rows], CategoryOf = new byte[rows],
        };
        var folderAt = new Sized?[rows];
        folderAt[0] = all[0];
        x.FlagsOf[0] = NodeFlags.Folder;
        x.SizeOf[0] = all[0].Size;
        x.LengthOf[0] = all[0].Count;
        int next = 1;
        long[] keys = [];
        int[] order = [];
        for (int i = 0; i < next; i++)
        {
            var s = folderAt[i];
            if (s is null) continue;
            folderAt[i] = null;
            int nd = s.Folders.Length, n = nd + s.Files.Length;
            x.First[i] = next;
            x.Count[i] = n;
            if (keys.Length < n) { keys = new long[Math.Max(n, 1024)]; order = new int[keys.Length]; }
            for (int k = 0; k < n; k++) { keys[k] = -(k < nd ? s.Folders[k].Size : s.Files[k - nd].Size); order[k] = k; }
            if (n > 1) Array.Sort(keys, order, 0, n);
            for (int k = 0; k < n; k++)
            {
                int j = next++, o = order[k];
                string text;
                x.ParentOf[j] = i;
                if (o < nd)
                {
                    var d = s.Folders[o];
                    text = d.Live.Name;
                    folderAt[j] = d;
                    x.SizeOf[j] = d.Size;
                    x.LengthOf[j] = d.Count;
                    x.ModifiedAt[j] = d.Live.Modified;
                    x.TouchedAt[j] = Math.Max(d.Live.Modified, d.Live.Created);
                    var f = NodeFlags.Folder;
                    if ((d.Live.Attributes & FileAttributes.Hidden) != 0) f |= NodeFlags.Hidden;
                    if ((d.Live.Attributes & FileAttributes.System) != 0) f |= NodeFlags.System;
                    if (d.Live.IsLink) f |= NodeFlags.Link;
                    if (d.Live.Denied) f |= NodeFlags.Denied;
                    x.FlagsOf[j] = f;
                }
                else
                {
                    ref readonly var f = ref s.Files[o - nd];
                    text = f.Name;
                    x.SizeOf[j] = f.Size;
                    x.LengthOf[j] = f.Length;
                    x.ModifiedAt[j] = f.Modified;
                    x.TouchedAt[j] = Math.Max(f.Modified, f.Created);
                    x.FlagsOf[j] = f.Flags;
                }
                x.NameOf[j] = names.Add(text);
            }
        }
        (x.Names, x.NameAt) = names.Finish();
        return x;
    }

    /// <summary>Keeps each different name once.</summary>
    sealed class NamePool
    {
        readonly Dictionary<string, int> _ids = new(1 << 16, StringComparer.Ordinal) { [""] = 0 };
        readonly List<int> _at = [0, 0];
        byte[] _bytes = new byte[1 << 20];
        int _used;

        public int Add(string name)
        {
            ref int id = ref CollectionsMarshal.GetValueRefOrAddDefault(_ids, name, out bool known);
            if (known) return id;
            id = _at.Count - 1;
            if (_used + name.Length * 3 > _bytes.Length) Array.Resize(ref _bytes, checked(_bytes.Length * 2 + name.Length * 3));
            _used += Encoding.UTF8.GetBytes(name, _bytes.AsSpan(_used));
            _at.Add(_used);
            return id;
        }

        public (byte[], int[]) Finish() => (_bytes.AsSpan(0, _used).ToArray(), [.. _at]);
    }
}
