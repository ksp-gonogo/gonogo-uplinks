namespace GonogoFerramAerospaceResearchUplink
{
    /// <summary>
    /// Whether a withdrawal of published tables is owed, for the editor tables or
    /// the flight tables. It is owed once, on the first tick outside the scene they
    /// were built in after they were published, whichever source notices the scene
    /// change first.
    /// </summary>
    internal sealed class AeroWithdrawal
    {
        private bool _published;

        /// <summary>Notes that a table set is now standing on the channel.</summary>
        public void Published() => _published = true;

        /// <summary>True exactly once after a publish, on the first call made outside the scene.</summary>
        public bool Take(bool inScene)
        {
            if (inScene || !_published)
            {
                return false;
            }

            _published = false;
            return true;
        }
    }
}
