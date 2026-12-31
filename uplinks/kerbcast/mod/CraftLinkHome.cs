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
         */
        /// <param name="networkInSave">Whether the save models a comms network; null when it cannot be asked.</param>
        /// <param name="craftFound">Whether the craft is in the game.</param>
        /// <param name="connectedHome">What the craft's own connection says of a path home; null when it has no connection.</param>
        public static bool Stands(bool? networkInSave, bool craftFound, bool? connectedHome) =>
            craftFound && (networkInSave == false || connectedHome != false);
    }
}
