using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using UnityEngine;

/* A one-launch probe: Unity's native RotateTowards and AngleAxis, and RealAntennas' two aim formulas as written, over a seeded grid, as exact float bits. */
[KSPAddon(KSPAddon.Startup.MainMenu, true)]
public class GonogoUnityGolden : MonoBehaviour
{
    static readonly System.Random Rng = new System.Random(20261124);
    static readonly List<string> Cases = new List<string>();
    static string F(float v) => BitConverter.ToInt32(BitConverter.GetBytes(v), 0).ToString(CultureInfo.InvariantCulture);
    static string D(double v) => BitConverter.DoubleToInt64Bits(v).ToString(CultureInfo.InvariantCulture);
    static string V(Vector3 v) => "[" + F(v.x) + "," + F(v.y) + "," + F(v.z) + "]";
    static string VD(Vector3d v) => "[" + D(v.x) + "," + D(v.y) + "," + D(v.z) + "]";
    static double R(double lo, double hi) => lo + (hi - lo) * Rng.NextDouble();
    static Vector3d Unit() { Vector3d v; do { v = new Vector3d(R(-1, 1), R(-1, 1), R(-1, 1)); } while (v.magnitude < 0.1); return v.normalized; }
    static void Add(string fn, string ins, string outs) => Cases.Add("{\"fn\":\"" + fn + "\",\"in\":[" + ins + "],\"out\":" + outs + "}");

    void Start()
    {
        try
        {
            for (int i = 0; i < 600; i++)
            {
                Vector3 a = (Vector3)Unit(), b = (Vector3)Unit();
                float between = Vector3.Angle(a, b) * Mathf.Deg2Rad;
                float delta = i % 6 == 0 ? between : i % 6 == 1 ? between * (1f - 1e-6f) : i % 6 == 2 ? between * (1f + 1e-6f) : i % 6 == 3 ? Mathf.PI / 2f : (float)R(0, Math.PI);
                Add("rotateTowards", V(a) + "," + V(b) + "," + F(delta), V(Vector3.RotateTowards(a, b, delta, 0f)));
            }
            for (int i = 0; i < 600; i++)
            {
                Vector3 axis = (Vector3)Unit(), v = (Vector3)Unit();
                float angle = i % 10 == 0 ? 0f : i % 10 == 1 ? 90f : i % 10 == 2 ? 180f : i % 10 == 3 ? -90f : (float)R(-360, 360);
                Add("angleAxis", F(angle) + "," + V(axis) + "," + V(v), V(Quaternion.AngleAxis(angle, axis) * v));
            }
            for (int i = 0; i < 600; i++)
            {
                /* AntennaTargetAzEl.GetPosition, with the surface normals given as Vector3d as GetSurfaceNVector returns them. */
                Vector3d north = Unit(), up = Unit();
                float azimuth = i % 8 == 0 ? 0f : i % 8 == 1 ? 90f : (float)R(-360, 360);
                float elevation = i % 8 == 2 ? 0f : i % 8 == 3 ? 90f : (float)R(-90, 90);
                Vector3 vector = Vector3.RotateTowards(up, north, (float)Math.PI / 2f, 0f);
                vector = Quaternion.AngleAxis(azimuth, up) * vector;
                vector = Vector3.RotateTowards(vector, up, elevation * (float)Math.PI / 180f, 0f);
                Add("azEl", VD(north) + "," + VD(up) + "," + F(azimuth) + "," + F(elevation), V(vector));
            }
            for (int i = 0; i < 600; i++)
            {
                /* AntennaTargetOrbitRelative.GetPosition: the velocity already normalized as a Vector3d. */
                Vector3d velocity = Unit(), up = Unit();
                float forward = i % 8 == 0 ? 0f : i % 8 == 1 ? 90f : (float)R(-360, 360);
                float elevation = i % 8 == 2 ? 0f : i % 8 == 3 ? 90f : (float)R(-90, 90);
                Vector3 vector2 = Vector3.Cross(velocity, up);
                Vector3 vector = Quaternion.AngleAxis(forward, vector2) * velocity;
                vector = Vector3.RotateTowards(vector, vector2, elevation * (float)Math.PI / 180f, 0f);
                Add("orbitRelative", VD(velocity) + "," + VD(up) + "," + F(forward) + "," + F(elevation), V(vector));
            }
            var path = Path.Combine(KSPUtil.ApplicationRootPath, "GameData", "GonogoUnityGolden", "unity-aims.json");
            File.WriteAllText(path, "{\n\"source\":\"UnityEngine " + Application.unityVersion + " native Vector3.RotateTowards and Quaternion.AngleAxis, and RealAntennas 2.12.0.0's AzEl and OrbitRelative GetPosition as written, called in KSP\",\n\"cases\":[\n" + string.Join(",\n", Cases.ToArray()) + "\n]}\n");
            Debug.Log("[GonogoUnityGolden] wrote " + Cases.Count + " cases to " + path);
        }
        catch (Exception e)
        {
            Debug.Log("[GonogoUnityGolden] failed: " + e);
        }
    }
}
