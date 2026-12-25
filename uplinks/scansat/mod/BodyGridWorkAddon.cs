using System;
using UnityEngine;

namespace Gonogo.ScansatUplink
{
    /// <summary>
    /// Runs one step of <see cref="Step"/> each Unity frame, on the main thread, where terrain and biome reads have to
    /// happen. The game is sampled about once a second, too seldom to spread the grids over captures.
    /// </summary>
    public sealed class BodyGridWorkAddon : MonoBehaviour
    {
        public Action? Step { get; set; }

        private void Update() => Step?.Invoke();
    }
}
