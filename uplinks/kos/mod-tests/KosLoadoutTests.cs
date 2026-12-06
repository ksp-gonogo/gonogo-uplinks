using System.Collections.Generic;
using System.IO;
using Gonogo.KosUplink;
using Sitrep.Contract;
using Xunit;

namespace GonogoKosUplink.Tests
{
    /// <summary>The files a CPU takes at launch as kept on its part, the boot file paths, and the <c>kos.loadout</c> wire shape.</summary>
    public class KosLoadoutTests
    {
        [Fact]
        public void ParsesTheKeptFieldInOrder_DroppingBlanksAndRepeats()
        {
            Assert.Equal(new[] { "a.ks", "lib/b.ks" }, KosLoadout.Parse("a.ks;;lib/b.ks;a.ks; "));
            Assert.Empty(KosLoadout.Parse(""));
            Assert.Empty(KosLoadout.Parse(null));
        }

        [Fact]
        public void AddsAtTheEndOnceAndTakesOff()
        {
            var field = KosLoadout.With("", "a.ks", on: true);
            field = KosLoadout.With(field, "lib/b.ks", on: true);
            field = KosLoadout.With(field, "a.ks", on: true);
            Assert.Equal("lib/b.ks;a.ks", field);
            Assert.Equal("a.ks", KosLoadout.With(field, "lib/b.ks", on: false));
            Assert.Equal("a.ks", KosLoadout.With("a.ks", "never.ks", on: false));
        }

        [Fact]
        public void BootFileReadsAsAnArchivePath_AndNoneAsNull()
        {
            Assert.Equal("boot/launch.ks", KosLoadout.ArchivePathOfBoot("/boot/launch.ks"));
            Assert.Equal("boot/launch.ks", KosLoadout.ArchivePathOfBoot("boot/launch.ks"));
            Assert.Null(KosLoadout.ArchivePathOfBoot("None"));
            Assert.Null(KosLoadout.ArchivePathOfBoot(""));
            Assert.Null(KosLoadout.ArchivePathOfBoot(null));
        }

        [Fact]
        public void BootFileIsSetFromTheArchiveRoot_AsKosOwnMenuSetsIt()
        {
            Assert.Equal("/boot/launch.ks", KosLoadout.BootFileOf("boot/launch.ks"));
            Assert.Equal("None", KosLoadout.BootFileOf(null));
        }

        [Fact]
        public void NameTagIsTrimmed_AndBlankOrNullMeansNone()
        {
            Assert.Equal("flight", KosLoadout.NameTagOf("  flight "));
            Assert.Equal("", KosLoadout.NameTagOf("   "));
            Assert.Equal("", KosLoadout.NameTagOf(null));
        }

        [Fact]
        public void BootFileIsAnyArchiveFile_UnderTheFileRules()
        {
            Assert.Null(KosLoadout.BootRefusal("boot/launch.ks"));
            Assert.Null(KosLoadout.BootRefusal("launch.ks"));
            Assert.Null(KosLoadout.BootRefusal("boot/launch.ksm"));
            Assert.Null(KosLoadout.BootRefusal(null));
            Assert.False(KosLoadout.BootRefusal("../boot/x.ks")!.Success);
        }

        [Fact]
        public void AFileWhoseCopyThrew_IsListedAsFailed_AndTheRestAreStillCopied()
        {
            var tried = new List<string>();
            var thrown = new List<string>();

            var copy = KosLaunchCopy.Run(
                new[] { "bad.ks", "big.ks", "gone.ks", "ok.ks" },
                path =>
                {
                    tried.Add(path);
                    return path switch
                    {
                        "bad.ks" => throw new IOException("locked"),
                        "big.ks" => KosLaunchFile.NoRoom,
                        "gone.ks" => KosLaunchFile.Missing,
                        _ => KosLaunchFile.Copied,
                    };
                },
                (path, _) => thrown.Add(path));

            Assert.Equal(new[] { "bad.ks" }, copy.Failed);
            Assert.Equal(new[] { "gone.ks" }, copy.Missing);
            Assert.Equal(new[] { "big.ks" }, copy.NoRoom);
            Assert.Equal(new[] { "bad.ks" }, thrown);
            Assert.Equal(4, tried.Count);
        }

        [Fact]
        public void WireCarriesEveryContractField()
        {
            var cpu = KosLoadout.Wire("3205053625", "KR-2042 b Scriptable Control System", "", "/boot/rig6.ks", 5000, "rig6/payload.ks;rig6/lib/util.ks", inFlight: false);
            Assert.Equal("3205053625", cpu["partId"]);
            Assert.Equal("KR-2042 b Scriptable Control System", cpu["part"]);
            Assert.Null(cpu["tag"]);
            Assert.Equal("boot/rig6.ks", cpu["bootFile"]);
            Assert.Equal(5000L, cpu["capacity"]);
            Assert.Equal(new[] { "rig6/payload.ks", "rig6/lib/util.ks" }, cpu["files"]);
            Assert.Equal(false, cpu["inFlight"]);
            Assert.Equal(7, cpu.Count);
        }

        [Fact]
        public void ListsTheActiveCraftsCpusInFlight_SoItsBootFileIsStillKnown()
        {
            Assert.Equal(KosLoadoutSource.Editor, KosLoadout.SourceOf(inEditor: true, inFlight: false));
            Assert.Equal(KosLoadoutSource.Flight, KosLoadout.SourceOf(inEditor: false, inFlight: true));
            Assert.Equal(KosLoadoutSource.None, KosLoadout.SourceOf(inEditor: false, inFlight: false));

            var cpu = KosLoadout.Wire("1", "CX-4181 Scriptable Control System", "flight", "/boot/launch.ks", 5000, null, inFlight: true);
            Assert.Equal(true, cpu["inFlight"]);
            Assert.Equal("boot/launch.ks", cpu["bootFile"]);
            Assert.Equal("flight", cpu["tag"]);
            Assert.Empty((string[])cpu["files"]!);
        }
    }
}
