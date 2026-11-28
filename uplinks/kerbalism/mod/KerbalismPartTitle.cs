using System.Text.RegularExpressions;

namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// A part title as an operator reads it. Kerbalism writes Unity rich text into the titles
    /// it builds, including a sort key hidden in a fully transparent colour span
    /// (<c>&lt;size=1&gt;&lt;color=#00000000&gt;19&lt;/color&gt;&lt;/size&gt;Gravity Ring</c>),
    /// which a client would print as literal text.
    /// </summary>
    public static class KerbalismPartTitle
    {
        private static readonly Regex TransparentSpan = new Regex(
            @"<color=#[0-9a-f]{6}00>.*?</color>",
            RegexOptions.IgnoreCase | RegexOptions.Compiled | RegexOptions.Singleline);

        private static readonly Regex RichTextTag = new Regex(
            @"</?(color|b|i|u|s|size|material|quad|sprite|font|align|alpha|mark|sup|sub|voffset|nobr|cspace|mspace|indent|line-height|lowercase|uppercase|smallcaps|link|style)\b[^>]*>",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>
        /// Drops every span coloured fully transparent together with its content, then strips the
        /// remaining rich-text tags and keeps their text. Null stays null.
        /// </summary>
        public static string? Plain(string? title)
        {
            if (title == null) return null;
            var visible = TransparentSpan.Replace(title, "");
            return RichTextTag.Replace(visible, "").Trim();
        }
    }
}
