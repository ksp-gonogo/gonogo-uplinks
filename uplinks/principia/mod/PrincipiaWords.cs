using System;

namespace GonogoPrincipiaUplink
{
    /// <summary>
    /// The words a player reads when Principia cannot answer. An internal check that
    /// fails is told as one sentence that sends the player to the game's log, where the
    /// exact sentence is written at the moment of refusal.
    /// </summary>
    internal static class PrincipiaWords
    {
        /// <summary>What a refusal from an internal check says.</summary>
        public const string Unworked = "Principia couldn't work this out: check KSP's logs for detail";

        /// <summary>What a refusal because the Principia in the game cannot be used says.</summary>
        public const string NotInstalled = "Principia isn't installed in a form Gonogo can use";

        /// <summary>What a refusal because a reply from Principia could not be read says.</summary>
        public const string AnswerUnread = "Principia's answer couldn't be read";

        /// <summary>
        /// Where the exact sentence of a refusal goes. The Uplink points it at the game's
        /// log when it registers; until then, and in a test that does not read it, it goes
        /// nowhere.
        /// </summary>
        internal static Action<string> Log = _ => { };

        /// <summary>Writes <paramref name="exact"/> to the log and returns the sentence for a Principia that cannot be used.</summary>
        public static string Unusable(string exact)
        {
            Log(exact);
            return NotInstalled;
        }

        /// <summary>Writes <paramref name="exact"/> to the log and returns the sentence the player reads.</summary>
        public static string Work(string exact)
        {
            Log(exact);
            return Unworked;
        }
    }
}
