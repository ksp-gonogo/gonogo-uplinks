using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using kOS.Safe;
using kOS.Safe.Exceptions;
using kOS.Safe.Persistence;
using kOS.Safe.Utilities;

namespace Gonogo.KosUplink.Sim
{
    /// <summary>
    /// The Archive as one predicted run sees it. A folder or file is read from
    /// the player's Archive folder the first time the run reaches it, and from
    /// then on the run has its own copy in memory: everything it writes,
    /// creates, moves or deletes stays there and is gone with the run. Nothing
    /// here writes to the folder.
    /// </summary>
    sealed class SessionArchive : Volume
    {
        readonly SessionDirectory root;

        /// <summary>True where the folder's file system takes two spellings of a name that differ only in case for one file.</summary>
        internal readonly bool IgnoresCase;

        public SessionArchive(string folder)
        {
            var full = Path.GetFullPath(folder);
            IgnoresCase = SafeHouse.IsWindows || FoldsCase(full);
            Renameable = false;
            InitializeName(Archive.ArchiveName);
            root = new SessionDirectory(this, VolumePath.EMPTY, Directory.Exists(full) ? full : null);
        }

        static bool FoldsCase(string folder)
        {
            var upper = folder.ToUpperInvariant();
            var lower = folder.ToLowerInvariant();
            return upper != lower && Directory.Exists(upper) && Directory.Exists(lower);
        }

        public override VolumeDirectory Root => root;

        public override float RequiredPower() => 0.19999999f;

        public override void Clear() => root.Empty();

        public override VolumeItem? Open(VolumePath path, bool ksmDefault = false)
        {
            Inside(path);
            if (path.Depth == 0)
            {
                return root;
            }
            return Parent(path, create: false)?.Find(path.Name, ksmDefault);
        }

        public override bool Exists(VolumePath path, bool ksmDefault = false) => Open(path, ksmDefault) != null;

        public override VolumeDirectory CreateDirectory(VolumePath path)
        {
            Inside(path);
            if (Open(path) is VolumeDirectory)
            {
                throw new KOSPersistenceException("Already exists: " + path);
            }
            return Parent(path.Combine("."), create: true) ?? throw new KOSPersistenceException("Could not create directory: " + path);
        }

        public override VolumeFile CreateFile(VolumePath path)
        {
            Inside(path);
            if (path.Depth == 0)
            {
                throw new KOSPersistenceException("Can't create a file over root directory");
            }
            var parent = Parent(path, create: true) ?? throw new KOSPersistenceException("Parent directory for path does not exist: " + path);
            switch (parent.Item(path.Name))
            {
                case SessionDirectory:
                    throw new KOSPersistenceException("Could not create file: " + path);
                case not null:
                    throw new KOSPersistenceException("Already exists: " + path);
            }
            return parent.Put(path.Name, new byte[0]);
        }

        public override bool Delete(VolumePath path, bool ksmDefault = false)
        {
            Inside(path);
            if (path.Depth == 0)
            {
                throw new KOSPersistenceException("Can't delete root directory");
            }
            var parent = Parent(path, create: false);
            var found = parent?.Find(path.Name, ksmDefault);
            return found != null && parent!.Remove(found.Name);
        }

        public override VolumeFile SaveFile(VolumePath path, FileContent content, bool verifyFreeSpace = true)
        {
            Inside(path);
            var parent = path.Depth == 0 ? null : Parent(path, create: true);
            if (parent == null || parent.Item(path.Name) is SessionDirectory)
            {
                throw new KOSPersistenceException("Can't save file over a directory: " + path);
            }
            return parent.Put(path.Name, (byte[])content.Bytes.Clone());
        }

        static void Inside(VolumePath path)
        {
            if (path.PointsOutside)
            {
                throw new KOSInvalidPathException("Path refers to parent directory", path.ToString());
            }
        }

        /* The folder holding the last name of `path`, or null where a name on the way is a file or, unless made here, missing. */
        SessionDirectory? Parent(VolumePath path, bool create)
        {
            var at = root;
            for (var i = 0; i < path.Segments.Count - 1; i++)
            {
                var name = path.Segments[i];
                var next = at.Item(name);
                if (next == null && create)
                {
                    next = at.Make(name);
                }
                if (next is not SessionDirectory directory)
                {
                    return null;
                }
                at = directory;
            }
            return at;
        }
    }

    /// <summary>A file's bytes as the run has them, or where to read them in the player's folder until the run first needs them.</summary>
    sealed class SessionContent
    {
        string? onDisk;
        byte[] bytes;
        bool written;

        public SessionContent(string onDisk)
        {
            this.onDisk = onDisk;
            bytes = new byte[0];
        }

        public SessionContent(byte[] bytes)
        {
            this.bytes = bytes;
            written = true;
        }

        public byte[] Bytes
        {
            get
            {
                if (onDisk != null)
                {
                    bytes = Archive.ConvertFromWindowsNewlines(File.ReadAllBytes(onDisk));
                    onDisk = null;
                }
                return bytes;
            }
        }

