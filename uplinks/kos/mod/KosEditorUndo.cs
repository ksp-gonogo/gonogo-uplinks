// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;

namespace Gonogo.KosUplink
{
    /// <summary>
    /// When an edit made from Gonogo takes its undo step in the VAB or SPH. The
    /// stock editor takes a backup after each change, and its undo restores the
    /// entry before the newest. KSP Community Fixes' BetterEditorUndoRedo takes
    /// the backup before each change instead, and adds the current state from
    /// a prefix on <c>EditorLogic.RestoreState</c> when an undo starts at the
    /// newest entry. A change that backs up the stock way under that patch
    /// undoes to itself, so the order follows whichever is installed.
    /// KSP-free, so it is tested headlessly.
    /// </summary>
    public static class KosEditorUndo
    {
        /// <summary>The type name of KSP Community Fixes' undo patch.</summary>
        public const string BackupBeforePatch = "BetterEditorUndoRedo";

        /// <summary>
        /// True when the editor takes its backup before a change: when one of the
        /// prefixes on <c>EditorLogic.RestoreState</c> is declared by
        /// <see cref="BackupBeforePatch"/>, named by its type's name.
        /// </summary>
        public static bool BacksUpBeforeChange(IEnumerable<string> restoreStatePrefixTypes) =>
            restoreStatePrefixTypes.Any(t => string.Equals(t, BackupBeforePatch, StringComparison.Ordinal));

        /// <summary>
        /// The types that declare the prefixes in a Harmony <c>Patches</c> object, as
        /// <c>Harmony.GetPatchInfo</c> returns it. Empty for null, which Harmony
        /// returns for a method nothing patches. Null when the object has no
        /// <c>Prefixes</c> member, so a Harmony that moved it is told apart from no
        /// prefix at all.
        /// </summary>
        public static List<Type>? PrefixTypes(object? patchInfo)
        {
            if (patchInfo == null)
            {
                return new List<Type>();
            }
            if (!(Member(patchInfo, "Prefixes") is IEnumerable prefixes))
            {
                return null;
            }
            var types = new List<Type>();
            foreach (var prefix in prefixes)
            {
                if (Member(prefix, "PatchMethod") is MethodInfo method && method.DeclaringType != null)
                {
                    types.Add(method.DeclaringType);
                }
            }
            return types;
        }

        /*
         * Harmony 2.2 declares Patches.Prefixes as a public readonly field and
         * Patch.PatchMethod as a property; either may move between versions, so a
         * member is read as a field first and then as a property.
         */
        private static object? Member(object? target, string name)
        {
            if (target == null)
            {
                return null;
            }
            const BindingFlags any = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic;
            var type = target.GetType();
            var field = type.GetField(name, any);
            if (field != null)
            {
                return field.GetValue(target);
            }
            return type.GetProperty(name, any)?.GetValue(target, null);
        }
    }
}
