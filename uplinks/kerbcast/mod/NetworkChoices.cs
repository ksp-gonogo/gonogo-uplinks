using System.Collections.Generic;
using System.Globalization;

namespace Gonogo.KerbcastUplink
{
    /// <summary>
    /// What the operator told each camera network to watch: a chosen craft, or whichever
    /// craft is active. It stands until the operator changes it, whatever Kerbcast is aimed
    /// at meanwhile, and what the operator is told a network watches is read from here too.
    /// A network saved with the game keeps its choice across scenes and in the game's save;
    /// one a mod made keeps it only while the lock is held.
    /// <internal>
    /// Kerbcast's own aim can not say this. Under the lock a network that follows the
    /// active craft is aimed at it by Gonogo, and Kerbcast brings that aim back at the
    /// start of the next scene as if the craft had been chosen.
    /// </internal>
    /// </summary>
    public sealed class NetworkChoices
    {
        /// <summary>The key of one network's choice in the save, repeated once for each network.</summary>
        public const string Key = "network";

        /// <summary>The craft id that stands for the active craft, whichever it is.</summary>
        public const uint ActiveCraft = 0u;

        private const string ActiveWord = "active";

        private readonly Dictionary<uint, uint> _craft = new Dictionary<uint, uint>();
        private readonly HashSet<uint> _unsaved = new HashSet<uint>();
        private string? _game;

        /// <summary>The craft a network was told to watch, or <see cref="ActiveCraft"/>; false when nothing is known of it.</summary>
        public bool TryGet(uint network, out uint craft) => _craft.TryGetValue(network, out craft);

        public bool FollowsActive(uint network) => _craft.TryGetValue(network, out var craft) && craft == ActiveCraft;

        /// <param name="saved">Whether the network is saved with the game, which is what makes its choice outlast the scene.</param>
        public void Set(uint network, uint craft, bool saved)
        {
            _craft[network] = craft;
            if (saved)
            {
                _unsaved.Remove(network);
            }
            else
            {
                _unsaved.Add(network);
            }
        }

        public void Remove(uint network)
        {
            _craft.Remove(network);
            _unsaved.Remove(network);
        }

        public void ForgetUnsaved()
        {
            foreach (var network in _unsaved)
            {
                _craft.Remove(network);
            }
            _unsaved.Clear();
        }

        /// <summary>A craft is another from now on, as after docking.</summary>
        public void Renumber(uint craft, uint becomes)
        {
            if (craft == ActiveCraft || becomes == ActiveCraft)
            {
                return;
            }
            foreach (var entry in new List<KeyValuePair<uint, uint>>(_craft))
            {
                if (entry.Value == craft)
                {
                    _craft[entry.Key] = becomes;
                }
            }
        }

        /// <summary>Says which game is played, by its save folder. Kerbcast numbers the networks of every game alike, so another game's choices are dropped.</summary>
        public void EnterGame(string? game)
        {
            if (game == null || game == _game)
            {
                return;
            }
            if (_game != null)
            {
                _craft.Clear();
                _unsaved.Clear();
            }
            _game = game;
        }

        /// <summary>
        /// Takes the choices a loaded save holds. Of a network it holds none for, as in a save made
        /// by an older version, a chosen craft is dropped and read from Kerbcast again, which then
        /// has the right one. That it follows the active craft is kept, since Kerbcast would name
        /// the craft it was last aimed at.
        /// </summary>
        public void Load(IReadOnlyDictionary<uint, uint>? saved)
        {
            foreach (var entry in new List<KeyValuePair<uint, uint>>(_craft))
            {
                if (entry.Value != ActiveCraft && saved?.ContainsKey(entry.Key) != true)
                {
                    Remove(entry.Key);
                }
            }
            if (saved == null)
            {
                return;
            }
            foreach (var entry in saved)
            {
                Set(entry.Key, entry.Value, saved: true);
            }
        }

        /// <summary>The choices to store with the game: those of its saved networks.</summary>
        public Dictionary<uint, uint> ToSave()
        {
            var choices = new Dictionary<uint, uint>();
            foreach (var entry in _craft)
            {
                if (!_unsaved.Contains(entry.Key))
                {
                    choices[entry.Key] = entry.Value;
                }
            }
            return choices;
        }

        /// <summary>One network's choice as written to the save: its id, then the craft's id or the word for the active craft.</summary>
        public static string Write(uint network, uint craft) =>
            network.ToString(CultureInfo.InvariantCulture) + " " + (craft == ActiveCraft ? ActiveWord : craft.ToString(CultureInfo.InvariantCulture));

        /// <summary>The choices read from the save, leaving out any entry that does not read.</summary>
        public static IReadOnlyDictionary<uint, uint> Read(IEnumerable<string>? values)
        {
            var choices = new Dictionary<uint, uint>();
            if (values == null)
            {
                return choices;
            }
            foreach (var value in values)
            {
                var parts = value.Split(' ');
                if (parts.Length != 2 || !uint.TryParse(parts[0], NumberStyles.None, CultureInfo.InvariantCulture, out var network))
                {
                    continue;
                }
                if (parts[1] == ActiveWord)
                {
                    choices[network] = ActiveCraft;
                }
                else if (uint.TryParse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture, out var craft) && craft != ActiveCraft)
                {
                    choices[network] = craft;
                }
            }
            return choices;
        }
    }
}
