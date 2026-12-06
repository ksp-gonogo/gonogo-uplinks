// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;
using System.Linq;
using Sitrep.Contract;

namespace Gonogo.KosUplink
{
    /// <summary>What copying one chosen file onto a CPU's drive at launch came to.</summary>
    public enum KosLaunchFile
    {
        Copied,
        NoRoom,
        Missing,
    }

    /// <summary>The chosen files that did not reach a CPU's drive at launch, by why.</summary>
    public sealed class KosLaunchCopy
    {
        public List<string> NoRoom { get; } = new List<string>();

        public List<string> Missing { get; } = new List<string>();

        /// <summary>The files whose copy threw, so why they are not on the drive is not known.</summary>
        public List<string> Failed { get; } = new List<string>();

        /// <summary>Copies each path in turn through <paramref name="copy"/>; one that throws is reported to <paramref name="threw"/> and the rest are still copied.</summary>
        public static KosLaunchCopy Run(IEnumerable<string> paths, Func<string, KosLaunchFile> copy, Action<string, Exception> threw)
        {
            var result = new KosLaunchCopy();
            foreach (var path in paths)
            {
                try
                {
                    var outcome = copy(path);
                    if (outcome == KosLaunchFile.NoRoom)
                    {
                        result.NoRoom.Add(path);
                    }
                    else if (outcome == KosLaunchFile.Missing)
                    {
                        result.Missing.Add(path);
                    }
                }
                catch (Exception ex)
                {
                    result.Failed.Add(path);
                    threw(path, ex);
                }
            }
            return result;
        }
    }

    /// <summary>The craft whose CPUs <c>kos.loadout</c> lists.</summary>
    public enum KosLoadoutSource
    {
        None,
        Editor,
        Flight,
    }

    /// <summary>
    /// The files a CPU on a craft being built takes at launch, as kept in the
    /// loadout part module's persistent field, and the kOS boot file paths
    /// the commands take and the part module holds. KSP-free, so the rules
    /// are tested headlessly.
    /// </summary>
    public static class KosLoadout
    {
        /// <summary>The separator between paths in the persistent field. A path the file rules accept never holds it.</summary>
        public const char Separator = ';';

        /// <summary>The value kOS's <c>bootFile</c> field holds for no boot file.</summary>
        public const string NoBootFile = "None";

        /// <summary>The paths kept in a persistent field, in order, with blanks and repeats dropped.</summary>
        public static List<string> Parse(string? field) =>
            (field ?? "")
                .Split(new[] { Separator }, StringSplitOptions.RemoveEmptyEntries)
                .Select(p => p.Trim())
                .Where(p => p.Length > 0)
                .Distinct(StringComparer.Ordinal)
                .ToList();

        /// <summary>The persistent field for a list of paths.</summary>
        public static string Join(IEnumerable<string> paths) => string.Join(Separator.ToString(), paths);

        /// <summary>The field with <paramref name="path"/> added at the end, or taken out.</summary>
        public static string With(string? field, string path, bool on)
        {
            var list = Parse(field);
            list.Remove(path);
            if (on)
            {
                list.Add(path);
            }
            return Join(list);
        }

        /// <summary>
        /// The Archive path of a kOS <c>bootFile</c> value, such as
        /// <c>boot/launch.ks</c> for <c>/boot/launch.ks</c>, or null for none.
        /// </summary>
        public static string? ArchivePathOfBoot(string? bootFile)
        {
            if (string.IsNullOrEmpty(bootFile) || string.Equals(bootFile, NoBootFile, StringComparison.OrdinalIgnoreCase))
            {
                return null;
            }
            var path = bootFile!.TrimStart('/');
            return path.Length == 0 ? null : path;
        }

        /// <summary>
        /// The kOS <c>bootFile</c> value for an Archive path: the path from the
        /// Archive's root, as kOS's own part menu sets it, or <c>None</c>.
        /// </summary>
        public static string BootFileOf(string? archivePath) =>
            string.IsNullOrEmpty(archivePath) ? NoBootFile : "/" + archivePath!.TrimStart('/');

        /// <summary>The kOS <c>nameTag</c> value for a name tag the command was given: trimmed, and empty for none.</summary>
        public static string NameTagOf(string? tag) => (tag ?? "").Trim();

        /// <summary>The refusal for a boot file path, or null when it may be set. Null itself is allowed, and means none.</summary>
        public static CommandResult? BootRefusal(string? path) => path == null ? null : KosFileRules.LaunchFileRefusal(path);

        /// <summary>The <c>kos.loadout</c> wire shape of one CPU, field for field with <see cref="KosLoadoutCpu"/>.</summary>
        public static Dictionary<string, object?> Wire(string partId, string part, string? tag, string? bootFile, long capacity, string? files, bool inFlight) =>
            new Dictionary<string, object?>
            {
                ["partId"] = partId,
                ["part"] = part,
                ["tag"] = string.IsNullOrEmpty(tag) ? null : tag,
                ["bootFile"] = ArchivePathOfBoot(bootFile),
                ["capacity"] = capacity,
                ["files"] = Parse(files).ToArray(),
                ["inFlight"] = inFlight,
            };

        /// <summary>Which craft's CPUs <c>kos.loadout</c> lists in a scene: the one being built in the editor, the active one in flight, or none.</summary>
        public static KosLoadoutSource SourceOf(bool inEditor, bool inFlight) =>
            inEditor ? KosLoadoutSource.Editor : inFlight ? KosLoadoutSource.Flight : KosLoadoutSource.None;
    }
}