        /* The size kOS's Archive gives: the file's length in the folder, where Windows keeps each line end as two bytes. */
        public int Size
        {
            get
            {
                if (onDisk != null)
                {
                    return (int)new FileInfo(onDisk).Length;
                }
                return written ? Archive.ConvertToWindowsNewlines(bytes).Length : bytes.Length;
            }
        }

        public void Append(byte[] more)
        {
            var had = Bytes;
            var all = new byte[had.Length + more.Length];
            Buffer.BlockCopy(had, 0, all, 0, had.Length);
            Buffer.BlockCopy(more, 0, all, had.Length, more.Length);
            bytes = all;
            written = true;
        }

        public void Clear()
        {
            onDisk = null;
            bytes = new byte[0];
            written = true;
        }
    }

    sealed class SessionDirectory : VolumeDirectory
    {
        readonly SessionArchive archive;
        /* The folder this one was read from, until its names have been read. */
        string? onDisk;
        readonly SortedDictionary<string, object> items;

        public SessionDirectory(SessionArchive archive, VolumePath path, string? onDisk) : base(archive, path)
        {
            this.archive = archive;
            this.onDisk = onDisk;
            items = new SortedDictionary<string, object>(archive.IgnoresCase ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal);
        }

        SortedDictionary<string, object> Items
        {
            get
            {
                if (onDisk == null)
                {
                    return items;
                }
                var folder = onDisk;
                onDisk = null;
                foreach (var sub in Directory.GetDirectories(folder))
                {
                    var name = System.IO.Path.GetFileName(sub);
                    items[name] = new SessionDirectory(archive, VolumePath.FromString(name, Path), sub);
                }
                foreach (var file in Directory.GetFiles(folder))
                {
                    if ((File.GetAttributes(file) & (FileAttributes.Hidden | FileAttributes.System)) == 0)
                    {
                        items[System.IO.Path.GetFileName(file)] = new SessionContent(file);
                    }
                }
                return items;
            }
        }

        public override int Size => List().Values.Aggregate(0, (sum, item) => sum + item.Size);

        /* Folders first and then files, each by name, as kOS's Archive lists them. */
        public override IDictionary<string, VolumeItem> List()
        {
            var listed = new Dictionary<string, VolumeItem>();
            foreach (var pair in Items.Where(p => p.Value is SessionDirectory))
            {
                listed.Add(pair.Key, (SessionDirectory)pair.Value);
            }
            foreach (var pair in Items.Where(p => p.Value is SessionContent))
            {
                listed.Add(pair.Key, new SessionFile(archive, this, pair.Key));
            }
            return listed;
        }

        public void Empty()
        {
            onDisk = null;
            items.Clear();
        }

        /// <summary>The folder or the file's content under exactly this name, or null.</summary>
        public object? Item(string name) => Items.TryGetValue(name, out var item) ? item : null;

        public SessionContent Content(string name) =>
            Item(name) as SessionContent ?? throw new KOSFileException("File does not exist: " + name);

        /// <summary>The folder or file a script means by `name`, which may leave off .ks or .ksm.</summary>
        public VolumeItem? Find(string name, bool ksmDefault)
        {
            switch (Item(name))
            {
                case SessionDirectory directory:
                    return directory;
                case SessionContent:
                    return Named(name);
            }
            var source = PersistenceUtilities.CookedFilename(name, KERBOSCRIPT, trusted: true);
            var compiled = PersistenceUtilities.CookedFilename(name, MACHINE, trusted: true);
            var hasSource = Item(source) is SessionContent;
            var hasCompiled = Item(compiled) is SessionContent;
            if (hasSource && hasCompiled)
            {
                return Named(ksmDefault ? compiled : source);
            }
            return hasSource ? Named(source) : hasCompiled ? Named(compiled) : null;
        }

        const string KERBOSCRIPT = Volume.KERBOSCRIPT_EXTENSION;
        const string MACHINE = Volume.KOS_MACHINELANGUAGE_EXTENSION;

        /* Named as the folder spells it, as kOS's Archive names a file it found. */
        SessionFile Named(string name) => new(archive, this, Items.Keys.First(k => Items.Comparer.Compare(k, name) == 0));

        public SessionDirectory Make(string name)
        {
            var made = new SessionDirectory(archive, VolumePath.FromString(name, Path), null);
            Items[name] = made;
            return made;
        }

        public SessionFile Put(string name, byte[] bytes)
        {
            var items = Items;
            /* A file saved over keeps the spelling it had. */
            items.Remove(name);
            items[name] = new SessionContent(bytes);
            return new SessionFile(archive, this, name);
        }

        public bool Remove(string name) => Items.Remove(name);
    }

    sealed class SessionFile : VolumeFile
    {
        readonly SessionDirectory directory;

        public SessionFile(SessionArchive archive, SessionDirectory directory, string name)
            : base(archive, VolumePath.FromString(name, directory.Path))
        {
            this.directory = directory;
        }

        public override int Size => directory.Content(Name).Size;

        public override FileContent ReadAll() => new((byte[])directory.Content(Name).Bytes.Clone());

        public override bool Write(byte[] content)
        {
            directory.Content(Name).Append(content);
            return true;
        }

        public override void Clear() => directory.Content(Name).Clear();
    }
}
