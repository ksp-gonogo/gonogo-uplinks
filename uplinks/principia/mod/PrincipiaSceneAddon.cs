namespace GonogoPrincipiaUplink
{
    /// <summary>Finds Principia's addon in the scene the game is showing.</summary>
    internal static class PrincipiaSceneAddon
    {
        internal const string AdapterTypeName = "principia.ksp_plugin_adapter.PrincipiaPluginAdapter";

        /// <summary>
        /// A cache that looks the addon up in the current scene and drops it when
        /// the game destroys it. The addon is a scenario module, so the game's list
        /// of the scenarios it has loaded holds it in every scene that has one.
        /// Unity's own null check is what sees a destroyed object, so it is asked
        /// through the <see cref="UnityEngine.Object"/> type.
        /// </summary>
        public static PrincipiaAddonCache ForAdapter() => new PrincipiaAddonCache(
            find: () => ScenarioRunner.Instance == null
                ? null
                : PrincipiaAddonCache.FindLoaded(ScenarioRunner.GetLoadedModules(), AdapterTypeName, IsAlive),
            isAlive: IsAlive);

        private static bool IsAlive(object addon) => addon is UnityEngine.Object unity ? unity != null : true;
    }
}
