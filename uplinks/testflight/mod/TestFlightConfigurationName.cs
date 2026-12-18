namespace GonogoTestFlightUplink
{
    /// <summary>The name an operator knows an engine's flying config by.</summary>
    public static class TestFlightConfigurationName
    {
        /// <summary>
        /// TestFlight's alias for the config, or the part of its
        /// <c>query:alias</c> configuration string after the colon when the
        /// alias is empty. Null when neither names anything, or when the name is
        /// only <paramref name="partName"/>, the part's internal name, which
        /// TestFlight fills in for a config that states none.
        /// </summary>
        public static string? From(string? alias, string? configuration, string? partName)
        {
            var name = !string.IsNullOrWhiteSpace(alias)
                ? alias
                : configuration?.Substring(configuration.IndexOf(':') + 1);
            return string.IsNullOrWhiteSpace(name) || name == partName ? null : name;
        }
    }
}
