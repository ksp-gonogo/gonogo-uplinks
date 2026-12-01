namespace GonogoFerramAerospaceResearchUplink
{
    /// <summary>
    /// Whether a withdrawal of the editor tables is owed. It is owed once, on the
    /// first tick outside the editor after tables were published, whichever source
    /// notices the scene change first.
    /// </summary>
    internal sealed class AeroWithdrawal
    {
        private bool _published;

        /// <summary>Notes that a table set is now standing on the channel.</summary>
        public void Published() => _published = true;

        /// <summary>True exactly once after a publish, on the first call made outside the editor.</summary>
        public bool Take(bool inEditor)
        {
            if (inEditor || !_published)
            {
                return false;
            }

            _published = false;
            return true;
        }
    }
}
