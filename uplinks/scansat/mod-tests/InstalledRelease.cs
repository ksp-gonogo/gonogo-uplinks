using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.Loader;
using Xunit;

namespace GonogoScansatUplink.Tests
{
    /// <summary>
    /// A mod release opened from the GameData this suite was built against, in a load context of
    /// its own that resolves KSP's managed assemblies and the rest of that GameData, so the
    /// Uplink's own version guard runs against the shipped binary.
    /// </summary>
    /// <remarks>
    /// The two folders are baked in by the csproj, so the binary that ran cannot disagree with
    /// the build that chose them. Where the release is absent the caller skips, since an ordinary
    /// build may carry none; with <c>GONOGO_COMPAT_REQUIRED</c> set it fails instead, because
    /// <c>uplink-tools deps bump</c> sets that switch only once it has laid the release it moves
    /// to over that GameData.
    /// </remarks>
    internal static class InstalledRelease
    {
        private const string RequiredSwitch = "GONOGO_COMPAT_REQUIRED";

        private static string Baked(string key) =>
            typeof(InstalledRelease).Assembly
                .GetCustomAttributes<AssemblyMetadataAttribute>()
                .FirstOrDefault(a => a.Key == key)?.Value ?? "";

        /// <summary>
        /// The assemblies at these paths under GameData, loaded together, or null when the first
        /// is absent and no release was required.
        /// </summary>
        public static Assembly[]? Open(params string[] relatives)
        {
            var gamedata = Baked("InstalledGameData");
            var paths = relatives.Select(r => Path.Combine(gamedata, r)).ToArray();
            var missing = paths.Where(p => !File.Exists(p)).ToArray();
            if (missing.Length > 0)
            {
                var required = Environment.GetEnvironmentVariable(RequiredSwitch) is "1" or "true";
                Assert.False(
                    required,
                    $"{RequiredSwitch} is set, so this run was meant to check a release, and "
                    + string.Join(", ", missing) + " is not there.");
                return null;
            }

            var managed = Baked("InstalledManaged");
            /*
             * Nothing holds the context once this returns, and a probe loads more
             * types afterwards, so a collectible one could be unloaded under it.
             */
            var context = new AssemblyLoadContext("installed release", isCollectible: false);
            context.Resolving += (ctx, name) =>
            {
                var file = name.Name + ".dll";
                var near = new[] { managed }.Concat(paths.Select(p => Path.GetDirectoryName(p)!))
                    .Select(dir => Path.Combine(dir, file))
                    .FirstOrDefault(File.Exists);
                near ??= Directory.Exists(gamedata)
                    ? Directory.EnumerateFiles(gamedata, file, SearchOption.AllDirectories).FirstOrDefault()
                    : null;
                return near == null ? null : ctx.LoadFromAssemblyPath(near);
            };
            return paths.Select(context.LoadFromAssemblyPath).ToArray();
        }
    }
}
