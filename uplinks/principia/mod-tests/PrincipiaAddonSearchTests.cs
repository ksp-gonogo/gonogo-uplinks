using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.CompilerServices;
using GonogoPrincipiaUplink;
using Xunit;

namespace GonogoPrincipiaUplink.Tests
{
    /// <summary>
    /// In the editors there is no Principia addon, so every read looks for one
    /// again and the look has to cost nothing. A search of every loaded type, or
    /// of every object in the scene, costs tens of milliseconds each time.
    /// </summary>
    public sealed class PrincipiaAddonSearchTests
    {
        private sealed class Adapter
        {
            public bool Alive = true;
        }

        private sealed class OtherScenario
        {
        }

        private static readonly string AdapterName = typeof(Adapter).FullName!;

        private static object? Find(IEnumerable<object?>? loaded) =>
            PrincipiaAddonCache.FindLoaded(loaded, AdapterName, o => (o as Adapter)?.Alive ?? true);

        [Fact]
        public void FindsTheAddonAmongTheScenariosTheGameHasLoaded()
        {
            var adapter = new Adapter();
            Assert.Same(adapter, Find(new object?[] { new OtherScenario(), null, adapter }));
        }

        [Fact]
        public void AnswersNullInASceneThatHasNone()
        {
            Assert.Null(Find(new object?[] { new OtherScenario() }));
            Assert.Null(Find(null));
        }

        [Fact]
        public void PassesOverADestroyedAddonToTheLiveOne()
        {
            var live = new Adapter();
            Assert.Same(live, Find(new object?[] { new Adapter { Alive = false }, live }));
        }

        [Fact]
        public void NothingSearchesEveryLoadedTypeOrEverySceneObject()
        {
            var searches = Directory.GetFiles(ModFolder(), "*.cs")
                .Where(file =>
                {
                    var text = File.ReadAllText(file);
                    return text.Contains("TypeByName(") || text.Contains("FindObjectOfType") || text.Contains("FindObjectsOfType");
                })
                .Select(Path.GetFileName);
            Assert.Empty(searches);
        }

        private static string ModFolder([CallerFilePath] string here = "") =>
            Path.Combine(Path.GetDirectoryName(here)!, "..", "mod");
    }
}
