using System;
using System.Threading.Tasks;

namespace GonogoFerramAerospaceResearchUplink
{
    /// <summary>
    /// The sweep a table build has running on FAR's simulator, and the way out of
    /// a build that stops early: the sweep is ended if it is still held, then the
    /// build's own instance is cleaned up, then FAR's part state is put back.
    /// </summary>
    internal sealed class AeroSweepHold
    {
        private Task? _sweep;
        private Action? _end;

        /// <summary>Whether the simulator is set up for a sweep that has not been ended.</summary>
        public bool Held { get; private set; }

        /// <summary>Notes a sweep that has begun, and how to end it on the simulator.</summary>
        public void Take(Task sweep, Action end)
        {
            _sweep = sweep;
            _end = end;
            Held = true;
        }

        /// <summary>Ends the sweep on the simulator.</summary>
        public void End()
        {
            _end!();
            Held = false;
        }

        /// <summary>
        /// Unwinds a build that stops early. A held sweep is given
        /// <paramref name="patience"/> to finish before it is ended. The part state
        /// is put back whatever the steps before it throw.
        /// </summary>
        public void Unwind(TimeSpan patience, Action cleanUp, Action restore)
        {
            try
            {
                if (Held)
                {
                    _sweep!.Wait(patience);
                    End();
                }

                cleanUp();
            }
            finally
            {
                restore();
            }
        }
    }
}
