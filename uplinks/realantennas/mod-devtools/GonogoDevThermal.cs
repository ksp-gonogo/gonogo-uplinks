using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using UnityEngine;

namespace Gonogo.RealAntennasUplink.DevTools
{
    /// <summary>
    /// DEV-ONLY. While <c>PluginData/thermal-enable.cfg</c> exists beside this assembly,
    /// writes to <c>PluginData/thermal.log</c>, in a flight scene, what RealAntennas
    /// reads of every body to give it a temperature, so the figures the contact plan
    /// needs (<see cref="RaBodyThermal"/>) can be taken from the game and held against
    /// RealAntennas' own answer:
    ///
    /// <list type="bullet">
    /// <item>once per enable, the names of every static member of RealAntennas'
    /// <c>Physics</c> and every member of any RealAntennas type or of
    /// <c>CelestialBody</c> whose name mentions albedo, core temperature, luminosity or
    /// Stefan-Boltzmann, with the value of each that can be read with no arguments;</item>
    /// <item>every five seconds of real time, one line for each body: the game's clock,
    /// <c>GetTemperature(1.0)</c>, <c>Physics.BodyBaseTemperature</c>, whether it is a
    /// star and has an atmosphere, the Stefan-Boltzmann constant, the solar luminosity
    /// RealAntennas holds, the squared distance to the Sun, the albedo and core
    /// temperature offset where a member of the body answers them, and what
    /// <see cref="RaBodyTemperature.BaseTemperature"/> gives on those figures.</item>
    /// </list>
    ///
    /// With no enable file nothing here does anything.
    /// </summary>
    [KSPAddon(KSPAddon.Startup.Flight, once: false)]
    public sealed class GonogoDevThermal : MonoBehaviour
    {
        private const string LogPrefix = "[Gonogo] dev-thermal: ";
        private const float PollIntervalSeconds = 5f;

        private static readonly string[] Wanted = { "albedo", "coretemp", "luminos", "stefan" };
        private static readonly BindingFlags Any = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static;

        private float _sinceLastPoll = PollIntervalSeconds;
        private string? _enablePath;
        private string? _logPath;
        private bool _listed;

        private void Start()
        {
            var dir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
            if (string.IsNullOrEmpty(dir))
            {
                enabled = false;
                return;
            }

            var pluginData = Path.Combine(dir, "PluginData");
            _enablePath = Path.Combine(pluginData, "thermal-enable.cfg");
            _logPath = Path.Combine(pluginData, "thermal.log");
        }

        private void Update()
        {
            _sinceLastPoll += Time.unscaledDeltaTime;
            if (_sinceLastPoll < PollIntervalSeconds)
            {
                return;
            }

            _sinceLastPoll = 0f;
            if (_enablePath == null || !File.Exists(_enablePath))
            {
                return;
            }

            try
            {
                var text = new StringBuilder();
                var physics = FindType("RealAntennas.Physics");
                if (!_listed)
                {
                    _listed = true;
                    text.Append(Members(physics));
                }

                text.Append(Bodies(physics));
                File.AppendAllText(_logPath!, text.ToString());
            }
            catch (Exception ex)
            {
                Debug.LogError(LogPrefix + "failed: " + ex);
            }
        }

        private static Type? FindType(string name)
        {
            foreach (var assembly in AppDomain.CurrentDomain.GetAssemblies())
            {
                var type = assembly.GetType(name, throwOnError: false);
                if (type != null)
                {
                    return type;
                }
            }

            return null;
        }

        private static bool Mentions(string name) => Wanted.Any(w => name.IndexOf(w, StringComparison.OrdinalIgnoreCase) >= 0);

        private static string Show(object? value) =>
            value switch
            {
                null => "null",
                float f => f.ToString("R", CultureInfo.InvariantCulture),
                double d => d.ToString("R", CultureInfo.InvariantCulture),
                _ => value.ToString() ?? "null",
            };

        private static string Members(Type? physics)
        {
            var text = new StringBuilder();
            var inv = CultureInfo.InvariantCulture;
            text.Append("# members; ut=").Append(Planetarium.GetUniversalTime().ToString("F2", inv)).Append('\n');
            text.Append("# RealAntennas.Physics found: ").Append(physics != null ? "yes" : "NO").Append('\n');
            var searched = new List<Type>();
            if (physics != null)
            {
                searched.Add(physics);
                foreach (var type in physics.Assembly.GetTypes())
                {
                    if (type != physics)
                    {
                        searched.Add(type);
                    }
                }
            }

            searched.Add(typeof(CelestialBody));
            foreach (var type in searched)
            {
                foreach (var member in type.GetMembers(Any | BindingFlags.DeclaredOnly))
                {
                    if (!Mentions(member.Name) || !(member is FieldInfo || member is PropertyInfo || member is MethodInfo))
                    {
                        continue;
                    }

                    var line = "# " + type.FullName + "." + member.Name + " :: " + member.MemberType;
                    if (member is MethodInfo method)
                    {
                        line += " (" + string.Join(", ", method.GetParameters().Select(p => p.ParameterType.Name + " " + p.Name)) + ")";
                    }
                    else
                    {
                        var isStatic = member is FieldInfo fi ? fi.IsStatic : ((PropertyInfo)member).GetGetMethod(true)?.IsStatic == true;
                        if (isStatic)
                        {
                            line += " = " + Read(member, null);
                        }
                    }

                    text.Append(line).Append('\n');
                }
            }

            return text.ToString();
        }

