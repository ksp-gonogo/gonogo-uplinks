using System.Collections.Generic;
using System.Linq;
using Gonogo.KosUplink;
using Xunit;
#if !HARMONY_ABSENT
using HarmonyLib;
#endif

namespace GonogoKosUplink.Tests
{
    /// <summary>
    /// Reading the prefixes off Harmony's patch list for EditorLogic.RestoreState. Harmony 2.2 declares
    /// Patches.Prefixes as a field, which a property lookup misses without a sound, so the undo order fell
    /// back to stock under KSP Community Fixes on the Deck.
    /// </summary>
    public class KosEditorUndoHarmonyTests
    {
        private static class BetterEditorUndoRedo
        {
            public static void Prefix() { }
        }

        private static class SomeOtherPatch
        {
            public static void Prefix() { }
        }

#if HARMONY_ABSENT
        [Fact(Skip = "0Harmony.dll is not under KspGameData/000_Harmony, so the real Patches type cannot be built")]
        public void ReadsThePrefixesOfARealHarmonyPatchList() { }
#else
        [Fact]
        public void ReadsThePrefixesOfARealHarmonyPatchList()
        {
            Patch PatchOf(System.Type t, int index) =>
                new Patch(t.GetMethod("Prefix"), index, "owner", 400, new string[0], new string[0], false);
            var info = new Patches(
                new[] { PatchOf(typeof(SomeOtherPatch), 0), PatchOf(typeof(BetterEditorUndoRedo), 1) },
                new Patch[0], new Patch[0], new Patch[0]);

            var types = KosEditorUndo.PrefixTypes(info);

            Assert.NotNull(types);
            Assert.Equal(new[] { "SomeOtherPatch", "BetterEditorUndoRedo" }, types!.Select(t => t.Name));
            Assert.True(KosEditorUndo.BacksUpBeforeChange(types.Select(t => t.Name)));
        }
#endif

        [Fact]
        public void NoPatchListIsNoPrefix()
        {
            Assert.Empty(KosEditorUndo.PrefixTypes(null)!);
        }

        [Fact]
        public void APatchListWithNoPrefixesMemberIsToldApart()
        {
            Assert.Null(KosEditorUndo.PrefixTypes(new object()));
        }

        private sealed class PropertyShaped
        {
            public sealed class Entry
            {
                public System.Reflection.MethodInfo PatchMethod { get; set; } = typeof(BetterEditorUndoRedo).GetMethod("Prefix")!;
            }

            public IReadOnlyList<Entry> Prefixes { get; } = new[] { new Entry() };
        }

        [Fact]
        public void ReadsPrefixesDeclaredAsAProperty()
        {
            Assert.Equal(new[] { "BetterEditorUndoRedo" }, KosEditorUndo.PrefixTypes(new PropertyShaped())!.Select(t => t.Name));
        }
    }
}
