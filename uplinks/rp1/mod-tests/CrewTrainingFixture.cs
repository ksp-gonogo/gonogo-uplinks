// Stand-ins for RP-1's two training checks the launch gate asks. Each answers
// from a table a test fills in, and records what it was asked, so a test can
// show which part each check was put to.
using System.Collections.Generic;

namespace RP0.Crew
{
    public partial class CrewHandler
    {
        /// <summary>(kerbal, part) pairs that lack proficiency.</summary>
        public static readonly HashSet<(string, string)> LacksProficiency = new HashSet<(string, string)>();

        /// <summary>(kerbal, part) pairs that lack mission training.</summary>
        public static readonly HashSet<(string, string)> LacksMission = new HashSet<(string, string)>();

        /// <summary>Every call, as "kerbal part prof mission".</summary>
        public static readonly List<string> TrainingChecks = new List<string>();

        public static bool CheckCrewForPart(ProtoCrewMember pcm, string partName, bool includeProf, bool includeMission)
        {
            TrainingChecks.Add(pcm.name + " " + partName + " " + includeProf + " " + includeMission);
            if (includeProf && LacksProficiency.Contains((pcm.name, partName)))
            {
                return false;
            }
            return !(includeMission && LacksMission.Contains((pcm.name, partName)));
        }

        public static void ResetTraining()
        {
            LacksProficiency.Clear();
            LacksMission.Clear();
            TrainingChecks.Clear();
        }
    }

    public partial class TrainingDatabase
    {
        /// <summary>Part name to the training family RP-1 groups it under.</summary>
        public static readonly Dictionary<string, string> Synonyms = new Dictionary<string, string>();

        public static bool SynonymReplace(string name, out string result)
        {
            if (Synonyms.TryGetValue(name, out var family))
            {
                result = family;
                return true;
            }
            result = name;
            return false;
        }
    }
}
