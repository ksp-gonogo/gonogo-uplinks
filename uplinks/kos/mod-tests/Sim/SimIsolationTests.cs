using System;
using System.IO;
using System.Linq;
using System.Runtime.CompilerServices;
using System.Xml.Linq;
using Gonogo.KosUplink.Sim;
using Xunit;

namespace Gonogo.KosUplink.Tests.Sim
{
    /// <summary>
    /// The simulation runs beside the player's own kOS, so it must not be able to
    /// reach the craft and must not register anything into kOS.
    /// </summary>
    public class SimIsolationTests
    {
        static string ProjectDir([CallerFilePath] string here = "") =>
            Path.GetFullPath(Path.Combine(Path.GetDirectoryName(here)!, "..", "..", "mod-sim"));

        [Fact]
        public void The_simulation_references_kOS_Safe_and_nothing_of_the_game_or_kOS_dll()
        {
            var project = XDocument.Load(Path.Combine(ProjectDir(), "GonogoKosUplink.Sim.csproj"));
            var references = project.Descendants()
                .Where(e => e.Name.LocalName is "Reference" or "ProjectReference" or "PackageReference")
                .Select(e => (string?)e.Attribute("Include"))
                .ToList();

            Assert.Equal(new[] { "kOS.Safe" }, references);
        }

        [Fact]
        public void No_simulation_type_carries_an_attribute_kOS_walks_for()
        {
            var walked = new[] { "FunctionAttribute", "KOSNomenclatureAttribute", "BindingAttribute", "AssemblyWalkAttribute" };
            var types = typeof(KosSession).Assembly.GetTypes().Where(t => t.Namespace == typeof(KosSession).Namespace);

            var marked = types
                .SelectMany(t => t.GetCustomAttributes(false).Select(a => $"{t.Name} [{a.GetType().Name}]"))
                .Where(m => walked.Any(w => m.Contains(w)))
                .ToList();

            Assert.Empty(marked);
        }
    }
}
