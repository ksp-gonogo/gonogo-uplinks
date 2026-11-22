// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;
using kOS.Module;
using kOS.Safe.Encapsulation;
using kOS.Safe.Persistence;
using UnityEngine;
using SafeHouse = kOS.Safe.Utilities.SafeHouse;

namespace Gonogo.KosUplink
{
    /// <summary>
    /// The Archive files a kOS CPU takes at launch, chosen in the VAB or SPH.
    /// GonogoKosUplink.cfg adds it to every part with a <c>kOSProcessor</c>,
    /// after kOS's own module, so the files are kept with the saved craft.
    /// The first time the part starts in flight it copies each file from the
    /// Archive onto the CPU's drive, and keeps which ones did not fit or were
    /// not found.
    /// </summary>
    public sealed class GonogoKosLoadout : PartModule
    {
        /// <summary>The Archive paths, kept as <see cref="KosLoadout.Join"/> writes them.</summary>
        [KSPField(isPersistant = true)]
        public string files = "";

        /// <summary>True once the files have been copied for this craft, so a reload or a revert to launch never copies them again over a drive the craft has changed.</summary>
        [KSPField(isPersistant = true)]
        public bool copied;

        /// <summary>The paths that did not fit on the drive at launch.</summary>
        [KSPField(isPersistant = true)]
        public string noRoom = "";

        /// <summary>The paths that were not in the Archive at launch.</summary>
        [KSPField(isPersistant = true)]
        public string missing = "";

        /*
         * kOS's own OnStart has made the drive and copied the boot file by the
         * time this runs, since this module comes after kOS's on the part, and
         * the CPU runs its boot file only on its first physics frame. So the
         * files are on the drive before the boot file runs.
         */
        public override void OnStart(StartState state)
        {
            if (!HighLogic.LoadedSceneIsFlight || copied)
            {
                return;
            }
            var wanted = KosLoadout.Parse(files);
            if (wanted.Count == 0)
            {
                copied = true;
                return;
            }
            var processor = part.Modules.GetModule<kOSProcessor>();
            var disk = processor?.HardDisk;
            if (processor == null || disk == null)
            {
                Debug.LogWarning("[Gonogo.KosUplink] " + part.partInfo?.title + " has no kOS drive at launch, so its chosen files were not copied");
                return;
            }
            var archive = processor.Archive ?? new Archive(SafeHouse.ArchiveFolder);
            var noRoomList = new List<string>();
            var missingList = new List<string>();
            var boot = SafeHouse.Config.StartOnArchive ? null : KosLoadout.ArchivePathOfBoot(processor.bootFile);
            foreach (var path in wanted)
            {
                if (path == boot)
                {
                    // kOS has copied its boot file onto the drive already.
                    continue;
                }
                try
                {
                    var volumePath = VolumePath.FromString("/" + path);
                    if (!(archive.Open(volumePath) is VolumeFile source))
                    {
                        missingList.Add(path);
                        continue;
                    }
                    var content = source.ReadAll();
                    if (!disk.IsRoomFor(volumePath, content) || disk.SaveFile(volumePath, content) == null)
                    {
                        noRoomList.Add(path);
                    }
                }
                catch (Exception ex)
                {
                    Debug.LogError("[Gonogo.KosUplink] copying " + path + " onto " + part.partInfo?.title + " at launch threw: " + ex);
                    missingList.Add(path);
                }
            }
            copied = true;
            noRoom = KosLoadout.Join(noRoomList);
            missing = KosLoadout.Join(missingList);
        }
    }
}
