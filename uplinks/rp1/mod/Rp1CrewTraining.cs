// Whether each kerbal a launch names has the training RP-1 asks of that seat,
// by RP-1's own checks, read by reflection with no compile-time reference to
// RP0.dll.
//
// WHAT RP-1 ASKS. Its crew window (GUI_CrewSelect) offers a kerbal only when
// CrewHandler.CanCrewLaunchOnVessel(pcm, parts) holds, which is
// CheckCrewForPart(pcm, part, includeProf: true, includeMission: false) for
// every crewed part, and then, per seat, CheckCrewForPart(pcm, seatPart,
// includeProf: false, includeMission: true). Both return true when training is
// off for the save, in a simulation, and for a part that has no course, so this
// asks them rather than reading any of those switches itself.
//
// CanCrewLaunchOnVessel also asks that at least one crewed part that is not a
// launch clamp has the kerbal's mission training. The per-seat check asks it of
// the part the kerbal sits in, which is always crewed and never a clamp, so
// that arm adds nothing a seat does not already ask.
//
// WHAT RP-1 DOES NOT DO. Nothing in its launch refuses an untrained kerbal:
// AssignCrewToCurrentVessel seats whoever LaunchedCrew names. So a kerbal this
// finds untrained is advice for the operator, never a refusal.
//
// THE COURSE IS NAMED AS RP-1 NAMES IT: "Proficiency: " or "Mission: " and the
// part's training family from TrainingDatabase.SynonymReplace, or the part's
// title when it belongs to none, as CrewHandler.GenerateCourseProf and
// GenerateCourseMission build each course's name.
//
// PROVENANCE. Every RP-1 member below was read out of RP-1 v4.9.0.0's RP0.dll;
// KSP's own members out of the installed Assembly-CSharp. Shape only.
using System;
using System.Collections;
using System.Collections.Generic;

namespace GonogoRp1Uplink
{
    /// <summary>
    /// The first kerbal a launch would seat without the training RP-1's crew
    /// window asks of that seat, as a sentence naming the kerbal and the course.
    /// </summary>
    internal static class Rp1CrewTraining
    {
        private const string CrewHandlerTypeName = "RP0.Crew.CrewHandler";
        private const string TrainingDatabaseTypeName = "RP0.Crew.TrainingDatabase";
        private const string HighLogicTypeName = "HighLogic";
        private const string PartLoaderTypeName = "PartLoader";
        private const string ProtoCrewMemberTypeName = "ProtoCrewMember";

