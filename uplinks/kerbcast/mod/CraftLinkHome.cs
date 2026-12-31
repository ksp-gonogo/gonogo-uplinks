using System;

namespace Gonogo.KerbcastUplink
{
    /// <summary>
    /// Whether what a craft sends reaches home, by the game's own rule. Used for
    /// the lost and returned times of every command camera on a craft.
    /// </summary>
    public static class CraftLinkHome
    {
        /*
         * With the network switched off in the difficulty options the game builds none, so a
         * craft's connection reads broken for the whole save, while everything it sends arrives.
         *
         * The game keeps the connection of a loaded craft up to date. For any other it is worked
         * out once, when the craft starts, and again only when a map looks at it, so it can be long
         * out of date either way, and the route is solved afresh instead.
         */
        /// <param name="networkInSave">Whether the save models a comms network; null when it cannot be asked.</param>
        /// <param name="craftFound">Whether the craft is in the game.</param>
        /// <param name="loaded">Whether the game has the craft loaded.</param>
        /// <param name="connectedHome">What the craft's own connection says of a path home; null when it has no connection.</param>
        /// <param name="routeHome">Whether a route home can be found for the craft now, asked only for one that is not loaded; null when it cannot be said.</param>
        /// <returns>Whether it does, or null when nothing can be said of a craft that is not loaded.</returns>
        public static bool? Stands(bool? networkInSave, bool craftFound, bool loaded, bool? connectedHome, Func<bool?> routeHome) =>
            !craftFound ? false
                : networkInSave == false || connectedHome == null ? true
                : loaded ? connectedHome
                : routeHome();
    }
}
