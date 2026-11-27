using System;
using System.Reflection;
using System.Threading;
using HarmonyLib;
using UnityEngine;

namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// A count that moves whenever the science a Kerbalism subject has left to collect may have
    /// changed, which Kerbalism gives no event or version for. What a subject has left is
    /// <c>ScienceMaxValue - ScienceCollectedTotal</c>, and the total moves in two places only: the
    /// data collected in flight, which <c>SubjectData.AddDataCollectedInFlight</c>,
    /// <c>RemoveDataCollectedInFlight</c> and <c>RemoveScienceCollectedInFlight</c> change, and the
    /// science retrieved at the space centre, which the game announces with
    /// <c>GameEvents.OnScienceRecieved</c>. A postfix on each of the three and a handler for the
    /// event bump <see cref="Value"/>; the cap does not change during a game.
    /// Loading a game replaces every subject, so the count moves then too and
    /// the subjects noted before it are let go.
    ///
    /// Reached by reflection only, as Kerbalism may not be installed. Where it cannot attach,
    /// <see cref="Attached"/> stays false and a reader must not keep a reading, as nothing says
    /// when it goes stale.
    /// </summary>
    public static class KerbalismSubjectVersion
    {
        private const string HarmonyId = "gonogo.kerbalism.subjectversion";
        private const string SubjectDataTypeName = "KERBALISM.SubjectData";

        private static readonly string[] Mutators =
        {
            "AddDataCollectedInFlight",
            "RemoveDataCollectedInFlight",
            "RemoveScienceCollectedInFlight",
        };

        private static int _value;
        private static int _attempts;

        /// <summary>The count: equal at two moments only if no subject's state moved between them.</summary>
        public static int Value
        {
            get
            {
                /* The figures a tick's steps ended at are compared with those they began at, here, once a sample. */
                if (Changes.Settle(CollectedIn)) Bump();
                return Volatile.Read(ref _value);
            }
        }

        /// <summary>True once every change is being counted.</summary>
        public static bool Attached { get; private set; }

        /// <summary>Counts a change. Called by the patches, and by a test.</summary>
        internal static void Bump() => Interlocked.Increment(ref _value);

        private static PropertyInfo? _collected;

        /* The figure the three methods change, read before and after each, so a call that changes nothing (Kerbalism records and transmits every tick, often zero) does not count. */
        private static double CollectedIn(object subject)
        {
            try
            {
                _collected ??= subject.GetType().GetProperty("ScienceCollectedInFlight", BindingFlags.Public | BindingFlags.Instance);
                return _collected?.GetValue(subject, null) is double d ? d : double.NaN;
            }
            catch
            {
                return double.NaN;
            }
        }

        private static readonly ChangeTracker Changes = new ChangeTracker();

        private static void Prefix(object __instance, ref double __state) => __state = CollectedIn(__instance);

        private static void Postfix(object __instance, double __state) => Changes.Touch(__instance, __state);

        /* An instance method on purpose: EventData.Add reads the handler's Target, which is null for a static method and throws. */
        private sealed class ScienceListener
        {
            public void OnScience(float credit, ScienceSubject subject, ProtoVessel vessel, bool data) => Bump();

            public void OnGameLoad(ConfigNode node)
            {
                Changes.Forget();
                Bump();
            }
        }

        private static bool _subscribed;

        /*
         * The game makes OnScienceRecieved only where it has research and development, so in a sandbox
         * save it is null and nothing retrieves science to announce. It is subscribed to as soon as it
         * exists, on a later call.
         */
        private static void SubscribeToScience()
        {
            if (_subscribed || GameEvents.OnScienceRecieved == null) return;
            GameEvents.OnScienceRecieved.Add(new ScienceListener().OnScience);
            _subscribed = true;
        }

        /// <summary>
        /// Attaches once Kerbalism's types are there, trying again on later calls up to a few times.
        /// Returns whether it is attached.
        /// </summary>
        public static bool TryAttach()
        {
            if (Attached)
            {
                SubscribeToScience();
                return true;
            }
            if (_attempts >= 5) return false;
            _attempts++;
            var step = "find the type";
            try
            {
                var subjectData = AccessTools.TypeByName(SubjectDataTypeName);
                if (subjectData == null) return false;
                step = "make the postfix";
                var postfixMethod = typeof(KerbalismSubjectVersion)
                    .GetMethod(nameof(Postfix), BindingFlags.Static | BindingFlags.NonPublic);
                if (postfixMethod == null)
                {
                    Debug.LogWarning("[Gonogo] KerbalismSubjectVersion: its own postfix was not found");
                    return false;
                }
                var prefixMethod = typeof(KerbalismSubjectVersion)
                    .GetMethod(nameof(Prefix), BindingFlags.Static | BindingFlags.NonPublic);
                if (prefixMethod == null)
                {
                    Debug.LogWarning("[Gonogo] KerbalismSubjectVersion: its own prefix was not found");
                    return false;
                }
                var prefix = new HarmonyMethod(prefixMethod);
                var postfix = new HarmonyMethod(postfixMethod);
                var harmony = new Harmony(HarmonyId);
                foreach (var name in Mutators)
                {
                    step = "find " + name;
                    var target = AccessTools.Method(subjectData, name);
                    if (target == null)
                    {
                        Debug.LogWarning("[Gonogo] KerbalismSubjectVersion: " + name + " not found on SubjectData, so subject readings are not kept");
                        return false;
                    }
                    step = "patch " + name;
                    harmony.Patch(target, prefix: prefix, postfix: postfix);
                }
                Attached = true;
                GameEvents.onGameStateLoad.Add(new ScienceListener().OnGameLoad);
                SubscribeToScience();
                return true;
            }
            catch (Exception ex)
            {
                Debug.LogWarning("[Gonogo] KerbalismSubjectVersion.TryAttach failed at \"" + step + "\": " + ex);
                return false;
            }
        }
    }
}
