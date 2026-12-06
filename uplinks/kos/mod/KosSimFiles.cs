// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;
using kOS.Safe.Persistence;
using kOS.Safe.Utilities;

namespace Gonogo.KosUplink
{
    /// <summary>The files of one CPU in the simulation's <c>open</c> request.</summary>
    public static class KosSimFiles
    {
        /// <summary>
        /// The request's members for <paramref name="files"/>, by drive path:
        /// <c>files</c> holds each text file's text, and <c>compiled</c> the
        /// bytes of each compiled or other binary file in base64.
        /// </summary>
        public static string Members(IReadOnlyList<KeyValuePair<string, FileContent>> files)
        {
            var text = new List<string>();
            var binary = new List<string>();
            foreach (var file in files)
            {
                var isBinary = PersistenceUtilities.IsBinary(file.Value.Category);
                (isBinary ? binary : text).Add(
                    KosSimHost.Quote(file.Key) + ":" + KosSimHost.Quote(isBinary ? Convert.ToBase64String(file.Value.Bytes) : file.Value.String));
            }
            return "\"files\":{" + string.Join(",", text) + "},\"compiled\":{" + string.Join(",", binary) + "}";
        }
    }
}
