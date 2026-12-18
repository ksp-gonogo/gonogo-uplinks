namespace GonogoTestFlightUplink
{
    /// <summary>The name an operator knows an engine's flying config by.</summary>
    public static class TestFlightConfigurationName
    {
        /// <summary>
        /// TestFlight's alias for the config, or the part of its
        /// <c>query:alias</c> configuration string after the colon when the
        /// alias is empty. Null when neither names anything.
        /// </summary>
        public static string? From(string? alias, string? configuration)
        {
            if (!string.IsNullOrWhiteSpace(alias)) return alias;
            if (configuration == null) return null;
            var name = configuration.Substring(configuration.IndexOf(':') + 1);
            return string.IsNullOrWhiteSpace(name) ? null : name;
        }
    }
}
