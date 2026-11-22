// GonogoMechJebUplink: GPLv3. See GonogoMechJebUplink.csproj's header comment
// for the licence/linkage rationale.

using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;

namespace Gonogo.MechJebUplink
{
    /// <summary>One node of a KSP <c>.cfg</c> file: its values and its child nodes, in file order.</summary>
    internal sealed class CfgNode
    {
        public readonly string Name;
        public readonly Dictionary<string, string> Values = new Dictionary<string, string>();
        public readonly List<CfgNode> Children = new List<CfgNode>();

        public CfgNode(string name) => Name = name;

        public CfgNode? Child(string name) => Children.FirstOrDefault(c => c.Name == name);
    }

    /// <summary>
    /// A reader of the text format KSP's <c>ConfigNode</c> saves, enough for
    /// MechJeb's settings files: named nodes in braces, <c>key = value</c> lines
    /// and nested nodes. It touches no game assembly, so a headless test runs it.
    /// </summary>
    internal static class MechJebCfg
    {
        public static CfgNode Parse(string text)
        {
            var root = new CfgNode("");
            var stack = new Stack<CfgNode>();
            stack.Push(root);
            string? pending = null;
            foreach (var raw in text.Split('\n'))
            {
                var line = raw.Trim();
                if (line.Length == 0 || line.StartsWith("//", StringComparison.Ordinal)) continue;
                if (line == "{")
                {
                    var node = new CfgNode(pending ?? "");
                    stack.Peek().Children.Add(node);
                    stack.Push(node);
                    pending = null;
                }
                else if (line == "}")
                {
                    if (stack.Count > 1) stack.Pop();
                    pending = null;
                }
                else
                {
                    var eq = line.IndexOf('=');
                    if (eq < 0)
                    {
                        pending = line;
                        continue;
                    }
                    stack.Peek().Values[line.Substring(0, eq).Trim()] = line.Substring(eq + 1).Trim();
                    pending = null;
                }
            }
            return root;
        }
    }

    /// <summary>
    /// MechJeb's ascent settings for one craft, read the way MechJeb loads them
    /// at launch: its global settings file, then the file it keeps for a craft of
    /// that name over it. A key neither file holds keeps the value MechJeb starts
    /// a new craft with.
    /// </summary>
    internal static class MechJebEditorAscentReader
    {
        private const string AscentNode = "MechJebModuleAscentSettings";
        private const string StagingNode = "MechJebModuleStagingController";

        public static MechJebEditorAscent Read(
            string? globalText,
            string? typeText,
            string version,
            string craftName,
            Func<int, string> guidanceName)
        {
            var layers = new[] { typeText, globalText }
                .Where(t => !string.IsNullOrEmpty(t))
                .Select(t => MechJebCfg.Parse(t!))
                .ToList();

            string? Raw(string module, string key, bool editable)
            {
                foreach (var layer in layers)
                {
                    var node = layer.Child(module);
                    if (node == null) continue;
                    if (!editable)
                    {
                        if (node.Values.TryGetValue(key, out var v)) return v;
                        continue;
                    }
                    var child = node.Child(key);
                    if (child != null && child.Values.TryGetValue("ValConfig", out var val)) return val;
                }
                return null;
            }

            double Number(string module, string key, double fallback, bool editable = true) =>
                double.TryParse(Raw(module, key, editable), NumberStyles.Float, CultureInfo.InvariantCulture, out var d)
                    ? d
                    : fallback;

            bool Flag(string module, string key, bool fallback) =>
                bool.TryParse(Raw(module, key, false), out var b) ? b : fallback;

            var type = (int)Number(AscentNode, "AscentTypeInteger", 0, editable: false);
            return new MechJebEditorAscent
            {
                MechJebVersion = version,
                CraftName = craftName,
                Guidance = guidanceName(type),
                AutoPath = Flag(AscentNode, "AutoPath", true),
                AutoTurnPercent = Number(AscentNode, "AutoTurnPerc", 0.05, editable: false),
                AutoTurnSpeedFactor = Number(AscentNode, "AutoTurnSpdFactor", 18.5, editable: false),
                TurnStartAltitude = Number(AscentNode, "TurnStartAltitude", 500),
                TurnStartVelocity = Number(AscentNode, "TurnStartVelocity", 50),
                TurnEndAltitude = Number(AscentNode, "TurnEndAltitude", 60000),
                TurnEndAngle = Number(AscentNode, "TurnEndAngle", 0),
                TurnShapeExponent = Number(AscentNode, "TurnShapeExponent", 0.4),
                CorrectiveSteering = Flag(AscentNode, "CorrectiveSteering", false),
                CorrectiveSteeringGain = Number(AscentNode, "CorrectiveSteeringGain", 3),
                LimitQaEnabled = Flag(AscentNode, "LimitQaEnabled", true),
                LimitQa = Number(AscentNode, "LimitQa", 2000),
                LimitAoA = Flag(AscentNode, "LimitAoA", true),
                MaxAoA = Number(AscentNode, "MaxAoA", 5),
                AoaLimitFadeoutPressure = Number(AscentNode, "AOALimitFadeoutPressure", 2500) / 1000.0,
                SkipCircularization = Flag(AscentNode, "SkipCircularization", false),
                Autostage = Flag(AscentNode, "_autostage", true),
                AutostagePreDelay = Number(StagingNode, "AutostagePreDelay", 0),
                AutostagePostDelay = Number(StagingNode, "AutostagePostDelay", 0.5),
                AutostageLimit = (int)Number(StagingNode, "AutostageLimit", 0),
            };
        }
    }

    /// <summary>
    /// Reads the settings files for the craft in the editor, and only again when
    /// the craft's name or a file's write time changes. Touches the file system
    /// and nothing of the game.
    /// </summary>
    internal sealed class MechJebEditorAscentSource
    {
        private readonly string _directory;
        private readonly string _version;
        private readonly Func<int, string> _guidanceName;
        private string? _key;
        private MechJebEditorAscent? _last;

        public MechJebEditorAscentSource(string settingsDirectory, string version, Func<int, string> guidanceName)
        {
            _directory = settingsDirectory;
            _version = version;
            _guidanceName = guidanceName;
        }

        /// <summary>The file MechJeb keeps for a craft of this name, which splits the name at any character a file name cannot hold.</summary>
        internal static string TypeFileName(string craftName) =>
            "mechjeb_settings_type_" + string.Join("_", craftName.Split(Path.GetInvalidFileNameChars())) + ".cfg";

        /// <summary>The settings for a craft of this name, or <c>null</c> when there is no craft in the editor.</summary>
        public MechJebEditorAscent? Capture(string? craftName)
        {
            if (craftName == null) return null;
            var globalPath = Path.Combine(_directory, "mechjeb_settings_global.cfg");
            var typePath = Path.Combine(_directory, TypeFileName(craftName));
            var key = craftName + "|" + Stamp(globalPath) + "|" + Stamp(typePath);
            if (key == _key) return _last;
            var hasType = File.Exists(typePath);
            _last = MechJebEditorAscentReader.Read(
                File.Exists(globalPath) ? File.ReadAllText(globalPath) : null,
                hasType ? File.ReadAllText(typePath) : null,
                _version,
                hasType ? craftName : "",
                _guidanceName);
            _key = key;
            return _last;
        }

        private static string Stamp(string path) =>
            File.Exists(path) ? File.GetLastWriteTimeUtc(path).Ticks.ToString(CultureInfo.InvariantCulture) : "-";
    }
}