        /// <summary>
        /// Null when every kerbal named has the training for their seat and for
        /// every crewed part, a sentence naming the first who does not, and
        /// <paramref name="unreadable"/> set when RP-1 or KSP could not be asked.
        /// Kerbals are seated in order into the crewed parts in the order the
        /// vehicle's ship node lists them, as a launch seats them; a name with
        /// no seat or not on the roster is left to the launch to refuse.
        /// </summary>
        public static string? Untrained(object vesselProject, IReadOnlyList<string> crew, out string? unreadable)
        {
            unreadable = null;
            if (crew.Count == 0)
            {
                return null;
            }

            var crewHandler = Rp1Types.Find(CrewHandlerTypeName);
            var check = crewHandler == null
                ? null
                : Rp1Types.StaticMethodOn(crewHandler, "CheckCrewForPart", ProtoCrewMemberTypeName, 4);
            var database = Rp1Types.Find(TrainingDatabaseTypeName);
            var synonym = database == null ? null : Rp1Types.StaticMethod(database, "SynonymReplace", 2);
            var pseudoParts = Rp1Types.InstanceMethod(vesselProject, "GetPseudoParts", 0);
            var partLoader = Rp1Types.Find(PartLoaderTypeName);
            var partInfo = partLoader == null ? null : Rp1Types.StaticMethod(partLoader, "getPartInfoByName", 1);
            var roster = Roster();
            var kerbalOf = roster == null ? null : Rp1Types.InstanceMethodOn(roster, "get_Item", "System.String", 1);
            if (check == null || synonym == null || pseudoParts == null || partInfo == null || kerbalOf == null)
            {
                unreadable = "RP-1's crew training could not be asked";
                return null;
            }

            try
            {
                var crewed = new List<Seat>();
                foreach (var pseudoPart in Rp1Types.Enumerate(pseudoParts.Invoke(vesselProject, Array.Empty<object>())))
                {
                    var name = Rp1Types.ReadString(pseudoPart, "Name");
                    var info = name == null ? null : partInfo.Invoke(null, new object?[] { name });
                    var capacity = (int)(Rp1Types.ReadDouble(Rp1Types.Member(info, "partPrefab"), "CrewCapacity") ?? 0);
                    if (capacity > 0)
                    {
                        crewed.Add(new Seat(name!, Rp1Types.ReadString(info, "title") ?? name!, capacity));
                    }
                }

                var queue = new Queue<string>(crew);
                string? first = null;
                var more = 0;
                foreach (var part in crewed)
                {
                    for (var i = 0; i < part.Capacity && queue.Count > 0; i++)
                    {
                        var kerbalName = queue.Dequeue();
                        var kerbal = kerbalOf.Invoke(roster, new object[] { kerbalName });
                        if (kerbal == null)
                        {
                            continue;
                        }
                        var missing = MissingCourse(check, synonym, kerbal, part, crewed);
                        if (missing == null)
                        {
                            continue;
                        }
                        if (first == null)
                        {
                            first = kerbalName + " has not completed " + missing;
                        }
                        else
                        {
                            more++;
                        }
                    }
                }

                return first == null ? null : more == 0 ? first : first + ", and " + more + " more";
            }
            catch (Exception ex)
            {
                unreadable = "RP-1's crew training could not be asked: " + Rp1Types.ExceptionReason(ex);
                return null;
            }
        }

        /// <summary>
        /// The course the kerbal lacks, proficiency in any crewed part first and
        /// then the mission training for their own seat, or null.
        /// </summary>
        private static string? MissingCourse(
            System.Reflection.MethodInfo check,
            System.Reflection.MethodInfo synonym,
            object kerbal,
            Seat seat,
            List<Seat> crewed)
        {
            foreach (var part in crewed)
            {
                if (!Passes(check, kerbal, part.Name, includeProf: true, includeMission: false))
                {
                    return "Proficiency: " + Family(synonym, part);
                }
            }
            return Passes(check, kerbal, seat.Name, includeProf: false, includeMission: true)
                ? null
                : "Mission: " + Family(synonym, seat);
        }

        private static bool Passes(System.Reflection.MethodInfo check, object kerbal, string part, bool includeProf, bool includeMission) =>
            check.Invoke(null, new object[] { kerbal, part, includeProf, includeMission }) is bool passes && passes;

        private static string Family(System.Reflection.MethodInfo synonym, Seat part)
        {
            var args = new object?[] { part.Name, null };
            return synonym.Invoke(null, args) is bool found && found && args[1] is string family && family.Length > 0
                ? family
                : part.Title;
        }

        /// <summary>The kerbal names in a launch's <c>crew</c> argument, in order.</summary>
        public static IReadOnlyList<string> Names(object? crew)
        {
            var names = new List<string>();
            if (crew is string || !(crew is IEnumerable list))
            {
                return names;
            }
            foreach (var item in list)
            {
                if (item is string name && name.Trim().Length > 0)
                {
                    names.Add(name.Trim());
                }
            }
            return names;
        }

        private static object? Roster()
        {
            var highLogic = Rp1Types.Find(HighLogicTypeName);
            var game = highLogic == null ? null : Rp1Types.StaticValue(highLogic, "CurrentGame");
            return Rp1Types.Member(game, "CrewRoster");
        }

        private sealed class Seat
        {
            public Seat(string name, string title, int capacity)
            {
                Name = name;
                Title = title;
                Capacity = capacity;
            }

            public string Name { get; }

            public string Title { get; }

            public int Capacity { get; }
        }
    }
}