        private static string Read(MemberInfo member, object? target)
        {
            try
            {
                return Show(member is FieldInfo f ? f.GetValue(target) : ((PropertyInfo)member).GetValue(target, null));
            }
            catch (Exception ex)
            {
                return "unreadable (" + ex.GetType().Name + ")";
            }
        }

        private static object? Static(Type? type, string name)
        {
            if (type == null)
            {
                return null;
            }

            var field = type.GetField(name, Any);
            if (field != null && field.IsStatic)
            {
                return field.GetValue(null);
            }

            var property = type.GetProperty(name, Any);
            return property != null && property.GetGetMethod(true)?.IsStatic == true ? property.GetValue(null, null) : null;
        }

        private static double? Number(object? value) =>
            value switch
            {
                float f => f,
                double d => d,
                int i => i,
                _ => (double?)null,
            };

        /// <summary>The body's field of exactly this name, read as a number, or none.</summary>
        private static (double? Value, string From) Exact(CelestialBody body, string name)
        {
            var field = typeof(CelestialBody).GetField(name, Any);
            return field == null ? (null, "none") : (Number(field.GetValue(body)), name);
        }

        private static string Bodies(Type? physics)
        {
            var inv = CultureInfo.InvariantCulture;
            var text = new StringBuilder();
            var bodies = FlightGlobals.Bodies;
            var sun = Planetarium.fetch != null ? Planetarium.fetch.Sun : null;
            if (bodies == null || sun == null)
            {
                return string.Empty;
            }

            var ut = Planetarium.GetUniversalTime();
            var stefan = Number(typeof(PhysicsGlobals).GetField("StefanBoltzmanConstant", Any)?.GetValue(null) ?? typeof(PhysicsGlobals).GetProperty("StefanBoltzmanConstant", Any)?.GetValue(null, null));
            var luminosity = Number(Static(physics, "SolarLuminosity"));
            var baseTemperature = physics?.GetMethod("BodyBaseTemperature", BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static);
            foreach (var body in bodies)
            {
                if (body == null)
                {
                    continue;
                }

                double? answer = null;
                try
                {
                    answer = Number(baseTemperature?.Invoke(null, new object[] { body }));
                }
                catch (Exception)
                {
                    // Reported as no answer.
                }

                var albedo = Exact(body, "albedo");
                var core = Exact(body, "coreTemperatureOffset");
                var distanceSq = (body.position - sun.position).sqrMagnitude;
                var thermal = new RaBodyThermal
                {
                    IsSun = body.isStar,
                    HasAtmosphere = body.atmosphere,
                    AtmosphereTemperature = body.GetTemperature(1.0),
                    Albedo = albedo.Value ?? 0.0,
                    CoreTemperatureOffset = core.Value ?? 0.0,
                    SolarLuminosity = luminosity ?? 0.0,
                    StefanBoltzmann = stefan ?? 0.0,
                };
                var ported = RaBodyTemperature.BaseTemperature(thermal, distanceSq);
                text.Append(ut.ToString("F2", inv)).Append('\t')
                    .Append(body.bodyName).Append('\t')
                    .Append("getTemperature1=").Append(body.GetTemperature(1.0).ToString("R", inv)).Append('\t')
                    .Append("raBaseTemperature=").Append(answer == null ? "none" : answer.Value.ToString("R", inv)).Append('\t')
                    .Append("isStar=").Append(body.isStar).Append('\t')
                    .Append("atmosphere=").Append(body.atmosphere).Append('\t')
                    .Append("stefanBoltzmann=").Append(stefan == null ? "none" : stefan.Value.ToString("R", inv)).Append('\t')
                    .Append("solarLuminosity=").Append(luminosity == null ? "none" : luminosity.Value.ToString("R", inv)).Append('\t')
                    .Append("distanceToSunSquared=").Append(distanceSq.ToString("R", inv)).Append('\t')
                    .Append("albedo=").Append(albedo.Value == null ? "none" : albedo.Value.Value.ToString("R", inv)).Append("(").Append(albedo.From).Append(")").Append('\t')
                    .Append("coreTemperatureOffset=").Append(core.Value == null ? "none" : core.Value.Value.ToString("R", inv)).Append("(").Append(core.From).Append(")").Append('\t')
                    .Append("ported=").Append(ported.ToString("R", inv)).Append('\t')
                    .Append("agrees=").Append(answer != null && BitConverter.ToInt32(BitConverter.GetBytes((float)answer.Value), 0) == BitConverter.ToInt32(BitConverter.GetBytes(ported), 0) ? "yes" : "no")
                    .Append('\n');
            }

            return text.ToString();
        }
    }
}
